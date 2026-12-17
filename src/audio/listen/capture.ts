/**
 * Microphone capture for the listening engine: a contiguous, timestamped sample stream.
 *
 * Privacy (enforced by design and by listen/privacy.test.ts):
 * - Permission is requested ONLY inside start(), which the UI calls from an explicit learner action.
 * - Samples are analysed in memory and dropped; nothing is recorded, stored or uploaded. The only
 *   object URL created is for the inline AudioWorklet module source (code, not audio).
 * - stop() releases every track, disconnects every node and closes the AudioContext. It also runs
 *   automatically when the page becomes hidden or the input track ends.
 * - Nothing is ever routed to the speakers (the worklet feeds a zero-gain node only so that every
 *   browser keeps pulling it).
 *
 * Path 1: AudioWorklet (inline Blob-URL module, so it works offline in the PWA) posts 1024-sample
 *         blocks stamped with their exact sample frame (currentFrame).
 * Path 2 (fallback when AudioWorklet is missing or fails): an AnalyserNode polled on a timer; the
 *         newest samples since the last poll are taken from its time-domain buffer and stamped with
 *         the context clock. Gaps (e.g. a throttled timer) make the consumer re-anchor.
 *
 * iOS/Safari: the AudioContext is created and resume()d synchronously inside start() — that is,
 * inside the user's gesture — BEFORE awaiting getUserMedia. 44.1 and 48 kHz both work; the sample
 * rate is whatever the context runs at.
 */
import { MIC_CONSTRAINTS, classifyMicError } from '../mic/micAdapter';

export type CaptureStartResult = 'granted' | 'denied' | 'unavailable' | 'insecure-context';
export type CaptureStopReason = 'manual' | 'hidden' | 'track-ended' | 'interrupted';
export type CapturePath = 'worklet' | 'analyser';

/** Receives contiguous blocks; `startTime` is the AudioContext time of block[0]. */
export type BlockSink = (block: Float32Array, startTime: number) => void;

export interface CaptureDeps {
  getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream>;
  createContext?: () => AudioContext;
  /** Force a path (tests / diagnostics). Default: worklet, falling back to analyser. */
  path?: CapturePath;
  /** Timer for the analyser path. */
  setInterval?: (fn: () => void, ms: number) => number;
  clearInterval?: (h: number) => void;
  /** Override the secure-context check (tests). */
  isSecureContext?: () => boolean;
}

export interface CaptureStartOptions {
  onStopped?: (reason: CaptureStopReason) => void;
}

/** Worklet block size in samples (~21 ms at 48 kHz). */
export const WORKLET_BLOCK = 1024;
/** Analyser buffer and poll interval for the fallback path. */
export const ANALYSER_FFT_SIZE = 8192;
export const ANALYSER_POLL_MS = 20;

/** AudioWorkletProcessor source. Mono (channel 0), batched, transferred (no copies kept). */
export const WORKLET_SOURCE = `
class HarmoniaListenTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = ${WORKLET_BLOCK};
    this.buf = new Float32Array(this.size);
    this.fill = 0;
    this.start = 0;
    this.alive = true;
    this.port.onmessage = (e) => { if (e.data === 'stop') this.alive = false; };
  }
  process(inputs) {
    if (!this.alive) return false;
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      if (this.fill === 0) this.start = currentFrame + i;
      this.buf[this.fill++] = ch[i];
      if (this.fill === this.size) {
        this.port.postMessage({ frame: this.start, samples: this.buf }, [this.buf.buffer]);
        this.buf = new Float32Array(this.size);
        this.fill = 0;
      }
    }
    return true;
  }
}
registerProcessor('harmonia-listen-tap', HarmoniaListenTap);
`;

function defaultGetUserMedia(): CaptureDeps['getUserMedia'] {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (!md || typeof md.getUserMedia !== 'function') return undefined;
  return (c) => md.getUserMedia(c);
}

function defaultCreateContext(): AudioContext {
  const g = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (!Ctor) throw new Error('Web Audio unavailable');
  return new Ctor({ latencyHint: 'interactive' });
}

/** One capture session at a time. Construct freely; nothing happens until start(). */
export class AudioCapture {
  private readonly deps: CaptureDeps;
  private generation = 0;
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private nodes: AudioNode[] = [];
  private workletPort: MessagePort | null = null;
  private timer: number | null = null;
  private sink: BlockSink | null = null;
  private onStopped: ((r: CaptureStopReason) => void) | undefined;
  private readonly trackListeners: Array<{ track: MediaStreamTrack; fn: () => void }> = [];
  private activePath: CapturePath | null = null;

  private readonly onVisibility = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') this.stopWith('hidden');
  };

  private readonly onContextState = (): void => {
    const ctx = this.context;
    if (!ctx || !this.stream) return;
    const state = ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      ctx.resume().catch(() => this.stopWith('interrupted'));
    } else if (state === 'closed') {
      this.stopWith('interrupted');
    }
  };

  constructor(deps: CaptureDeps = {}) {
    this.deps = deps;
  }

  get isActive(): boolean {
    return this.stream !== null;
  }

  get sampleRate(): number | null {
    return this.context?.sampleRate ?? null;
  }

  /** Which capture path is running (null when stopped). */
  get path(): CapturePath | null {
    return this.activePath;
  }

  /** Current AudioContext time, or null when stopped. */
  currentTime(): number | null {
    return this.context ? this.context.currentTime : null;
  }

  /** Map a context time to performance.now() milliseconds (null when unknown). */
  toPerformanceTime(contextTime: number): number | null {
    const ctx = this.context;
    if (!ctx || typeof ctx.getOutputTimestamp !== 'function') return null;
    const ts = ctx.getOutputTimestamp();
    if (ts.contextTime === undefined || ts.performanceTime === undefined) return null;
    return ts.performanceTime + (contextTime - ts.contextTime) * 1000;
  }

  /**
   * Open the microphone and stream blocks to `sink`. MUST be called from a user gesture handler.
   * Resolves 'granted', 'denied', 'unavailable' (no device/API, failure, or stop() during the
   * prompt) or 'insecure-context' (page not served over HTTPS/localhost).
   */
  async start(sink: BlockSink, opts: CaptureStartOptions = {}): Promise<CaptureStartResult> {
    if (this.isActive) {
      this.sink = sink;
      if (opts.onStopped) this.onStopped = opts.onStopped;
      return 'granted';
    }
    const gen = ++this.generation;
    const secure = this.deps.isSecureContext
      ? this.deps.isSecureContext()
      : typeof window === 'undefined' || window.isSecureContext !== false;
    if (!secure) return 'insecure-context';
    const getUserMedia = this.deps.getUserMedia ?? defaultGetUserMedia();
    if (!getUserMedia) return 'unavailable';

    // Create and resume the context synchronously, inside the gesture (iOS requirement).
    let context: AudioContext;
    try {
      context = (this.deps.createContext ?? defaultCreateContext)();
    } catch {
      return 'unavailable';
    }
    this.context = context;
    if (context.state === 'suspended') context.resume().catch(() => undefined);

    let stream: MediaStream;
    try {
      stream = await getUserMedia(MIC_CONSTRAINTS);
    } catch (err) {
      if (gen === this.generation) this.release();
      return classifyMicError(err);
    }
    if (gen !== this.generation) {
      stopTracks(stream); // stopped while the prompt was open
      return 'unavailable';
    }
    this.stream = stream;
    this.sink = sink;

    try {
      const source = context.createMediaStreamSource(stream);
      this.nodes.push(source);
      const wantWorklet = this.deps.path !== 'analyser';
      let path: CapturePath = 'analyser';
      if (wantWorklet && (await this.tryWorklet(context, source, gen))) path = 'worklet';
      if (gen !== this.generation) return 'unavailable';
      if (path === 'analyser') this.startAnalyser(context, source, gen);
      this.activePath = path;
    } catch {
      if (gen === this.generation) this.release();
      return 'unavailable';
    }

    for (const track of stream.getTracks()) {
      const fn = (): void => this.stopWith('track-ended');
      track.addEventListener?.('ended', fn);
      this.trackListeners.push({ track, fn });
    }
    context.addEventListener?.('statechange', this.onContextState);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibility);
      if (document.visibilityState === 'hidden') {
        this.stopWith('hidden');
        return 'unavailable';
      }
    }
    this.onStopped = opts.onStopped;
    return 'granted';
  }

  private async tryWorklet(context: AudioContext, source: AudioNode, gen: number): Promise<boolean> {
    const worklet = (context as { audioWorklet?: AudioWorklet }).audioWorklet;
    const NodeCtor = (globalThis as { AudioWorkletNode?: typeof AudioWorkletNode }).AudioWorkletNode;
    if (!worklet || !NodeCtor || typeof URL === 'undefined' || typeof Blob === 'undefined') return false;
    let url: string | null = null;
    try {
      url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
      await worklet.addModule(url);
    } catch {
      return false;
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
    if (gen !== this.generation) return false;
    const node = new NodeCtor(context, 'harmonia-listen-tap', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    const silent = context.createGain();
    silent.gain.value = 0;
    source.connect(node);
    node.connect(silent);
    silent.connect(context.destination);
    this.nodes.push(node, silent);
    const sr = context.sampleRate;
    node.port.onmessage = (e: MessageEvent<{ frame: number; samples: Float32Array }>) => {
      if (gen !== this.generation || !this.sink) return;
      this.sink(e.data.samples, e.data.frame / sr);
    };
    this.workletPort = node.port;
    return true;
  }

  private startAnalyser(context: AudioContext, source: AudioNode, gen: number): void {
    const analyser = context.createAnalyser();
    analyser.fftSize = ANALYSER_FFT_SIZE;
    analyser.smoothingTimeConstant = 0;
    source.connect(analyser);
    this.nodes.push(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const sr = context.sampleRate;
    let lastEnd: number | null = null;
    const poll = (): void => {
      if (gen !== this.generation || !this.sink) return;
      const end = context.currentTime;
      const endFrame = Math.round(end * sr);
      let n = lastEnd === null ? 2048 : endFrame - lastEnd;
      if (n <= 0) return;
      n = Math.min(n, buf.length);
      analyser.getFloatTimeDomainData(buf);
      const block = buf.slice(buf.length - n);
      lastEnd = endFrame;
      this.sink(block, (endFrame - n) / sr);
    };
    const setI = this.deps.setInterval ?? ((fn: () => void, ms: number) => setInterval(fn, ms) as unknown as number);
    this.timer = setI(poll, ANALYSER_POLL_MS);
  }

  /** Stop capturing and release the microphone. Safe to call any number of times. */
  stop(): void {
    this.stopWith('manual');
  }

  private stopWith(reason: CaptureStopReason): void {
    this.generation++;
    const wasActive = this.isActive;
    this.release();
    const cb = this.onStopped;
    this.onStopped = undefined;
    if (wasActive && cb) cb(reason);
  }

  private release(): void {
    if (this.timer !== null) {
      const clearI = this.deps.clearInterval ?? ((h: number) => clearInterval(h));
      clearI(this.timer);
      this.timer = null;
    }
    if (this.workletPort) {
      safely(() => this.workletPort?.postMessage('stop'));
      this.workletPort.onmessage = null;
      this.workletPort = null;
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    for (const { track, fn } of this.trackListeners.splice(0)) track.removeEventListener?.('ended', fn);
    for (const n of this.nodes.splice(0)) safely(() => n.disconnect());
    if (this.stream) stopTracks(this.stream);
    const ctx = this.context;
    if (ctx) {
      ctx.removeEventListener?.('statechange', this.onContextState);
      if (ctx.state !== 'closed') {
        safely(() => {
          const p = ctx.close();
          if (p && typeof p.catch === 'function') p.catch(() => undefined);
        });
      }
    }
    this.stream = null;
    this.context = null;
    this.sink = null;
    this.activePath = null;
  }
}

function stopTracks(stream: MediaStream): void {
  for (const t of stream.getTracks()) safely(() => t.stop());
}

function safely(fn: () => void): void {
  try {
    fn();
  } catch {
    // Releasing resources must never throw into the UI.
  }
}
