import { mod12, soundingNotes, uniquePitchClasses, bassNote } from './pitch';
import { isNoteName, noteNameToPc, preferredRootName, spellChord, spellInChord } from './notes';
import { CHORD_QUALITIES, CHORD_TEMPLATES, getChordTemplate } from './templates';
import type {
  ChordCandidate,
  ChordIdentification,
  ChordQuality,
  Inversion,
  PitchClass,
  ToneRole,
  Voicing,
} from './types';

export { CHORD_QUALITIES, CHORD_TEMPLATES, getChordTemplate, isChordQuality } from './templates';
export type { ChordTemplate } from './templates';

const INVERSIONS: readonly Inversion[] = ['root', 'first', 'second', 'third'];

/**
 * Chord symbol, e.g. ('E','minor') → 'Em'; ('G','major',{bassName:'B'}) → 'G/B';
 * ('C','major',{omitted:['5']}) → 'C(no5)'.
 */
export function chordSymbol(
  rootName: string,
  quality: ChordQuality,
  opts: { bassName?: string; omitted?: readonly ToneRole[] } = {},
): string {
  const template = getChordTemplate(quality);
  const omitted = (opts.omitted ?? []).map((role) => `(no${role})`).join('');
  const bass = opts.bassName ? `/${opts.bassName}` : '';
  return `${rootName}${template.suffix}${omitted}${bass}`;
}

/** Pitch classes of a chord built on `rootPc`, in template (stacked) order. */
export function chordTonePitchClasses(rootPc: PitchClass, quality: ChordQuality): PitchClass[] {
  return getChordTemplate(quality).intervals.map((i) => mod12(rootPc + i));
}

/** Transposes each pitch class by `semitones` (any integer, including negative), modulo 12. */
export function transposePitchClasses(pcs: readonly PitchClass[], semitones: number): PitchClass[] {
  return pcs.map((pc) => mod12(pc + semitones));
}

const MATCH_RANK = { exact: 0, incomplete: 1 } as const;

/**
 * Root spelling for a candidate: a supplied name is used only when it is a valid note name for
 * that pitch class (a mismatched hint such as { 2: 'C' } must never mislabel a chord); otherwise
 * the default table.
 */
function rootNameFor(rootPc: PitchClass, rootNames: Partial<Record<number, string>> | undefined): string {
  const hint = rootNames?.[rootPc];
  if (hint !== undefined && isNoteName(hint) && noteNameToPc(hint) === rootPc) return spellChord(hint, 'major')[0]!;
  return preferredRootName(rootPc);
}

/** Deterministic candidate order (see ChordIdentification and docs/adr/0002). */
function compareCandidates(a: ChordCandidate, b: ChordCandidate): number {
  return (
    MATCH_RANK[a.match] - MATCH_RANK[b.match] ||
    Number(a.isSlash) - Number(b.isSlash) ||
    CHORD_TEMPLATES[a.quality].intervals.length - CHORD_TEMPLATES[b.quality].intervals.length ||
    a.rootPc - b.rootPc ||
    CHORD_QUALITIES.indexOf(a.quality) - CHORD_QUALITIES.indexOf(b.quality)
  );
}

/**
 * Classifies a pitch-class set against the interval templates.
 *
 * Rules (docs/HARMONY.md, docs/adr/0002-chord-identification.md):
 * - No extra (non-template) tones are ever allowed.
 * - Only the fifth may be omitted, and only from chords that contain a third (so a two-note
 *   "sus" dyad or a power chord is never named); such candidates are `match: 'incomplete'` and
 *   carry a "(no5)" symbol.
 * - A third is never inferred: E + B is 'unknown'.
 * - Fewer than two distinct pitch classes → 'unknown'.
 * - Ranked: exact before incomplete, root in bass, fewer template tones, rootPc ascending,
 *   then quality in declared order.
 *
 * If `bassPc` is not among `pcs` it is added (the bass sounds). A null bass is treated as the
 * root of each candidate. `opts.rootNames` supplies curated root spellings per pitch class.
 */
export function identifyChord(
  pcs: readonly PitchClass[],
  bassPc: PitchClass | null,
  opts: { rootNames?: Partial<Record<number, string>> } = {},
): ChordIdentification {
  const bass = bassPc === null ? null : mod12(bassPc);
  const set = [...new Set([...pcs.map(mod12), ...(bass === null ? [] : [bass])])].sort((a, b) => a - b);
  const result: ChordIdentification = { candidates: [], status: 'unknown', pitchClasses: set, bassPc: bass };
  if (set.length < 2) return result;

  const present = new Set(set);
  const candidates: ChordCandidate[] = [];
  for (const rootPc of set) {
    for (const quality of CHORD_QUALITIES) {
      const template = CHORD_TEMPLATES[quality];
      const tones = template.intervals.map((i) => mod12(rootPc + i));
      if (set.some((pc) => !tones.includes(pc))) continue; // extra tone
      const omitted = template.roles.filter((_, i) => !present.has(tones[i]!));
      let match: ChordCandidate['match'];
      if (omitted.length === 0) match = 'exact';
      else if (omitted.length === 1 && omitted[0] === '5' && template.roles.includes('3')) match = 'incomplete';
      else continue;

      const rootName = rootNameFor(rootPc, opts.rootNames);
      const candidateBass = bass ?? rootPc;
      const isSlash = candidateBass !== rootPc;
      const spelled = spellChord(rootName, quality);
      const bassName = isSlash ? spellInChord(candidateBass, rootName, quality) : undefined;
      candidates.push({
        rootPc,
        rootName,
        quality,
        symbol: chordSymbol(rootName, quality, { bassName, omitted }),
        bassPc: candidateBass,
        isSlash,
        inversion: INVERSIONS[tones.indexOf(candidateBass)] ?? 'root',
        omitted,
        match,
        spelling: spelled.filter((_, i) => present.has(tones[i]!)),
      });
    }
  }
  candidates.sort(compareCandidates);
  result.candidates = candidates;
  const best = candidates[0];
  if (!best) return result;
  const sameLevel = candidates.filter((c) => c.match === best.match).length;
  result.status = sameLevel > 1 ? 'ambiguous' : best.match;
  return result;
}

/**
 * Identifies a voicing from its actual sounding pitches (muted strings never sound; bass is the
 * lowest sounding note). The curated `rootName` is used to spell candidates whose root equals
 * `v.rootPc`.
 */
export function identifyVoicing(v: Voicing): ChordIdentification {
  const notes = soundingNotes(v);
  const bass = bassNote(notes);
  return identifyChord(uniquePitchClasses(notes), bass ? bass.pc : null, {
    rootNames: { [mod12(v.rootPc)]: v.rootName },
  });
}
