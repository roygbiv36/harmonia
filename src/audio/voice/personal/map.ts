/**
 * Personal sample map: which recorded personal root plays a MIDI note, with the fallback rule of ADR 0019 — the
 * nearest personal root within ±PERSONAL_MAX_SHIFT semitones (ties: the lower root), otherwise none, and the engine
 * plays the Martin sample (or the synth while that loads). Pure.
 */
import { PERSONAL_MAX_SHIFT, PERSONAL_RANGE } from './plan';

export interface PersonalRootRef {
  midi: number;
  tuneCents: number;
}

export function pickPersonalRoot<R extends PersonalRootRef>(roots: readonly R[], midi: number, maxShift = PERSONAL_MAX_SHIFT): R | null {
  if (!Number.isFinite(midi) || midi < PERSONAL_RANGE[0] || midi > PERSONAL_RANGE[1]) return null;
  let best: R | null = null;
  for (const r of roots) {
    const d = Math.abs(midi - r.midi);
    if (d > maxShift) continue;
    if (!best) {
      best = r;
      continue;
    }
    const bd = Math.abs(midi - best.midi);
    if (d < bd || (d === bd && r.midi < best.midi)) best = r;
  }
  return best;
}

/** Which source plays each MIDI note in range: a personal root's MIDI, or 'martin'. */
export function coverage(roots: readonly PersonalRootRef[]): { midi: number; source: number | 'martin' }[] {
  const out: { midi: number; source: number | 'martin' }[] = [];
  for (let m = PERSONAL_RANGE[0]; m <= PERSONAL_RANGE[1]; m++) out.push({ midi: m, source: pickPersonalRoot(roots, m)?.midi ?? 'martin' });
  return out;
}
