/**
 * ListenerCore: the pure, deterministic streaming engine behind the listener.
 *
 * Feed it contiguous blocks of mono samples with their start time (seconds on any clock — the
 * capture layer uses the AudioContext clock). It emits ListenEvents:
 *
 *   onset → chord (every onset; kind 'strum' or 'pluck') and, for a pluck, note;
 *   plus level, silence and tuning events.
 *
 * Timing per strum (defaults):
 *   t0                first string detected (spectral flux)
 *   t0 + 90 ms        'onset' event (≥ 2 string attacks → strum; one attack → pluck only if YIN is
 *                     confident and the energy sits on that pitch's harmonics)
 *   window start      max(t0 + 60 ms, min(last attack, t0 + 200 ms) + 30 ms): the last string has
 *                     been struck and its attack transient has settled
 *   window end        start + 170 ms (8160 samples at 48 kHz): enough to separate semitones near
 *                     low E with the template fit
 *   'chord' event     as soon as the window is complete (+ compute time)
 * A new strum before the window completes abandons the previous analysis (its window would mix two
 * chords).
 *
 * Self-playback: muteDuring(from, to) (or setMuted) discards input in that span, cancels any
 * analysis whose window overlaps it, and restarts the onset detector afterwards, so the app's own
 * synth output can never be judged as the learner's playing ("sequential listen/play").
 * Headphones are still recommended.
 */
import { VOICINGS } from '../../catalog/voicings';
import type { Voicing } from '../../domain/types';
import { detectPitch } from '../mic/yin';
import { computeSpectrum, frameLengthFor, type AnalysisConfig } from './analysis';
import {
  decideIdentification,
  decideVerification,
  nearNeighbors,
  prepareIdentification,
  prepareVerification,
  type Identification,
  type StringVerdict,
  type VerifyThresholds,
} from './chord';
import { amplitudeSpectrum, nextPowerOfTwo } from './fft';
import { OnsetDetector, type OnsetConfig, type OnsetFrame, type SubOnset } from './onset';
import { Tuner } from './tuner';
import { estimateTuning, TuningTracker } from './tuning';
import type { ListenEvent, OnsetKind } from './types';
import { extractFeatures } from './personal/features';
import { fuseIdentification, fuseVerdict, type FusionOptions, type PersonalOpinion } from './personal/fusion';
import { predictPersonal, type PersonalModel } from './personal/model';

export interface CoreConfig {
  /** Analysis window, seconds. */
  analysisSec: number;
  /** Earliest window start after the first attack, seconds. */
  settleAfterFirstSec: number;
  /** Earliest window start after the last attack, seconds. */
  settleAfterLastSec: number;
  /** The window never waits for attacks later than this after the first one, seconds. */
  maxWaitForAttacksSec: number;
  /** After a strum, a weaker attack (flux below this fraction of the strum's peak) within
   *  `reattackGuardSec` is treated as decay flicker, not a new strum. */
  reattackRatio: number;
  reattackGuardSec: number;
  /** Strum/pluck decision delay after the first attack, seconds. */
  kindDecisionSec: number;
  /** YIN confidence needed to call a single attack a pluck. */
  pluckConfidence: number;
  /** Share of spectral energy on the YIN pitch's harmonics needed to call a single attack a pluck. */
  pluckHarmonicity: number;
  /** Level event interval, seconds. */
  levelIntervalSec: number;
  /** Quiet time before a 'silence' event, seconds. */
  silenceHoldSec: number;
  /** Sound counts as ended below floor + this many dB. */
  silenceRiseDb: number;
  /** Audio kept for analysis, seconds. */
  bufferSec: number;
  /** Run closed-set identification. 'auto' = always (over candidates, expectation's neighbours, or the catalog). */
  identify: 'auto' | 'off';
  /** Tuner mode: emit a 'note' (with a tuner reading) every ~50 ms while a pitch sustains. */
  continuousNotes: boolean;
  thresholds?: Partial<VerifyThresholds>;
  analysis?: Partial<AnalysisConfig>;
  onset?: Partial<OnsetConfig>;
  /**
   * The learner's personal chord model (ADR 0019), fused with the DSP verdicts; null/absent = DSP only. Plain data,
   * so it crosses into the worker. createListener fills it from the active personal model unless set explicitly.
   */
  personal?: PersonalModel | null;
  /** Attach the strum feature vector to every chord event (calibration only). */
  emitFeatures?: boolean;
  /** Fusion rule options (evaluation only; the defaults are the shipped rules). */
  fusion?: FusionOptions;
}

export const DEFAULT_CORE_CONFIG: Readonly<CoreConfig> = Object.freeze({
  analysisSec: 0.17,
  settleAfterFirstSec: 0.06,
  settleAfterLastSec: 0.03,
  maxWaitForAttacksSec: 0.2,
  reattackRatio: 0.5,
  reattackGuardSec: 0.35,
  kindDecisionSec: 0.09,
  pluckConfidence: 0.85,
  pluckHarmonicity: 0.8,
  levelIntervalSec: 0.1,
  silenceHoldSec: 0.15,
  silenceRiseDb: 6,
  bufferSec: 1.5,
  identify: 'auto',
  continuousNotes: false,
});

interface PendingEvent {
  onset: number;
  last: number;
  attacks: number;
  peakFlux: number;
  kind: OnsetKind | null;
  done: boolean;
  noteDone: boolean;
}

const KIND_FRAME_SEC = 0.085;

/** Share of 60 Hz–4 kHz spectral energy within ±40 cents of the harmonics of f0 (0…1). */
export function harmonicity(frame: ArrayLike<number>, sampleRate: number, f0: number): number {
  const fftSize = nextPowerOfTwo(frame.length) * 2;
  const amp = amplitudeSpectrum(frame, fftSize);
  const binHz = sampleRate / fftSize;
  const lo = Math.ceil(60 / binHz);
  const hi = Math.min(amp.length - 1, Math.floor(4000 / binHz));
  // Allow a window main-lobe half width (2 bins of the unpadded frame) or ±40 cents.
  const lobe = (2 * sampleRate) / frame.length;
  let total = 0;
  let onHarm = 0;
  for (let k = lo; k <= hi; k++) {
    const e = amp[k]! * amp[k]!;
    total += e;
    const f = k * binHz;
    const h = Math.max(1, Math.round(f / f0));
    const fh = h * f0;
    if (Math.abs(f - fh) <= Math.max(lobe, fh * 0.0234)) onHarm += e;
  }
  return total > 0 ? onHarm / total : 0;
}

/** Pure streaming listener. Deterministic given the same input blocks (except computeMs). */
export class ListenerCore {
  readonly sampleRate: number;
  readonly config: CoreConfig;
  private readonly onEvent: (e: ListenEvent) => void;
  private readonly now: () => number;
  private readonly detector: OnsetDetector;
  private readonly ring: Float32Array;
  /** Total samples written since the last re-anchor. */
  private written = 0;
  private anchorTime = 0;
  private anchored = false;
  private current: PendingEvent | null = null;
  private expectation: Voicing | null = null;
  private candidates: Voicing[] | null = null;
  private readonly mutes: Array<[number, number]> = [];
  private mutedFlag = false;
  private wasMuted = false;
  private levelPeak = 0;
  private levelStart: number | null = null;
  private sounding = false;
  private quietSince: number | null = null;
  private readonly tuning = new TuningTracker();
  private lastTuningEmitted: number | null = null;
  private lastFloor = 0;
  private lastNoteAt = -Infinity;
  private readonly tuner = new Tuner();

  constructor(opts: {
    sampleRate: number;
    onEvent: (e: ListenEvent) => void;
    config?: Partial<CoreConfig>;
    /** Monotonic ms clock for computeMs (default performance.now). */
    now?: () => number;
  }) {
    this.sampleRate = opts.sampleRate;
    this.config = { ...DEFAULT_CORE_CONFIG, ...opts.config };
    this.onEvent = opts.onEvent;
    this.now = opts.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    this.detector = new OnsetDetector(this.sampleRate, this.config.onset);
    this.ring = new Float32Array(Math.ceil(this.config.bufferSec * this.sampleRate));
  }

  /** The voicing the learner is meant to play (null = none: identify only). */
  setExpectation(v: Voicing | null): void {
    this.expectation = v;
  }

  /** Candidate voicing ids for identification (null = expectation + its neighbours, or the catalog). */
  setCandidates(ids: readonly string[] | null): void {
    if (!ids) {
      this.candidates = null;
      return;
    }
    const set = new Set(ids);
    this.candidates = VOICINGS.filter((v) => set.has(v.id));
  }

  /** Ignore input between these two times (listener clock), e.g. while the app's synth sounds. */
  muteDuring(fromTime: number, toTime: number): void {
    if (!(toTime > fromTime)) return;
    this.mutes.push([fromTime, toTime]);
    if (this.current && !this.current.done && this.windowEnd(this.current) > fromTime) this.current = null;
  }

  /** Ignore all input while true. */
  setMuted(muted: boolean): void {
    this.mutedFlag = muted;
    if (muted) this.current = null;
  }

  /** Use (or stop using, with null) a personal chord model from the next analysis on (ADR 0019). */
  setPersonalModel(m: PersonalModel | null): void {
    this.config.personal = m;
  }

  /** Session tuning estimate (cents), or null until three confident strums. */
  get tuningCents(): number | null {
    return this.tuning.current();
  }

  /** Drop all streaming state (keeps expectation, candidates and the tuning estimate). */
  reset(): void {
    this.detector.reset();
    this.written = 0;
    this.anchored = false;
    this.current = null;
    this.sounding = false;
    this.quietSince = null;
    this.levelStart = null;
    this.levelPeak = 0;
  }

  /** Time of the next sample to be pushed, or null before the first block. */
  get nextTime(): number | null {
    return this.anchored ? this.anchorTime + this.written / this.sampleRate : null;
  }

  /** Feed a block of samples; `startTime` is the time of block[0]. */
  push(block: ArrayLike<number>, startTime: number): void {
    if (!Number.isFinite(startTime) || block.length === 0) return;
    const expected = this.nextTime;
    if (expected === null || Math.abs(startTime - expected) > 2 / this.sampleRate) {
      // First block or a gap/jump in the stream: re-anchor and restart detection.
      this.detector.reset();
      this.current = null;
      this.anchorTime = startTime;
      this.written = 0;
      this.anchored = true;
    }
    const endTime = startTime + block.length / this.sampleRate;
    this.pruneMutes(startTime);
    const muted = this.mutedFlag || this.mutes.some(([a, b]) => a < endTime && b > startTime);
    // Keep the ring contiguous even while muted (zeros: muted audio is never analysed).
    for (let i = 0; i < block.length; i++) {
      this.ring[(this.written + i) % this.ring.length] = muted ? 0 : block[i]!;
    }
    this.written += block.length;
    if (muted) {
      this.wasMuted = true;
      this.current = null;
      this.sounding = false;
      this.quietSince = null;
      return;
    }
    if (this.wasMuted) {
      this.detector.reset();
      this.wasMuted = false;
    }
    this.detector.push(
      block,
      startTime,
      (o) => this.onSubOnset(o),
      (f) => this.onFrame(f),
    );
    this.advance(endTime);
  }

  private pruneMutes(t: number): void {
    for (let i = this.mutes.length - 1; i >= 0; i--) if (this.mutes[i]![1] < t - 1) this.mutes.splice(i, 1);
  }

  private onFrame(f: OnsetFrame): void {
    this.lastFloor = f.floor;
    // Level indicator (throttled).
    if (this.levelStart === null) this.levelStart = f.time;
    this.levelPeak = Math.max(this.levelPeak, f.rms);
    if (f.time - this.levelStart >= this.config.levelIntervalSec) {
      this.onEvent({ type: 'level', time: f.time, rms: this.levelPeak });
      this.levelStart = f.time;
      this.levelPeak = 0;
    }
    // Decay / silence tracking after a detected onset.
    const loud = f.rms > Math.max(f.floor * Math.pow(10, this.config.silenceRiseDb / 20), this.detector.config.minRms);
    if (loud) this.quietSince = null;
    else if (this.sounding) {
      if (this.quietSince === null) this.quietSince = f.time;
      else if (f.time - this.quietSince >= this.config.silenceHoldSec) {
        this.sounding = false;
        this.onEvent({ type: 'silence', time: this.quietSince });
        this.quietSince = null;
      }
    }
  }

  private onSubOnset(o: SubOnset): void {
    const c = this.current;
    const g = this.detector.config;
    if (o.weak) {
      // A later string of the current strum: wait for it before analysing.
      if (c && !c.done && o.time - c.last <= g.groupGapSec && o.time - c.onset <= g.maxGroupSec) {
        c.last = Math.max(c.last, o.time);
        if (c.kind === null) c.attacks++;
      }
      return;
    }
    if (c && !c.done && c.kind !== 'pluck' && o.time - c.last <= g.groupGapSec && o.time - c.onset <= g.maxGroupSec) {
      // Within a strum, only a rising level marks another string (decay flicker does not rise).
      if (o.riseDb < g.actRiseDb) return;
      c.last = o.time;
      c.attacks++;
      c.peakFlux = Math.max(c.peakFlux, o.flux);
      return;
    }
    if (c && o.time - c.onset < this.config.reattackGuardSec && o.flux < this.config.reattackRatio * c.peakFlux) {
      return; // decay flicker of the current strum, not a new attack
    }
    this.current = { onset: o.time, last: o.time, attacks: 1, peakFlux: o.flux, kind: null, done: false, noteDone: false };
    this.sounding = true;
    this.quietSince = null;
  }

  private windowStart(c: PendingEvent): number {
    const last = Math.min(c.last, c.onset + this.config.maxWaitForAttacksSec);
    return Math.max(c.onset + this.config.settleAfterFirstSec, last + this.config.settleAfterLastSec);
  }

  private windowEnd(c: PendingEvent): number {
    return this.windowStart(c) + this.config.analysisSec;
  }

  /** Samples [from, to) by time, from the ring (null if not available). */
  private slice(from: number, to: number): Float32Array | null {
    const a = Math.round((from - this.anchorTime) * this.sampleRate);
    const b = Math.round((to - this.anchorTime) * this.sampleRate);
    if (a < 0 || b > this.written || b - a > this.ring.length || this.written - a > this.ring.length || b <= a) return null;
    const out = new Float32Array(b - a);
    for (let i = a; i < b; i++) out[i - a] = this.ring[i % this.ring.length]!;
    return out;
  }

  private advance(now: number): void {
    const c = this.current;
    if (this.config.continuousNotes) this.continuousNote(now);
    if (!c || c.done) return;
    if (c.kind === null && now >= c.onset + this.config.kindDecisionSec) {
      c.kind = this.decideKind(c, now);
      this.onEvent({ type: 'onset', time: c.onset, kind: c.kind, attacks: c.attacks });
    }
    if (c.kind === null) return;
    // A pluck also gets its note as soon as a settled pitch frame is available.
    if (c.kind === 'pluck' && !c.noteDone) {
      const len = 2048 * Math.max(1, Math.round(this.sampleRate / 48000));
      const start = c.onset + 0.08;
      const end = start + len / this.sampleRate;
      if (now >= end) {
        c.noteDone = true;
        const frame = this.slice(start, end);
        if (frame) this.emitNote(frame, c.onset);
      }
    }
    // Every onset gets a chord analysis (a strum misread as a pluck must not lose its verdict; the
    // UI can ignore chord events of kind 'pluck').
    const end = this.windowEnd(c);
    if (now >= end) {
      c.done = true;
      this.analyseChord(c, this.windowStart(c), end);
    }
  }

  /**
   * Strum vs pluck: two or more string attacks → strum. A single attack is a pluck only if YIN finds
   * a pitch AND that pitch's harmonics carry most of the spectral energy (a fast strum can arrive
   * as one attack, and a chord is often periodic enough to fool YIN alone).
   */
  private decideKind(c: PendingEvent, now: number): OnsetKind {
    if (c.attacks >= 2) return 'strum';
    const frame = this.slice(now - KIND_FRAME_SEC, now);
    if (!frame) return 'strum';
    const tail = frame.subarray(frame.length - Math.min(frame.length, 2048));
    const est = detectPitch(tail, this.sampleRate);
    if (est.kind !== 'pitched' || est.frequency === null || est.confidence < this.config.pluckConfidence) return 'strum';
    return harmonicity(frame, this.sampleRate, est.frequency) >= this.config.pluckHarmonicity ? 'pluck' : 'strum';
  }

  private emitNote(frame: Float32Array, time: number): boolean {
    const est = detectPitch(frame, this.sampleRate);
    if (est.kind !== 'pitched' || est.frequency === null || est.confidence < this.config.pluckConfidence) {
      return false;
    }
    const exact = 69 + 12 * Math.log2(est.frequency / 440);
    const midi = Math.round(exact);
    this.onEvent({ type: 'note', time, midi, cents: (exact - midi) * 100, frequency: est.frequency, confidence: est.confidence });
    return true;
  }

  /** Tuner mode: a 'note' event with a tuner reading every ~50 ms while a pitch sustains. */
  private continuousNote(now: number): void {
    if (now - this.lastNoteAt < 0.05) return;
    this.lastNoteAt = now;
    const frame = this.slice(now - 2048 / this.sampleRate, now);
    if (!frame) return;
    const r = this.tuner.pushFrame(frame, this.sampleRate, now * 1000);
    if (!r) return;
    this.onEvent({
      type: 'note',
      time: now,
      midi: r.midi,
      cents: r.noteCents,
      frequency: r.frequency,
      confidence: r.confidence,
      tuner: r,
    });
  }

  /** Switch tuner mode (continuous note events with nearest string, cents and a stable flag). */
  setTunerMode(on: boolean): void {
    this.config.continuousNotes = on;
    this.tuner.reset();
  }

  private analyseChord(c: PendingEvent, start: number, end: number): void {
    const frame = this.slice(start, end);
    if (!frame) return;
    const t0 = this.now();
    const spectrum = computeSpectrum(frame, this.sampleRate, this.config.analysis);
    const est = estimateTuning(spectrum);
    const session = this.tuning.current();
    const tuningCents = est.confidence >= 0.5 || session === null ? est.cents : session;
    if (this.tuning.push(est)) this.maybeEmitTuning();
    const expected = this.expectation;
    let verdict = null;
    let perString: StringVerdict[] = [];
    if (expected) {
      const r = decideVerification(
        prepareVerification(spectrum, expected, { tuningCents, neighbors: nearNeighbors(expected) }),
        this.config.thresholds,
      );
      verdict = r.verdict;
      perString = r.perString;
    }
    let identified: Identification | undefined;
    let preparedId: ReturnType<typeof prepareIdentification> | null = null;
    if (this.config.identify === 'auto') {
      const pool = this.candidates ?? (expected ? [expected, ...nearNeighbors(expected)] : VOICINGS);
      preparedId = prepareIdentification(spectrum, { candidates: pool, tuningCents });
      identified = decideIdentification(preparedId, {
        thresholds: this.config.thresholds,
      });
    }
    // Personal model (ADR 0019): features from the same spectrum, then fusion with the DSP results above.
    const model = this.config.personal ?? null;
    const features = model || this.config.emitFeatures ? extractFeatures(spectrum, tuningCents) : null;
    let personal: PersonalOpinion | undefined;
    if (model && features) {
      const pred = predictPersonal(model, features);
      personal = { label: pred.label, confidence: pred.confidence, expectedConfidence: null, dspVerdict: verdict, effect: 'no-opinion' };
      if (expected && verdict) {
        const f = fuseVerdict(verdict, perString, pred, expected.id, model, this.config.fusion);
        verdict = f.verdict;
        personal.effect = f.effect;
        personal.expectedConfidence = f.expectedConfidence;
      }
      if (identified && preparedId) {
        const prep = preparedId;
        personal.dspBest = identified.best;
        const f = fuseIdentification(identified, pred, model, (id) => {
          const i = prep.pool.findIndex((v) => v.id === id);
          return i >= 0 ? decideVerification(prep.prepared[i]!, this.config.thresholds) : null;
        });
        identified = f.identified;
        if (!expected) personal.effect = f.effect;
      }
    }
    const computeMs = this.now() - t0;
    this.onEvent({
      type: 'chord',
      time: c.onset,
      kind: c.kind ?? 'strum',
      verdict,
      perString,
      ...(identified ? { identified } : {}),
      tuningCents,
      analysisEnd: end,
      computeMs,
      expectedId: expected?.id ?? null,
      ...(features && this.config.emitFeatures ? { features: Array.from(features) } : {}),
      ...(personal ? { personal } : {}),
    });
  }

  private maybeEmitTuning(): void {
    const t = this.tuning.current();
    if (t === null) return;
    if (this.lastTuningEmitted === null || Math.abs(t - this.lastTuningEmitted) >= 1) {
      this.lastTuningEmitted = t;
      this.onEvent({ type: 'tuning', offsetCents: t });
    }
  }

  /** Noise floor RMS from the onset detector (for diagnostics). */
  get noiseFloor(): number {
    return this.lastFloor;
  }
}

/** Analysis window length in samples at a sample rate (for capture-buffer sizing). */
export function analysisFrameLength(sampleRate: number, seconds = DEFAULT_CORE_CONFIG.analysisSec): number {
  return frameLengthFor(seconds, sampleRate);
}
