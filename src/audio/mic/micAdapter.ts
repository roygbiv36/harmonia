/**
 * Optional microphone adapter for single-note practice (docs/AUDIO.md "Microphone phase 2").
 *
 * Privacy guarantees (enforced by design and by tests):
 * - Permission is requested ONLY inside start(), which the UI calls after an explicit learner
 *   action. Nothing is requested at construction or app startup.
 * - Audio is analysed locally, frame by frame. Samples only ever live in one reusable analysis
 *   buffer that is overwritten every frame and zeroed on stop. No recording, no persistence,
 *   no uploads.
 * - stop() releases EVERY track, disconnects nodes and closes the AudioContext. It also runs
 *   automatically when the page becomes hidden or the input track ends.
 * - The analyser is never connected to the speakers (no monitoring / feedback loop).
 */
import type { PitchEstimate } from '../../practice/types';
import { detectPitch, type DetectPitchOptions } from './yin';

export type MicStartResult = 'granted' | 'denied' | 'unavailable';

/** Why the adapter stopped, reported to the optional onStopped callback. */
export type MicStopReason = 'manual' | 'hidden' | 'track-ended';

export interface MicAdapterDeps {
  getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream>;
  createContext?: () => AudioContext;
  requestFrame?: (cb: () => void) => number;
  cancelFrame?: (h: number) => void;
  /** Monotonic clock in ms for frame timestamps. Default performance.now(). */
  now?: () => number;
  /** Pitch detector options (defaults from yin.ts). */
  detectOptions?: DetectPitchOptions;
}

export interface MicStartOptions {
  /** Called once whenever an active session stops (including via stop()). */
  onStopped?: (reason: MicStopReason) => void;
}

/** Analysis frame size (samples). 2048 covers E2 at 44.1/48 kHz with the YIN lag range. */
export const MIC_FFT_SIZE = 2048;

/**
 * Raw input: browser voice processing is disabled because echo cancellation, noise suppression
 * and auto gain distort or gate sustained instrument tones.
 */
export const MIC_CONSTRAINTS: MediaStreamConstraints = Object.freeze({
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  video: false,
});

/** Map a getUserMedia rejection to a start result. */
export function classifyMicError(err: unknown): Exclude<MicStartResult, 'granted'> {
  const name = typeof err === 'object' && err !== null && 'name' in err ? String((err as { name: unknown }).name) : '';
  return name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError'
    ? 'denied'
    : 'unavailable';
}

function defaultGetUserMedia(): MicAdapterDeps['getUserMedia'] {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (!md || typeof md.getUserMedia !== 'function') return undefined;
  return (c) => md.getUserMedia(c);
}

function defaultCreateContext(): AudioContext {
  const g = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (!Ctor) throw new Error('Web Audio unavailable');
  return new Ctor();
}

/** Single-note microphone analysis session. Construct freely; nothing happens until start(). */
export class MicAdapter {
  private readonly deps: MicAdapterDeps;
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private buffer: Float32Array<ArrayBuffer> | null = null;
  private frameHandle: number | null = null;
  private onStopped: ((reason: MicStopReason) => void) | undefined;
  /** Latest estimate callback; replaced by a later start() so it always reaches the newest caller. */
  private onEstimate: ((e: PitchEstimate, timeMs: number) => void) | null = null;
  private readonly trackEndedListeners: Array<{ track: MediaStreamTrack; fn: () => void }> = [];
  /** Incremented by every start()/stop() so a stale pending start() can detect cancellation. */
  private generation = 0;
  private pending: Promise<MicStartResult> | null = null;
  private pendingOnStopped: ((reason: MicStopReason) => void) | undefined;

  private readonly onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') this.stopWith('hidden');
  };

  constructor(deps: MicAdapterDeps = {}) {
    this.deps = deps;
  }

  /** True while the microphone stream is open and being analysed. */
  get isActive(): boolean {
    return this.stream !== null;
  }

  /**
   * Request microphone access and start per-frame pitch analysis.
   * Resolves 'granted' (analysis running), 'denied' (permission refused) or 'unavailable'
   * (no device, no API, failure, or stop() was called before access was granted).
   *
   * Calling start() again while active (or while the permission prompt is open) does not request
   * permission again; it redirects estimates (and onStopped, if given) to the newest caller.
   */
  start(
    onEstimate: (e: PitchEstimate, timeMs: number) => void,
    options: MicStartOptions = {},
  ): Promise<MicStartResult> {
    this.onEstimate = onEstimate;
    if (this.isActive) {
      if (options.onStopped) this.onStopped = options.onStopped;
      return Promise.resolve('granted');
    }
    if (this.pending) {
      if (options.onStopped) this.pendingOnStopped = options.onStopped;
      return this.pending;
    }
    this.pendingOnStopped = options.onStopped;
    const p = this.doStart().finally(() => {
      if (this.pending === p) this.pending = null;
    });
    this.pending = p;
    return p;
  }

  private async doStart(): Promise<MicStartResult> {
    const gen = ++this.generation;
    const getUserMedia = this.deps.getUserMedia ?? defaultGetUserMedia();
    if (!getUserMedia) return 'unavailable';

    let stream: MediaStream;
    try {
      stream = await getUserMedia(MIC_CONSTRAINTS);
    } catch (err) {
      return classifyMicError(err);
    }
    if (gen !== this.generation) {
      // stop() was called while the permission prompt was open: release immediately.
      stopAllTracks(stream);
      return 'unavailable';
    }

    let context: AudioContext;
    try {
      context = (this.deps.createContext ?? defaultCreateContext)();
    } catch {
      stopAllTracks(stream);
      return 'unavailable';
    }

    this.stream = stream;
    this.context = context;
    try {
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = MIC_FFT_SIZE;
      source.connect(analyser);
      this.source = source;
      this.analyser = analyser;
      this.buffer = new Float32Array(analyser.fftSize);
    } catch {
      this.onStopped = undefined;
      this.release();
      return 'unavailable';
    }

    if (context.state === 'suspended' && typeof context.resume === 'function') {
      context.resume().catch(() => undefined);
    }
    for (const track of stream.getTracks()) {
      const fn = (): void => this.stopWith('track-ended');
      track.addEventListener?.('ended', fn);
      this.trackEndedListeners.push({ track, fn });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
      if (document.visibilityState === 'hidden') {
        // Never reported as granted, so no onStopped either: the caller just sees 'unavailable'.
        this.stopWith('hidden');
        return 'unavailable';
      }
    }
    this.onStopped = this.pendingOnStopped;
    this.pendingOnStopped = undefined;

    const requestFrame = this.deps.requestFrame ?? ((cb: () => void) => requestAnimationFrame(cb));
    const now = this.deps.now ?? (() => performance.now());
    const tick = (): void => {
      if (gen !== this.generation || !this.analyser || !this.buffer || !this.context) return;
      this.frameHandle = null;
      try {
        this.analyser.getFloatTimeDomainData(this.buffer);
        const estimate = detectPitch(this.buffer, this.context.sampleRate, this.deps.detectOptions);
        this.onEstimate?.(estimate, now());
      } finally {
        // A throwing callback must not silently freeze analysis while the mic stays open.
        if (gen === this.generation && this.isActive) this.frameHandle = requestFrame(tick);
      }
    };
    this.frameHandle = requestFrame(tick);
    return 'granted';
  }

  /** Stop analysis and release the microphone. Safe to call any number of times. */
  stop(): void {
    this.stopWith('manual');
  }

  private stopWith(reason: MicStopReason): void {
    this.generation++; // cancels any pending start() and any in-flight frame
    // A pending start() now resolves 'unavailable'; a later start() must issue a fresh request
    // instead of joining that cancelled one.
    this.pending = null;
    this.pendingOnStopped = undefined;
    this.onEstimate = null;
    const wasActive = this.isActive;
    this.release();
    const cb = this.onStopped;
    this.onStopped = undefined;
    if (wasActive && cb) cb(reason);
  }

  private release(): void {
    if (this.frameHandle !== null) {
      const cancelFrame = this.deps.cancelFrame ?? ((h: number) => cancelAnimationFrame(h));
      cancelFrame(this.frameHandle);
      this.frameHandle = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    for (const { track, fn } of this.trackEndedListeners.splice(0)) {
      track.removeEventListener?.('ended', fn);
    }
    safely(() => this.source?.disconnect());
    safely(() => this.analyser?.disconnect());
    if (this.stream) stopAllTracks(this.stream);
    if (this.context && this.context.state !== 'closed') {
      const ctx = this.context;
      safely(() => {
        const closing = ctx.close();
        if (closing && typeof closing.catch === 'function') closing.catch(() => undefined);
      });
    }
    this.buffer?.fill(0);
    this.buffer = null;
    this.source = null;
    this.analyser = null;
    this.stream = null;
    this.context = null;
  }
}

function stopAllTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) safely(() => track.stop());
}

function safely(fn: () => void): void {
  try {
    fn();
  } catch {
    // Releasing resources must never throw into the UI.
  }
}
