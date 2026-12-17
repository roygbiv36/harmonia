/**
 * Streaming onset detection by spectral flux with an adaptive threshold (pure, deterministic).
 *
 * Frames of ~21 ms (1024 samples at 44.1/48 kHz), hop ~5.3 ms (256). Per frame: Hann window, FFT,
 * log magnitude L = ln(ε + |X|) over 60 Hz–6 kHz, with ε tied to the running noise floor so the
 * flux does not depend on the input level; flux = mean positive change of L from the previous
 * frame. A frame is a sub-onset when its flux
 *   - is a local maximum (one frame of look-ahead),
 *   - exceeds median(recent flux) × `ratio` + `delta`,
 *   - exceeds a decaying fraction of the last peak (post-onset masking: the decay of a loud strum,
 *     with its beating partials, must not look like new attacks), and
 *   - the frame is louder than the running noise floor by `minRiseDb`.
 * Sub-onsets closer than `groupGapSec` to the previous one are grouped into one musical event: a
 * strum's strings (5–40 ms apart) are one event; the group's first sub-onset is the event time.
 *
 * Times are in the caller's clock (seconds), derived from the sample index, so they line up with
 * the AudioContext clock when the caller feeds AudioContext-timed blocks.
 */
import { fft, hannWindow, nextPowerOfTwo } from './fft';

export interface OnsetConfig {
  /** Frame length, seconds (rounded up to a power of two in samples). */
  frameSec: number;
  /** Hop, seconds. */
  hopSec: number;
  /** Log floor ε as a multiple of the noise-floor RMS (level-independent flux). */
  epsilonFloor: number;
  /** Post-onset masking: threshold ≥ maskRatio × last peak flux, decaying with maskTauSec. */
  maskRatio: number;
  maskTauSec: number;
  /** Threshold = median × ratio + delta. */
  ratio: number;
  delta: number;
  /** Median history length, seconds. */
  historySec: number;
  /** Minimum frame level above the noise floor, dB. */
  minRiseDb: number;
  /** Absolute minimum frame RMS for an onset. */
  minRms: number;
  /** Sub-onsets within this gap of the previous one belong to the same event. */
  groupGapSec: number;
  /** An event never spans more than this. */
  maxGroupSec: number;
  /** Weak attacks (later strings of a slow strum under the post-onset mask): flux ≥ max(actMin,
   *  actRatio × median) at a local maximum, with the frame level rising by ≥ actRiseDb. */
  actMin: number;
  actRatio: number;
  actRiseDb: number;
}

export const DEFAULT_ONSET_CONFIG: Readonly<OnsetConfig> = Object.freeze({
  frameSec: 0.021,
  hopSec: 0.0053,
  epsilonFloor: 3,
  maskRatio: 0.35,
  maskTauSec: 0.1,
  ratio: 1.5,
  delta: 0.06,
  historySec: 0.4,
  minRiseDb: 9,
  minRms: 0.0008,
  groupGapSec: 0.06,
  maxGroupSec: 0.25,
  actMin: 0.2,
  actRatio: 1.6,
  actRiseDb: 0.2,
});

export interface SubOnset {
  /** Estimated onset time (caller's clock), seconds. */
  time: number;
  /** A weak attack: never starts a new event, but tells the analysis to wait for it. */
  weak?: boolean;
  /** Level rise into the flux peak, dB (real attacks rise; decay flicker does not). */
  riseDb: number;
  flux: number;
  /** Frame RMS at detection. */
  rms: number;
}

export interface OnsetFrame {
  /** Time of the frame centre. */
  time: number;
  rms: number;
  flux: number;
  /** Running noise-floor RMS estimate. */
  floor: number;
}

/**
 * Streaming spectral-flux onset detector. Feed contiguous samples with push(); it calls back for
 * every analysed frame and every detected sub-onset.
 */
export class OnsetDetector {
  readonly frameLength: number;
  readonly hop: number;
  readonly config: OnsetConfig;
  /** Ring buffer of the last frameLength samples. */
  private readonly buf: Float32Array;
  private write = 0;
  private filled = 0;
  private sinceHop = 0;
  private prevLog: Float64Array | null = null;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly kLo: number;
  private readonly kHi: number;
  private readonly history: number[] = [];
  private readonly historyLen: number;
  private floor = 0;
  private floorInit = false;
  private pending: { frame: OnsetFrame; isCandidate: boolean; isActivity: boolean; rise: number } | null = null;
  private prevRms = 0;
  private prevFlux = 0;
  private peakFlux = 0;
  private peakTime = -Infinity;
  /** Per-bin noise magnitude factor for a Hann frame (relates floor RMS to bin magnitude). */
  private readonly binNoise: number;

  constructor(
    readonly sampleRate: number,
    config: Partial<OnsetConfig> = {},
  ) {
    this.config = { ...DEFAULT_ONSET_CONFIG, ...config };
    this.frameLength = nextPowerOfTwo(Math.round(this.config.frameSec * sampleRate));
    this.hop = Math.max(1, Math.round(this.config.hopSec * sampleRate));
    this.buf = new Float32Array(this.frameLength);
    this.re = new Float64Array(this.frameLength);
    this.im = new Float64Array(this.frameLength);
    this.kLo = Math.max(1, Math.floor((60 * this.frameLength) / sampleRate));
    this.kHi = Math.min(this.frameLength / 2, Math.ceil((6000 * this.frameLength) / sampleRate));
    this.historyLen = Math.max(8, Math.round(this.config.historySec / (this.hop / sampleRate)));
    const w = hannWindow(this.frameLength);
    let s2 = 0;
    for (let i = 0; i < w.length; i++) s2 += w[i]! * w[i]!;
    this.binNoise = (Math.sqrt(s2) * 2) / (this.frameLength / 2);
  }

  /** Forget all state (e.g. after a muted stretch or a gap in the stream). */
  reset(): void {
    this.filled = 0;
    this.write = 0;
    this.sinceHop = 0;
    this.prevLog = null;
    this.history.length = 0;
    this.pending = null;
    this.prevFlux = 0;
    this.prevRms = 0;
    this.peakFlux = 0;
    this.peakTime = -Infinity;
  }

  /**
   * Feed samples. `startTime` is the time of samples[0]. Calls `onFrame` for each analysed frame and
   * `onOnset` for each sub-onset (one frame late, because of the local-maximum test).
   */
  push(
    samples: ArrayLike<number>,
    startTime: number,
    onOnset: (o: SubOnset) => void,
    onFrame?: (f: OnsetFrame) => void,
  ): void {
    const n = this.frameLength;
    for (let i = 0; i < samples.length; i++) {
      this.buf[this.write] = samples[i]!;
      this.write = this.write + 1 === n ? 0 : this.write + 1;
      if (this.filled < n) this.filled++;
      if (this.filled < n) continue;
      this.sinceHop++;
      if (this.sinceHop < this.hop && this.prevLog !== null) continue;
      this.sinceHop = 0;
      // Frame covers samples [i − n + 1, i] of this block; its centre time:
      const centre = startTime + (i - n / 2 + 1) / this.sampleRate;
      this.analyse(centre, onOnset, onFrame);
    }
  }

  private analyse(centre: number, onOnset: (o: SubOnset) => void, onFrame?: (f: OnsetFrame) => void): void {
    const n = this.frameLength;
    const w = hannWindow(n);
    let sq = 0;
    for (let i = 0; i < n; i++) {
      // Oldest sample sits at the write index.
      const j = this.write + i;
      const v = this.buf[j >= n ? j - n : j]!;
      sq += v * v;
      this.re[i] = v * w[i]!;
      this.im[i] = 0;
    }
    const rms = Math.sqrt(sq / n);
    fft(this.re, this.im);
    const count = this.kHi - this.kLo + 1;
    const logs = new Float64Array(count);
    const scale = 2 / (n / 2);
    const floorRms = this.floorInit ? this.floor : rms;
    // ε also stays ≥ −50 dB re the current frame, so near-silent bins of a clean signal cannot flicker.
    const eps = Math.max(1e-6, this.config.epsilonFloor * floorRms * this.binNoise, 0.003 * rms * this.binNoise);
    for (let k = this.kLo; k <= this.kHi; k++) {
      logs[k - this.kLo] = Math.log(eps + Math.hypot(this.re[k]!, this.im[k]!) * scale);
    }
    let flux = 0;
    if (this.prevLog) {
      for (let j = 0; j < count; j++) {
        const d = logs[j]! - this.prevLog[j]!;
        if (d > 0) flux += d;
      }
      flux /= count;
    }
    this.prevLog = logs;
    // Noise floor: follows decreases quickly, rises slowly (+3 dB/s), never below 1e-7.
    const base = Math.max(rms, 1e-7);
    if (!this.floorInit) {
      this.floor = base;
      this.floorInit = true;
    } else if (base < this.floor) this.floor = 0.7 * this.floor + 0.3 * base;
    else this.floor = Math.min(base, this.floor * Math.pow(10, (3 * (this.hop / this.sampleRate)) / 20));
    const frame: OnsetFrame = { time: centre, rms, flux, floor: this.floor };
    onFrame?.(frame);

    // Adaptive threshold from the median of recent flux values.
    const sorted = [...this.history].sort((a, b) => a - b);
    const median = sorted.length ? sorted[sorted.length >> 1]! : 0;
    const masking = this.config.maskRatio * this.peakFlux * Math.exp(-(centre - this.peakTime) / this.config.maskTauSec);
    const threshold = Math.max(median * this.config.ratio + this.config.delta, masking);
    const loudEnough = rms >= this.config.minRms && rms >= this.floor * Math.pow(10, this.config.minRiseDb / 20);
    const isCandidate = this.history.length >= 4 && flux > threshold && loudEnough;
    const riseDb = this.prevRms > 0 ? 20 * Math.log10(Math.max(rms, 1e-12) / this.prevRms) : 0;
    const isActivity =
      !isCandidate && this.history.length >= 4 && loudEnough && riseDb >= this.config.actRiseDb &&
      flux >= Math.max(this.config.actMin, this.config.actRatio * median);
    this.prevRms = Math.max(rms, 1e-12);

    // Local maximum with one frame of look-ahead: confirm the previous frame now.
    const prev = this.pending;
    if (prev && prev.isCandidate && prev.frame.flux >= flux && prev.frame.flux > this.prevFlux) {
      // The flux peak lags the true onset by ~a quarter frame (energy must fill the window).
      onOnset({ time: prev.frame.time - (0.25 * n) / this.sampleRate, flux: prev.frame.flux, rms: prev.frame.rms, riseDb: prev.rise });
      this.peakFlux = prev.frame.flux;
      this.peakTime = prev.frame.time;
    } else if (prev && (prev.isActivity || prev.isCandidate) && prev.frame.flux >= flux && prev.frame.flux > this.prevFlux) {
      onOnset({ time: prev.frame.time - (0.25 * n) / this.sampleRate, flux: prev.frame.flux, rms: prev.frame.rms, riseDb: prev.rise, weak: true });
    }
    this.prevFlux = prev ? prev.frame.flux : 0;
    // Activity is judged on the rise into the peak frame or the frame before it.
    this.pending = {
      frame,
      isCandidate,
      isActivity: isActivity || (prev?.isActivity === true && flux > prev.frame.flux),
      rise: Math.max(riseDb, prev && flux > prev.frame.flux ? prev.rise : -Infinity),
    };
    this.history.push(flux);
    if (this.history.length > this.historyLen) this.history.shift();
  }
}
