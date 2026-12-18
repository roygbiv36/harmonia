/**
 * Records single plucks for the own-guitar voice (docs/adr/0019-personal-model-and-voice.md). The learner opted in
 * to this explicitly: unlike the listening engine (which never keeps audio), this keeps ~3.5 s of one note in
 * memory, long enough to build a root; only the built root is stored (IndexedDB, on this device), and the raw
 * recording is dropped. Uses the listening engine's AudioCapture (same constraints: no echo cancellation, noise
 * suppression or AGC), started only from a tap.
 */
import { AudioCapture, type CaptureDeps, type CaptureStartResult } from '../../listen/capture';

export interface RecordOptions {
  /** Seconds kept after the pluck. */
  seconds?: number;
  /** Seconds kept before the pluck. */
  prerollSec?: number;
  /** Give up after this long without a pluck, seconds. */
  waitSec?: number;
  /** Level meter (block RMS) while waiting and recording. */
  onLevel?: (rms: number) => void;
  /** Called when the pluck is heard and recording proper begins. */
  onPluck?: () => void;
}

export interface Recording {
  samples: Float32Array;
  sampleRate: number;
}

function blockRms(b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < b.length; i++) s += b[i]! * b[i]!;
  return Math.sqrt(s / Math.max(1, b.length));
}

export class NoteRecorder {
  private readonly capture: AudioCapture;
  private sink: ((block: Float32Array) => void) | null = null;

  constructor(deps?: CaptureDeps) {
    this.capture = new AudioCapture(deps);
  }

  get active(): boolean {
    return this.capture.isActive;
  }

  /** Ask for the microphone (call from a tap). */
  start(): Promise<CaptureStartResult> {
    return this.capture.start((block) => this.sink?.(block), { onStopped: () => (this.sink = null) });
  }

  stop(): void {
    this.sink = null;
    this.capture.stop();
  }

  /**
   * Wait for a pluck (a block well above the running noise floor), then keep `seconds` after it (plus a short
   * pre-roll). Resolves null when no pluck arrives in time or capture stops.
   */
  record(opts: RecordOptions = {}): Promise<Recording | null> {
    const sr = this.capture.sampleRate;
    if (!sr || !this.capture.isActive) return Promise.resolve(null);
    const seconds = opts.seconds ?? 3.4;
    const preroll = Math.round((opts.prerollSec ?? 0.1) * sr);
    const waitBlocks = Math.ceil(((opts.waitSec ?? 20) * sr) / 1024);
    const want = Math.round(seconds * sr);
    return new Promise((resolve) => {
      const history: Float32Array[] = [];
      let floor = 0;
      let blocks = 0;
      let recording: Float32Array[] | null = null;
      let have = 0;
      const done = (r: Recording | null): void => {
        this.sink = null;
        resolve(r);
      };
      this.sink = (raw) => {
        const block = raw.slice(0);
        const rms = blockRms(block);
        opts.onLevel?.(rms);
        blocks++;
        if (!recording) {
          history.push(block);
          let kept = history.reduce((s, b) => s + b.length, 0);
          while (history.length > 1 && kept - history[0]!.length >= preroll) kept -= history.shift()!.length;
          const loud = rms > Math.max(0.01, floor * 6);
          floor = floor === 0 ? rms : floor * 0.95 + Math.min(rms, floor * 2) * 0.05;
          if (loud && blocks > 3) {
            recording = [...history];
            have = kept;
            opts.onPluck?.();
          } else if (blocks > waitBlocks) done(null);
          return;
        }
        recording.push(block);
        have += block.length;
        if (have >= want + preroll) {
          const out = new Float32Array(have);
          let o = 0;
          for (const b of recording) {
            out.set(b, o);
            o += b.length;
          }
          done({ samples: out, sampleRate: sr });
        }
      };
    });
  }
}
