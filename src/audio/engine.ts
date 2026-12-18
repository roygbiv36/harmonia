/**
 * AudioEngine: the only code that touches the real Web Audio API (docs/AUDIO.md, ARCHITECTURE.md
 * "Audio": expose start/stop and status; never couple the audio clock to the render cycle).
 *
 * - Never creates an AudioContext at construction; unlock() (from a user gesture) does.
 * - Voice: recorded steel-string samples (voice/sampleBank.ts, loaded after unlock), with the
 *   Karplus–Strong synth as the fallback while they load or if they fail (docs/adr/0018).
 * - Master chain: per-note gain → string pan → master gain (volume) → limiter → destination.
 * - Every play* call stops what is playing first, so sounds never pile up.
 * - Muted = no notes are scheduled at all.
 * - Interruptions (context 'suspended'/'interrupted', page hidden) pause/stop playback; nothing
 *   keeps playing in the background. resume()/unlock() recover.
 *
 * See docs/adr/0005-audio-synthesis-and-scheduling.md and docs/adr/0018-realistic-guitar-voice.md.
 */
import type { Voicing } from '../domain/types';
import { LookaheadScheduler, type PlaybackHandlers, type ProgressionPlanOptions } from './scheduler';
import { soundingNotes } from '../domain/pitch';
import { planCompare, planNote, planStrum, planString, type CompareOptions, type StrumPlanOptions } from './strum';
import { PluckCache } from './synth';
import { SampleBank } from './voice/sampleBank';
import type { PersonalVoiceSource } from './voice/personal/bank';
import { getActivePersonalVoice } from './voice/personal/registry';
import type { AudioClock, AudioStatus, BeatEvent, NoteOutput, ScheduledNote } from './types';

/** Conservative default master volume. */
export const DEFAULT_VOLUME = 0.7;
/** Gain ramp used when cancelling notes, seconds (avoids clicks). */
export const STOP_RAMP_SEC = 0.01;
/** Release after a note's scheduled end, seconds. */
export const NOTE_RELEASE_SEC = 0.06;
/** Release of a sampled note after its scheduled end (a hand damping the string), seconds. */
export const SAMPLE_RELEASE_SEC = 0.12;
/** A string re-struck while it still rings: the old vibration dies within this time, seconds. */
export const STRING_DAMP_SEC = 0.012;
/** Stereo position of each string (0 = low E … 5 = high E): a subtle spread, ±0.2. */
export const STRING_PAN = [-0.2, -0.12, -0.04, 0.04, 0.12, 0.2] as const;
/** Smoothing time constant for volume changes, seconds. */
export const VOLUME_SMOOTHING_SEC = 0.015;
/** Limiter settings applied to the DynamicsCompressorNode. */
export const LIMITER_SETTINGS = {
  threshold: -6,
  knee: 0,
  ratio: 20,
  attack: 0.002,
  release: 0.12,
} as const;

type PlayableVoicing = Pick<Voicing, 'frets' | 'tuningId'>;

/** Immutable engine state for UI subscription (stable identity between changes). */
export interface EngineSnapshot {
  status: AudioStatus;
  volume: number;
  muted: boolean;
  /** True while sound (or a silent, muted progression) is actively playing. */
  playing: boolean;
  /** True while a progression is paused (resumable). */
  paused: boolean;
  currentBeat: BeatEvent | null;
}

export interface AudioEngineDeps {
  /** Context factory; return null when Web Audio is unavailable. Default: window.AudioContext. */
  createContext?: () => AudioContext | null;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
  /** Document used for visibilitychange; null disables. Default: global document if present. */
  document?: Document | null;
  /** Shared pluck cache (synth voice). */
  cache?: PluckCache;
  /**
   * Recorded guitar samples, loaded after the first unlock. Default: a SampleBank for the shipped
   * set. null disables samples (synth only).
   */
  samples?: SampleBank | null;
  /**
   * The learner's own-guitar voice (ADR 0019), consulted per note before the recorded samples. Default: the session's
   * active personal voice (voice/personal/registry.ts; null unless the player turned it on). null disables it.
   */
  personal?: PersonalVoiceSource | null;
}

/** Which voice notes currently use. 'loading' and 'failed' play the synth. */
export type VoiceState = 'synth' | 'loading' | 'sampled' | 'failed';

interface ContextCtorHost {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

function audioContextCtor(): typeof AudioContext | undefined {
  const host = globalThis as unknown as ContextCtorHost;
  return host.AudioContext ?? host.webkitAudioContext;
}

/** Whether the platform exposes an AudioContext constructor. */
export function isWebAudioSupported(): boolean {
  return audioContextCtor() !== undefined;
}

/** Default context factory: creates an interactive-latency AudioContext, or null. */
export function defaultCreateContext(): AudioContext | null {
  const Ctor = audioContextCtor();
  if (!Ctor) return null;
  try {
    return new Ctor({ latencyHint: 'interactive' });
  } catch {
    return null;
  }
}

const NOOP_HANDLE = { cancel(): void {} };

/** A note that may still be sounding, for same-string damping. */
interface Ringing {
  start: number;
  end: number;
  release: number;
  level: number;
  amp: GainNode;
  src: AudioBufferSourceNode;
  done: boolean;
}

/**
 * NoteOutput backed by AudioBufferSourceNodes. Plays the recorded samples when the bank is ready
 * for this context (pitch-shifted by playbackRate from the nearest root), otherwise cached
 * Karplus–Strong buffers. Applies the strum velocity, a subtle per-string stereo position, and
 * damps a string's previous note when the same string is struck again.
 */
export class WebAudioOutput implements NoteOutput {
  readonly clock: AudioClock;
  private readonly buffers = new Map<number, AudioBuffer>();
  private readonly ringing = new Map<number, Ringing>();
  private readonly buses = new Map<number, AudioNode>();

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly destination: AudioNode,
    private readonly cache: PluckCache = new PluckCache(),
    private readonly samples: SampleBank | null = null,
    private readonly personal: () => PersonalVoiceSource | null = () => null,
  ) {
    this.clock = { now: () => ctx.currentTime };
  }

  /** True when notes are played from the recorded samples. */
  get sampled(): boolean {
    return !!this.samples && this.samples.isReadyFor(this.ctx);
  }

  private bufferFor(midi: number): AudioBuffer {
    let buffer = this.buffers.get(midi);
    if (!buffer) {
      const data = this.cache.get(midi, this.ctx.sampleRate);
      buffer = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate);
      buffer.getChannelData(0).set(data);
      this.buffers.set(midi, buffer);
    }
    return buffer;
  }

  /**
   * Render (and cache) the synth buffers for these MIDI notes ahead of time, so first-use synthesis
   * does not happen inside a scheduler tick and push notes late. Nothing to do when the samples
   * are ready. Invalid pitches are ignored.
   */
  prepare(midis: Iterable<number>): void {
    if (this.sampled) return;
    for (const midi of midis) {
      try {
        this.bufferFor(midi);
      } catch {
        /* unrenderable pitch: scheduleNote will skip it */
      }
    }
  }

  /** Per-string stereo bus (only where StereoPannerNode exists); null → straight to destination. */
  private busFor(string: number): AudioNode {
    if (!Number.isInteger(string) || string < 0 || string >= STRING_PAN.length) return this.destination;
    const existing = this.buses.get(string);
    if (existing) return existing;
    const ctx = this.ctx as BaseAudioContext & { createStereoPanner?: () => StereoPannerNode };
    if (typeof ctx.createStereoPanner !== 'function') return this.destination;
    try {
      const pan = ctx.createStereoPanner();
      pan.pan.value = STRING_PAN[string]!;
      pan.connect(this.destination);
      this.buses.set(string, pan);
      return pan;
    } catch {
      return this.destination;
    }
  }

  /**
   * A real string sounds one note: the previous note on `string` (still ringing or in its release)
   * stops within STRING_DAMP_SEC of the new one starting.
   */
  private dampString(string: number, at: number): void {
    const prev = this.ringing.get(string);
    if (!prev || prev.done || prev.start >= at || at >= prev.end + prev.release) return;
    // Gain at `at` on the envelope: flat until `end`, then the linear release ramp.
    const value = at <= prev.end ? prev.level : prev.level * (1 - (at - prev.end) / prev.release);
    try {
      prev.amp.gain.cancelScheduledValues(at);
      prev.amp.gain.setValueAtTime(value, at);
      prev.amp.gain.linearRampToValueAtTime(0, at + STRING_DAMP_SEC);
      prev.src.stop(at + STRING_DAMP_SEC);
      prev.end = at;
      prev.release = STRING_DAMP_SEC;
    } catch {
      /* the old note has already finished */
    }
  }

  scheduleNote(note: ScheduledNote): { cancel(): void } {
    const ctx = this.ctx;
    const velocity = note.velocity !== undefined && Number.isFinite(note.velocity) && note.velocity > 0 ? note.velocity : 1;
    const strike = Number.isFinite(note.gain) ? Math.min(1, Math.max(0, note.gain * velocity)) : 0;
    if (strike === 0 || !Number.isFinite(note.midi)) return NOOP_HANDLE;
    // Own-guitar voice first (ADR 0019: a personal root within ±3 semitones), then the recorded Martin samples.
    const voice = this.personal()?.voiceFor(note.midi, ctx) ?? (this.sampled ? this.samples!.voiceFor(note.midi) : null);
    let buffer: AudioBuffer;
    let rate = 1;
    let level = strike;
    let release = NOTE_RELEASE_SEC;
    if (voice) {
      buffer = voice.buffer;
      rate = voice.rate;
      level = strike * voice.gain;
      release = SAMPLE_RELEASE_SEC;
    } else {
      try {
        buffer = this.bufferFor(note.midi);
      } catch {
        return NOOP_HANDLE; // pitch too high for the sample rate: never throw inside a tick
      }
    }
    const start = Math.max(note.startTime, ctx.currentTime);
    const playable = buffer.duration / rate;
    const end = start + Math.max(0.02, Math.min(note.duration, playable - release));
    this.dampString(note.string, start);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (rate !== 1 && src.playbackRate) src.playbackRate.value = rate;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(level, start);
    amp.gain.setValueAtTime(level, end);
    amp.gain.linearRampToValueAtTime(0, end + release);
    src.connect(amp);
    amp.connect(this.busFor(note.string));
    const ring: Ringing = { start, end, release, level, amp, src, done: false };
    if (note.string >= 0) this.ringing.set(note.string, ring);
    const cleanup = (): void => {
      try {
        src.disconnect();
        amp.disconnect();
      } catch {
        /* already disconnected */
      }
    };
    src.onended = () => {
      ring.done = true;
      if (this.ringing.get(note.string) === ring) this.ringing.delete(note.string);
      cleanup();
    };
    src.start(start);
    src.stop(end + release);
    return {
      cancel: () => {
        if (ring.done) return;
        ring.done = true;
        const now = ctx.currentTime;
        try {
          amp.gain.cancelScheduledValues(now);
          amp.gain.setValueAtTime(now < start ? 0 : amp.gain.value, now);
          amp.gain.linearRampToValueAtTime(0, now + STOP_RAMP_SEC);
          src.stop(now + STOP_RAMP_SEC);
        } catch {
          cleanup();
        }
      },
    };
  }
}

/**
 * Facade over Web Audio for the app. Construct freely (no AudioContext is created);
 * call unlock() from a user gesture before playing.
 */
export class AudioEngine {
  private readonly createContext: () => AudioContext | null;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private readonly doc: Document | null;
  private readonly cache: PluckCache;
  private readonly samples: SampleBank | null;
  private readonly personal: () => PersonalVoiceSource | null;

  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private scheduler: LookaheadScheduler | null = null;
  private output: WebAudioOutput | null = null;
  private unsupported: boolean;
  private everRan = false;
  private volume = DEFAULT_VOLUME;
  private muted = false;
  private beat: BeatEvent | null = null;
  private kind: 'oneshot' | 'progression' | null = null;
  private pendingDone: (() => void) | null = null;
  private readonly listeners = new Set<(s: EngineSnapshot) => void>();
  private snapshot: EngineSnapshot;

  constructor(deps: AudioEngineDeps = {}) {
    this.createContext = deps.createContext ?? defaultCreateContext;
    this.setTimer = deps.setInterval ?? ((fn, ms) => globalThis.setInterval(fn, ms));
    this.clearTimer =
      deps.clearInterval ?? ((h) => globalThis.clearInterval(h as ReturnType<typeof globalThis.setInterval>));
    this.doc = deps.document !== undefined ? deps.document : typeof document !== 'undefined' ? document : null;
    this.cache = deps.cache ?? new PluckCache();
    this.samples = deps.samples === undefined ? new SampleBank() : deps.samples;
    const personal = deps.personal;
    this.personal = personal === undefined ? getActivePersonalVoice : () => personal;
    this.unsupported = !deps.createContext && !isWebAudioSupported();
    this.snapshot = this.buildSnapshot();
  }

  /** Current status; derived from the context state. */
  get status(): AudioStatus {
    if (this.unsupported) return 'unsupported';
    const ctx = this.ctx;
    if (!ctx) return 'locked';
    const state = ctx.state as string;
    if (state === 'running') return this.scheduler?.isPlaying ? 'playing' : 'ready';
    if (state === 'closed') return 'locked';
    return this.everRan ? 'suspended' : 'locked';
  }

  /** Latest immutable snapshot (same object until something changes). */
  getSnapshot(): EngineSnapshot {
    return this.snapshot;
  }

  /**
   * Subscribe to snapshot changes. The listener is not called immediately; read getSnapshot()
   * for the initial value (compatible with React's useSyncExternalStore).
   */
  subscribe(listener: (s: EngineSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Create (first time) and resume the AudioContext. Must be called from a user gesture.
   * Resolves with the resulting status.
   */
  async unlock(): Promise<AudioStatus> {
    if (this.unsupported) return 'unsupported';
    if (!this.ctx) {
      const ctx = this.createContext();
      if (!ctx) {
        this.unsupported = true;
        this.emit();
        return 'unsupported';
      }
      this.setup(ctx);
    }
    await this.resumeContext();
    this.primeSilence();
    this.loadSamples();
    this.emit();
    return this.status;
  }

  /**
   * Which voice plays: 'sampled' once every recorded root has decoded for the current context;
   * 'loading' while they load (the synth plays meanwhile); 'failed' if they could not be fetched or
   * decoded (synth); 'synth' before unlock or when samples are disabled.
   */
  get voice(): VoiceState {
    const bank = this.samples;
    if (!bank || !this.ctx) return 'synth';
    if (bank.isReadyFor(this.ctx)) return 'sampled';
    if (bank.state === 'loading') return 'loading';
    if (bank.state === 'failed') return 'failed';
    return 'synth';
  }

  /** Resolves when the sample bank settles for the current context: true if the samples play. */
  whenVoiceReady(): Promise<boolean> {
    const bank = this.samples;
    const ctx = this.ctx;
    if (!bank || !ctx) return Promise.resolve(false);
    return bank.load(ctx);
  }

  /** Lazy sample load, only once the context runs (i.e. after a user gesture). Never throws. */
  private loadSamples(): void {
    const ctx = this.ctx;
    if (!this.samples || !ctx || (ctx.state as string) !== 'running') return;
    void this.samples.load(ctx).catch(() => false);
  }

  /** Master volume 0..1 (clamped). */
  setVolume(v: number): void {
    this.volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : this.volume;
    this.applyMasterGain();
    this.emit();
  }

  /** Mute: no notes are scheduled while muted; currently sounding notes are cancelled. */
  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    this.applyMasterGain();
    if (muted) {
      if (this.kind === 'oneshot') this.stop();
      else this.scheduler?.cancelPending();
    }
    this.emit();
  }

  /** Strum a voicing (low → high by default). */
  playVoicing(v: PlayableVoicing, opts?: StrumPlanOptions): Promise<void> {
    return this.playOneShot(planStrum(v, 0, opts));
  }

  /** Audition one string of a voicing; resolves immediately if that string is muted. */
  playString(v: PlayableVoicing, stringIndex: number): Promise<void> {
    return this.playOneShot(planString(v, stringIndex, 0));
  }

  /** Play a single MIDI note. */
  playNote(midi: number, durationSec?: number): Promise<void> {
    return this.playOneShot(planNote(midi, 0, durationSec));
  }

  /** A/B comparison with equal loudness and duration. */
  compare(a: PlayableVoicing, b: PlayableVoicing, opts?: CompareOptions): Promise<void> {
    return this.playOneShot(planCompare(a, b, 0, opts).notes);
  }

  /**
   * Play a progression. While muted it still runs silently (beats only) so the visual beat works.
   * Resolves when it ends naturally or is stopped (a looping progression resolves on stop()).
   */
  playProgression(
    voicings: readonly PlayableVoicing[],
    opts: ProgressionPlanOptions,
    handlers: PlaybackHandlers = {},
  ): Promise<void> {
    this.stop();
    const scheduler = this.scheduler;
    if (!scheduler || !this.isRunning() || voicings.length === 0) return Promise.resolve();
    if (!this.muted) this.output?.prepare(voicings.flatMap((v) => soundingNotes(v).map((n) => n.midi)));
    return new Promise<void>((resolve) => {
      this.pendingDone = resolve;
      this.kind = 'progression';
      scheduler.playProgression(voicings, opts, {
        onBeat: (b) => {
          this.beat = b;
          this.emit();
          handlers.onBeat?.(b);
        },
        onEnd: () => {
          handlers.onEnd?.();
          this.finish();
        },
      });
      this.emit();
    });
  }

  /** Pause a progression at the current audio position (one-shot auditions are simply stopped). */
  pause(): void {
    if (this.kind === 'oneshot') {
      this.stop();
      return;
    }
    this.scheduler?.pause();
    this.emit();
  }

  /** Resume the context if interrupted, then a paused progression. */
  async resume(): Promise<void> {
    if (!this.ctx) return;
    await this.resumeContext();
    if (this.isRunning() && this.scheduler?.isPaused) this.scheduler.resume();
    this.emit();
  }

  /** Stop everything now: cancels all scheduled notes (with a ~10 ms ramp) and resolves pending plays. */
  stop(): void {
    this.scheduler?.stop();
    this.finish();
  }

  /** Mode exit: stop, close the context and detach listeners. The engine can be unlocked again later. */
  dispose(): void {
    this.stop();
    const ctx = this.ctx;
    this.teardown();
    if (ctx && (ctx.state as string) !== 'closed') void ctx.close().catch(() => undefined);
    this.emit();
  }

  private teardown(): void {
    this.scheduler?.stop();
    this.ctx?.removeEventListener('statechange', this.onStateChange);
    this.doc?.removeEventListener('visibilitychange', this.onVisibility);
    this.ctx = null;
    this.master = null;
    this.limiter = null;
    this.scheduler = null;
    this.output = null;
    this.samples?.release();
    this.everRan = false;
    const done = this.pendingDone;
    this.pendingDone = null;
    this.kind = null;
    this.beat = null;
    done?.();
  }

  /**
   * Seconds from now until the plan started last becomes audible: what is left of the scheduler's start delay plus the
   * device's reported output latency (outputLatency, else baseLatency; 0 where the browser reports neither). Visuals
   * add a note's offset in the plan to this, so the light follows the scheduled sound instead of leading it. 0 when
   * nothing is scheduled or before unlock.
   */
  audibleLead(): number {
    const ctx = this.ctx;
    const origin = this.scheduler?.originTime ?? null;
    if (!ctx || origin === null) return 0;
    const reported = (ctx as AudioContext & { outputLatency?: number }).outputLatency || ctx.baseLatency || 0;
    const latency = Number.isFinite(reported) ? Math.min(0.5, Math.max(0, reported)) : 0;
    return Math.max(0, origin - ctx.currentTime) + latency;
  }

  /** Current audio-clock time in seconds (0 before unlock). */
  currentTime(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Beat at the current audio time, for a visual beat indicator polled from rAF. */
  currentBeat(): BeatEvent | null {
    return this.scheduler?.currentBeat() ?? null;
  }

  // ---------------------------------------------------------------------------------------------

  private setup(ctx: AudioContext): void {
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = LIMITER_SETTINGS.threshold;
    limiter.knee.value = LIMITER_SETTINGS.knee;
    limiter.ratio.value = LIMITER_SETTINGS.ratio;
    limiter.attack.value = LIMITER_SETTINGS.attack;
    limiter.release.value = LIMITER_SETTINGS.release;
    master.connect(limiter);
    limiter.connect(ctx.destination);
    this.master = master;
    this.limiter = limiter;

    const web = new WebAudioOutput(ctx, master, this.cache, this.samples, this.personal);
    this.output = web;
    const guarded: NoteOutput = {
      clock: web.clock,
      scheduleNote: (n) => (this.muted ? NOOP_HANDLE : web.scheduleNote(n)),
    };
    this.scheduler = new LookaheadScheduler({
      clock: web.clock,
      output: guarded,
      setInterval: this.setTimer,
      clearInterval: this.clearTimer,
    });
    ctx.addEventListener('statechange', this.onStateChange);
    this.doc?.addEventListener('visibilitychange', this.onVisibility);
  }

  private async resumeContext(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    if ((ctx.state as string) !== 'running') {
      try {
        await ctx.resume();
      } catch {
        /* stays suspended/locked; UI keeps offering "Enable sound" */
      }
    }
    if ((ctx.state as string) === 'running') this.everRan = true;
  }

  /** iOS Safari: playing a silent buffer inside the gesture fully unlocks output. */
  private primeSilence(): void {
    const ctx = this.ctx;
    if (!ctx || (ctx.state as string) !== 'running') return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      /* best effort */
    }
  }

  private readonly onStateChange = (): void => {
    const ctx = this.ctx;
    if (!ctx) return;
    const state = ctx.state as string;
    if (state === 'running') this.everRan = true;
    else this.interrupt(); // 'suspended', 'interrupted' (iOS) or 'closed'
    if (state === 'closed') this.teardown(); // closed externally: next unlock() creates a new context
    this.emit();
  };

  private readonly onVisibility = (): void => {
    if (this.doc?.hidden) {
      this.interrupt();
      this.emit();
    }
  };

  /** Never keep playing in the background: pause progressions, stop auditions. */
  private interrupt(): void {
    if (this.kind === 'progression') this.scheduler?.pause();
    else if (this.kind === 'oneshot') this.stop();
  }

  private isRunning(): boolean {
    return !!this.ctx && (this.ctx.state as string) === 'running';
  }

  private playOneShot(notes: ScheduledNote[]): Promise<void> {
    this.stop();
    const scheduler = this.scheduler;
    if (!scheduler || !this.isRunning() || this.muted || notes.length === 0) return Promise.resolve();
    this.output?.prepare(notes.map((n) => n.midi));
    return new Promise<void>((resolve) => {
      this.pendingDone = resolve;
      this.kind = 'oneshot';
      scheduler.playNotes(notes, { onEnd: () => this.finish() });
      this.emit();
    });
  }

  private finish(): void {
    const done = this.pendingDone;
    this.pendingDone = null;
    this.kind = null;
    this.beat = null;
    this.emit();
    done?.();
  }

  private applyMasterGain(): void {
    const master = this.master;
    const ctx = this.ctx;
    if (!master || !ctx) return;
    const target = this.muted ? 0 : this.volume;
    try {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(target, ctx.currentTime, VOLUME_SMOOTHING_SEC);
    } catch {
      master.gain.value = target;
    }
  }

  private buildSnapshot(): EngineSnapshot {
    return {
      status: this.status,
      volume: this.volume,
      muted: this.muted,
      playing: !!this.scheduler?.isPlaying,
      paused: !!this.scheduler?.isPaused,
      currentBeat: this.beat,
    };
  }

  private emit(): void {
    const next = this.buildSnapshot();
    const prev = this.snapshot;
    if (
      prev.status === next.status &&
      prev.volume === next.volume &&
      prev.muted === next.muted &&
      prev.playing === next.playing &&
      prev.paused === next.paused &&
      prev.currentBeat === next.currentBeat
    ) {
      return;
    }
    this.snapshot = next;
    for (const l of [...this.listeners]) l(next);
  }

  /** Exposed for diagnostics/tests: the limiter node (null before unlock). */
  get limiterNode(): DynamicsCompressorNode | null {
    return this.limiter;
  }
}
