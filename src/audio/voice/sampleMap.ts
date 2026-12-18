/**
 * Sample map for the recorded steel-string guitar voice (docs/adr/0018-realistic-guitar-voice.md).
 *
 * Pure maths, no Web Audio: which recorded root plays a MIDI note, and at what playbackRate, so the
 * pitch is exact (equal temperament, A4 = 440 Hz) after correcting each recording's measured tuning.
 */
import { midiToFrequency } from '../../domain/pitch';

/** One recorded root note, as shipped in public/audio/guitar/. */
export interface SampleRoot {
  /** Nominal MIDI pitch of the recording. */
  midi: number;
  /** File name under the sample directory. */
  file: string;
  /**
   * Measured steady-state tuning of the decoded, shipped file relative to `midi`, in cents
   * (positive = sharp). playbackRateFor() divides it out.
   */
  tuneCents: number;
  /** Length of the shipped (baked) sample, seconds. */
  durationSec: number;
  /** Size of the shipped file, bytes. */
  bytes: number;
}

export interface SampleSet {
  id: string;
  /** Directory under the app base URL, with a trailing slash. */
  dir: string;
  /** Lowest and highest MIDI note the set may play (inclusive). */
  range: readonly [number, number];
  /**
   * Linear gain applied to every sampled note so the sampled voice is as loud as the synth
   * (equal RMS over the first 0.4 s; measured by scripts/audio/build-guitar-samples.ts).
   */
  makeupGain: number;
  roots: readonly SampleRoot[];
}

/**
 * The root that plays `midi`: the nearest recorded pitch (ties → the lower root, so the shift is
 * upward by the same amount), or null outside the set's range.
 */
export function pickRoot(set: SampleSet, midi: number): SampleRoot | null {
  if (!Number.isFinite(midi) || set.roots.length === 0) return null;
  if (midi < set.range[0] || midi > set.range[1]) return null;
  let best: SampleRoot | null = null;
  for (const r of set.roots) {
    if (!best) {
      best = r;
      continue;
    }
    const d = Math.abs(midi - r.midi);
    const bd = Math.abs(midi - best.midi);
    if (d < bd || (d === bd && r.midi < best.midi)) best = r;
  }
  return best;
}

/** playbackRate that turns `root` into exactly midiToFrequency(midi). */
export function playbackRateFor(root: Pick<SampleRoot, 'midi' | 'tuneCents'>, midi: number): number {
  return Math.pow(2, (midi - root.midi) / 12 - root.tuneCents / 1200);
}

/** Frequency the root actually sounds at (its measured tuning), Hz. */
export function rootFrequency(root: Pick<SampleRoot, 'midi' | 'tuneCents'>): number {
  return midiToFrequency(root.midi) * Math.pow(2, root.tuneCents / 1200);
}

/** Total shipped size of a set, bytes. */
export function sampleSetBytes(set: SampleSet): number {
  return set.roots.reduce((s, r) => s + r.bytes, 0);
}
