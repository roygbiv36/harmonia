import { mod12, soundingNotes, uniquePitchClasses } from './pitch';
import { analyzeTransition } from './transitions';
import { voiceLeading } from './voiceLeading';
import { fingerCount, requiresBarre, sameFrets } from './voicing';
import type {
  ChordQuality,
  NeighborCategory,
  NeighborFilters,
  NeighborOptions,
  NeighborSuggestion,
  PitchClass,
  TransitionAnalysis,
  VoiceLeading,
  Voicing,
} from './types';

/** Default neighbor filters: no barre, max three fingers, frets 0–4, no stretch shapes. */
export const DEFAULT_FILTERS: Readonly<NeighborFilters> = {
  allowBarre: false,
  maxFingers: 3,
  minFret: 0,
  maxFret: 4,
  allowStretch: false,
};

/** Category order used for output and for diversity selection. */
export const NEIGHBOR_CATEGORIES: readonly NeighborCategory[] = [
  'one-finger',
  'common-tone',
  'tension-release',
  'contrasting',
];

export const DEFAULT_NEIGHBOR_LIMIT = 5;
export const MIN_NEIGHBOR_LIMIT = 3;
export const MAX_NEIGHBOR_LIMIT = 5;
/** Max voice-leading distance for a tension ↔ triad pair to count as tension-release. */
export const TENSION_RELEASE_MAX_DISTANCE = 2;

const TENSION_QUALITIES: ReadonlySet<ChordQuality> = new Set(['sus2', 'sus4', 'dominant7', 'maj7']);
const TRIAD_QUALITIES: ReadonlySet<ChordQuality> = new Set(['major', 'minor']);

function resolveFilters(filters?: Partial<NeighborFilters>): NeighborFilters {
  return { ...DEFAULT_FILTERS, ...(filters ?? {}) };
}

/**
 * Checks a voicing against neighbor filters. Reasons are short human-readable strings suitable
 * for a "broaden filters" message. Fretted strings must lie within minFret..maxFret; open
 * strings (fret 0) are always allowed. Shapes tagged 'four-finger' count as four fingers.
 */
export function passesFilters(v: Voicing, filters: Partial<NeighborFilters> = {}): { ok: boolean; reasons: string[] } {
  const f = resolveFilters(filters);
  const reasons: string[] = [];
  const fingers = Math.max(fingerCount(v), v.tags.includes('four-finger') ? 4 : 0);
  if (fingers > f.maxFingers) reasons.push(`uses ${fingers} fingers (limit ${f.maxFingers})`);
  if (!f.allowStretch && v.tags.includes('stretch')) reasons.push('wide stretch');
  if (!f.allowBarre && requiresBarre(v)) reasons.push('needs a barre');
  const outside = v.frets.filter((fret): fret is number => fret !== null && fret > 0 && (fret < f.minFret || fret > f.maxFret));
  if (outside.length > 0) {
    reasons.push(`uses fret ${Math.max(...outside)} (range ${f.minFret}–${f.maxFret})`);
  }
  return { ok: reasons.length === 0, reasons };
}

function pitchClassesOf(v: Voicing): PitchClass[] {
  return uniquePitchClasses(soundingNotes(v));
}

function isMajorMinorFlip(from: Voicing, to: Voicing): boolean {
  return (
    from.rootPc === to.rootPc &&
    ((from.quality === 'major' && to.quality === 'minor') || (from.quality === 'minor' && to.quality === 'major'))
  );
}

function isDominantToFifthBelow(from: Voicing, to: Voicing): boolean {
  return from.quality === 'dominant7' && mod12(to.rootPc) === mod12(from.rootPc + 5);
}

function isTensionTriadPair(from: Voicing, to: Voicing): boolean {
  return (
    (TENSION_QUALITIES.has(from.quality) && TRIAD_QUALITIES.has(to.quality)) ||
    (TRIAD_QUALITIES.has(from.quality) && TENSION_QUALITIES.has(to.quality))
  );
}

/**
 * Neighbor categories (docs/adr/0003):
 * - 'one-finger': exactly one finger moves, lifts or is added (movementCount === 1).
 * - 'common-tone': ≥ 2 shared pitch classes AND the hand keeps an anchor (≥ 1 retained finger)
 *   or the change is at most one finger.
 * - 'tension-release': one side sus2/sus4/dominant7/maj7 and the other a major/minor triad with
 *   voice-leading distance ≤ 2; or dominant7 → any chord whose root is a fifth below.
 * - 'contrasting': ≤ 1 shared pitch class, or a major ↔ minor flip on the same root.
 */
export function categorize(
  from: Voicing,
  to: Voicing,
  transition: TransitionAnalysis,
  vl: VoiceLeading,
): NeighborCategory[] {
  const shared = vl.commonTones.length;
  const out = new Set<NeighborCategory>();
  if (transition.movementCount === 1) out.add('one-finger');
  if (shared >= 2 && (transition.retained.length >= 1 || transition.movementCount <= 1)) out.add('common-tone');
  if (
    (isTensionTriadPair(from, to) && vl.distance <= TENSION_RELEASE_MAX_DISTANCE) ||
    isDominantToFifthBelow(from, to)
  ) {
    out.add('tension-release');
  }
  if (shared <= 1 || isMajorMinorFlip(from, to)) out.add('contrasting');
  return NEIGHBOR_CATEGORIES.filter((c) => out.has(c));
}

/**
 * Optional hedged descriptor for a transition, phrased as a suggestion (never as fact).
 * Returns undefined when no gentle description applies.
 */
export function describeTransition(from: Voicing, to: Voicing): string | undefined {
  if (from.rootPc === to.rootPc && from.quality === 'minor' && to.quality === 'major') return 'may sound brighter';
  if (from.rootPc === to.rootPc && from.quality === 'major' && to.quality === 'minor') return 'may sound darker';
  if (to.quality === 'sus2' || to.quality === 'sus4') return 'may feel suspended, open';
  if (TENSION_QUALITIES.has(from.quality) && TRIAD_QUALITIES.has(to.quality)) {
    const close =
      from.rootPc === to.rootPc ||
      isDominantToFifthBelow(from, to) ||
      voiceLeading(pitchClassesOf(from), pitchClassesOf(to)).distance <= TENSION_RELEASE_MAX_DISTANCE;
    if (close) return 'may feel like it settles';
  }
  if (to.quality === 'maj7') return 'may add a soft edge';
  if (to.quality === 'dominant7') return 'may lean forward';
  return undefined;
}

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];

/**
 * True when every pitch class fits the major scale on `centerPc` or the natural minor scale on
 * `centerPc` (i.e. the tonal centre heard as a major or as a minor home).
 */
export function isDiatonicToCenter(pcs: readonly PitchClass[], centerPc: PitchClass): boolean {
  const major = new Set(MAJOR_SCALE.map((i) => mod12(centerPc + i)));
  const minor = new Set(MAJOR_SCALE.map((i) => mod12(centerPc + 3 + i)));
  return pcs.every((pc) => major.has(mod12(pc))) || pcs.every((pc) => minor.has(mod12(pc)));
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

interface Ranked {
  suggestion: NeighborSuggestion;
  tonalPenalty: number;
}

function compareRanked(x: Ranked, y: Ranked): number {
  const a = x.suggestion;
  const b = y.suggestion;
  return (
    a.transition.cost.total - b.transition.cost.total ||
    b.sharedPitchClasses.length - a.sharedPitchClasses.length ||
    a.voiceLeading.distance - b.voiceLeading.distance ||
    x.tonalPenalty - y.tonalPenalty ||
    compareIds(a.voicing.id, b.voicing.id)
  );
}

function buildSuggestion(current: Voicing, currentPcs: PitchClass[], v: Voicing): NeighborSuggestion {
  const transition = analyzeTransition(current, v);
  const vl = voiceLeading(currentPcs, pitchClassesOf(v));
  const descriptor = describeTransition(current, v);
  const suggestion: NeighborSuggestion = {
    voicing: v,
    transition,
    sharedPitchClasses: vl.commonTones,
    voiceLeading: vl,
    categories: categorize(current, v, transition, vl),
  };
  if (descriptor !== undefined) suggestion.descriptor = descriptor;
  return suggestion;
}

/** Every candidate (not current, not identical frets) that passes filters, fully ranked. */
export function rankAllNeighbors(
  current: Voicing,
  catalog: readonly Voicing[],
  options: NeighborOptions = {},
): NeighborSuggestion[] {
  const filters = resolveFilters(options.filters);
  const center = options.tonalCenterPc ?? null;
  const currentPcs = pitchClassesOf(current);
  const seen = new Set<string>();
  const ranked: Ranked[] = [];
  for (const v of catalog) {
    if (v.id === current.id || seen.has(v.id) || sameFrets(v.frets, current.frets)) continue;
    seen.add(v.id);
    if (!passesFilters(v, filters).ok) continue;
    const suggestion = buildSuggestion(current, currentPcs, v);
    const tonalPenalty = center === null ? 0 : isDiatonicToCenter(pitchClassesOf(v), center) ? 0 : 1;
    ranked.push({ suggestion, tonalPenalty });
  }
  return ranked.sort(compareRanked).map((r) => r.suggestion);
}

/** Clamps a requested tile count to the UX range 3–5 (default 5). */
export function clampNeighborLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_NEIGHBOR_LIMIT;
  return Math.min(MAX_NEIGHBOR_LIMIT, Math.max(MIN_NEIGHBOR_LIMIT, Math.round(limit)));
}

/**
 * Ranked reachable neighbors of `current` (docs/HARMONY.md "Harmonic neighborhood").
 *
 * Sort: transition cost ↑, shared pitch classes ↓, voice-leading distance ↑, optional tonal
 * centre (diatonic first), id ↑. Then up to `limit` (clamped 3–5) are selected: first the
 * best-ranked candidate of each category present (in NEIGHBOR_CATEGORIES order), then the rest
 * by rank. Output keeps overall rank order. Deterministic for identical inputs regardless of
 * catalog order.
 */
export function rankNeighbors(
  current: Voicing,
  catalog: readonly Voicing[],
  options: NeighborOptions = {},
): NeighborSuggestion[] {
  const all = rankAllNeighbors(current, catalog, options);
  const limit = clampNeighborLimit(options.limit);
  if (all.length <= limit) return all;
  const chosen = new Set<number>();
  for (const category of NEIGHBOR_CATEGORIES) {
    if (chosen.size >= limit) break;
    const index = all.findIndex((s) => s.categories.includes(category));
    if (index >= 0) chosen.add(index);
  }
  for (let i = 0; i < all.length && chosen.size < limit; i += 1) chosen.add(i);
  return [...chosen].sort((a, b) => a - b).map((i) => all[i]!);
}

/**
 * Voicings hidden only by filters (for the "broaden filters" empty state), cheapest transition
 * first, then id.
 */
export function excludedByFilters(
  current: Voicing,
  catalog: readonly Voicing[],
  filters: Partial<NeighborFilters> = {},
): { voicing: Voicing; reasons: string[] }[] {
  const out: { voicing: Voicing; reasons: string[]; cost: number }[] = [];
  const seen = new Set<string>();
  for (const v of catalog) {
    if (v.id === current.id || seen.has(v.id) || sameFrets(v.frets, current.frets)) continue;
    seen.add(v.id);
    const result = passesFilters(v, filters);
    if (!result.ok) out.push({ voicing: v, reasons: result.reasons, cost: analyzeTransition(current, v).cost.total });
  }
  return out
    .sort((a, b) => a.cost - b.cost || compareIds(a.voicing.id, b.voicing.id))
    .map(({ voicing, reasons }) => ({ voicing, reasons }));
}

/**
 * Easier shapes for the same harmony: curated easierAlternativeIds first (in curated order),
 * then other catalog voicings with the same root, quality and inversion (so the bass line is
 * preserved, e.g. D/F# never silently becomes D) and a strictly lower difficulty
 * (difficulty ↑, id ↑).
 */
export function easierAlternatives(v: Voicing, catalog: readonly Voicing[]): Voicing[] {
  const out: Voicing[] = [];
  const ids = new Set<string>([v.id]);
  for (const altId of v.easierAlternativeIds ?? []) {
    const alt = catalog.find((c) => c.id === altId);
    if (alt && !ids.has(alt.id)) {
      out.push(alt);
      ids.add(alt.id);
    }
  }
  const others = catalog
    .filter(
      (c) =>
        !ids.has(c.id) &&
        c.rootPc === v.rootPc &&
        c.quality === v.quality &&
        (c.inversion ?? 'root') === (v.inversion ?? 'root') &&
        c.difficulty < v.difficulty,
    )
    .sort((a, b) => a.difficulty - b.difficulty || compareIds(a.id, b.id));
  for (const c of others) {
    if (!ids.has(c.id)) {
      out.push(c);
      ids.add(c.id);
    }
  }
  return out;
}
