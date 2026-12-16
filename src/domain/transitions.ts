import { fingerCount, fingerPlacements, frettedSpan, requiresBarre } from './voicing';
import type { Finger, FingerMove, FingerPlacement, TransitionAnalysis, Voicing } from './types';

/**
 * Initial transition cost weights (docs/HARMONY.md "Reachability"). Provisional: tune with real
 * players; this is not a biomechanical truth.
 */
export const COST_WEIGHTS = {
  /** Per moved, lifted or added finger. */
  fingerChange: 2,
  /** Per fret travelled by a finger present in both shapes. */
  fretTravel: 0.5,
  /** Per string whose muted/sounding state changes. */
  muteChange: 0.25,
  /** Per fret of fretted span beyond two in the target shape. */
  spanBeyondTwo: 2,
} as const;

/**
 * One placement per finger, used for finger identity in transitions. A barre counts as a single
 * placement of the barre finger at the barre fret on the barre's lowest string (fromString), so
 * a held barre is "retained" and a barre that slides counts as one moved finger.
 * If a finger appears on several strings without a barre (invalid data), its lowest string wins.
 */
export function fingerIdentityPlacements(v: Pick<Voicing, 'frets' | 'fingers' | 'barre'>): Map<Finger, FingerPlacement> {
  const out = new Map<Finger, FingerPlacement>();
  if (v.barre) out.set(v.barre.finger, { finger: v.barre.finger, string: v.barre.fromString, fret: v.barre.fret });
  for (const p of fingerPlacements(v)) if (!out.has(p.finger)) out.set(p.finger, p);
  return out;
}

const FINGERS: readonly Finger[] = [1, 2, 3, 4];

/**
 * Physical reachability between two voicings, computed from curated finger assignments.
 * retained = same finger, string and fret; moved = finger in both shapes at a different place;
 * lifted/added = finger only in `from`/`to`. Travel sums |fret difference| over moved fingers.
 * total = 2·(moved+lifted+added) + 0.5·travel + 0.25·muteChanges + 2·max(0, span(to) − 2).
 */
export function analyzeTransition(from: Voicing, to: Voicing): TransitionAnalysis {
  const a = fingerIdentityPlacements(from);
  const b = fingerIdentityPlacements(to);
  const retained: FingerPlacement[] = [];
  const moved: FingerMove[] = [];
  const lifted: FingerPlacement[] = [];
  const added: FingerPlacement[] = [];
  for (const finger of FINGERS) {
    const pa = a.get(finger);
    const pb = b.get(finger);
    if (pa && pb) {
      if (pa.string === pb.string && pa.fret === pb.fret) retained.push(pb);
      else moved.push({ finger, from: pa, to: pb });
    } else if (pa) lifted.push(pa);
    else if (pb) added.push(pb);
  }

  const changedStrings: number[] = [];
  let muteChanges = 0;
  for (let s = 0; s < 6; s += 1) {
    const fa = from.frets[s] ?? null;
    const fb = to.frets[s] ?? null;
    if (fa !== fb) changedStrings.push(s);
    if ((fa === null) !== (fb === null)) muteChanges += 1;
  }

  const fingerChanges = moved.length + lifted.length + added.length;
  const fretTravel = moved.reduce((sum, m) => sum + Math.abs(m.to.fret - m.from.fret), 0);
  const spanExcess = Math.max(0, frettedSpan(to) - 2);
  const total =
    COST_WEIGHTS.fingerChange * fingerChanges +
    COST_WEIGHTS.fretTravel * fretTravel +
    COST_WEIGHTS.muteChange * muteChanges +
    COST_WEIGHTS.spanBeyondTwo * spanExcess;

  return {
    fromId: from.id,
    toId: to.id,
    retained,
    moved,
    lifted,
    added,
    changedStrings,
    movementCount: fingerChanges,
    cost: { fingerChanges, fretTravel, muteChanges, spanExcess, total },
    targetRequiresBarre: requiresBarre(to),
    targetFingerCount: fingerCount(to),
  };
}
