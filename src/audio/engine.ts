/**
 * AudioEngine: the only code that touches the real Web Audio API (docs/AUDIO.md, ARCHITECTURE.md
 * "Audio": expose start/stop and status; never couple the audio clock to the render cycle).
 *
 * - Never creates an AudioContext at construction; unlock() (from a user gesture) does.
 * - Master chain: per-note gain → master gain (volume) → limiter (DynamicsCompressor) → destination.
 * - Every play* call stops what is playing first, so sounds never pile up.
 * - Muted = no notes are scheduled at all.
 * - Interruptions (context 'suspended'/'interrupted', page hidden) pause/stop playback; nothing
 *   keeps playing in the background. resume()/unlock() recover.
 *
 * See docs/adr/0005-audio-synthesis-and-scheduling.md.
 */
import type { Voicing } from '../domain/types';
import { LookaheadScheduler, type PlaybackHandlers, type ProgressionPlanOptions } from './scheduler';
import { soundingNotes } from '../domain/pitch';
import { planCompare, planNote, planStrum, planString, type CompareOptions, type StrumPlanOptions } from './strum';
import { PluckCache } from './synth';
import type { AudioClock, AudioStatus, BeatEvent, NoteOutput, ScheduledNote } from './types';

/** Conservative default master volume. */
export const DEFAULT_VOLUME = 0.7;
/** Gain ramp used when cancelling notes, seconds (avoids clicks). */
export const STOP_RAMP_SEC = 0.01;
/** Release after a note's scheduled end, seconds. */
export const NOTE_RELEASE_SEC = 0.06;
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
  /** Shared pluck cache. */
  cache?: PluckCache;
}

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

/** NoteOutput backed by AudioBufferSourceNodes playing cached Karplus–Strong buffers. */
export class WebAudioOutput implements NoteOutput {
  readonly clock: AudioClock;
  private readonly buffers = new Map<number, AudioBuffer>();

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly destination: AudioNode,
    private readonly cache: PluckCache = new PluckCache(),
  ) {
    this.clock = { now: () => ctx.currentTime };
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
   * Render (and cache) the buffers for these MIDI notes ahead of time, so first-use synthesis
   * does not happen inside a scheduler tick and push notes late. Invalid pitches are ignored.
   */
  prepare(midis: Iterable<number>): void {
    for (const midi of midis) {
      try {
        this.bufferFor(midi);
      } catch {
        /* unrenderable pitch: scheduleNote will skip it */
      }
    }
  }

  scheduleNote(note: ScheduledNote): { cancel(): void } {
    const ctx = this.ctx;
    const level = Number.isFinite(note.gain) ? Math.min(1, Math.max(0, note.gain)) : 0;
    if (level === 0 || !Number.isFinite(note.midi)) return NOOP_HANDLE;
    let buffer: AudioBuffer;
    try {
      buffer = this.bufferFor(note.midi);
    } catch {
      return NOOP_HANDLE; // pitch too high for the sample rate: never throw inside a tick
    }
    const start = Math.max(note.startTime, ctx.currentTime);
    const end = start + Math.max(0.02, Math.min(note.duration, buffer.duration - NOTE_RELEASE_SEC));
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(level, start);
    amp.gain.setValueAtTime(level, end);
    amp.gain.linearRampToValueAtTime(0, end + NOTE_RELEASE_SEC);
    src.connect(amp);
    amp.connect(this.destination);
    let done = false;
    const cleanup = (): void => {
      try {
        src.disconnect();
        amp.disconnect();
      } catch {
        /* already disconnected */
      }
    };
    src.onended = () => {
      done = true;
      cleanup();
    };
    src.start(start);
    src.stop(end + NOTE_RELEASE_SEC);
    return {
      cancel: () => {
        if (done) return;
        done = true;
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
    this.emit();
    return this.status;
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

    const web = new WebAudioOutput(ctx, master, this.cache);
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
