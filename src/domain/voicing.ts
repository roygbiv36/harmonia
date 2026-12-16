import { chordSymbol, identifyVoicing } from './chords';
import { isNoteName, noteNameToPc, spellChord, spellInChord } from './notes';
import { bassNote, getTuning, mod12, soundingNotes, uniquePitchClasses } from './pitch';
import { isChordQuality } from './templates';
import type {
  ChordCandidate,
  Fret,
  FingerAssignment,
  FingerPlacement,
  Finger,
  PitchClass,
  SixTuple,
  SoundingNote,
  ValidationIssue,
  Voicing,
} from './types';

/** Highest fret accepted by validation. */
export const MAX_FRET = 24;
/** Largest fretted span (max − min fret) accepted by validation. */
export const MAX_FRETTED_SPAN = 4;

/**
 * Parses a shape string, low E → high E. Accepts compact 'x32010' (single-digit frets) and
 * separated forms 'x-3-2-0-1-0', 'x 10 12 12 11 10', 'x,3,2,0,1,0'. 'x'/'X' means muted.
 * Throws unless exactly six entries are found.
 */
export function parseShape(s: string): SixTuple<Fret> {
  const text = s.trim();
  // A dash glued to a digit after whitespace or at the start reads as a negative fret: reject it
  // instead of silently treating the dash as a separator ('-1 0 0 0 0 0' must not become fret 1).
  if (/(^|[\s,/])-\d/.test(text)) throw new Error(`Negative fret in shape "${s}"`);
  const tokens = /[\s,\-/]/.test(text) ? text.split(/\s*[,\-/]\s*|\s+/) : [...text];
  if (tokens.some((t) => t === '')) throw new Error(`Empty entry in shape "${s}"`);
  if (tokens.length !== 6) throw new Error(`Shape must have six strings: "${s}"`);
  const frets = tokens.map((t) => {
    if (t === 'x' || t === 'X') return null;
    if (!/^\d+$/.test(t)) throw new Error(`Invalid fret "${t}" in shape "${s}"`);
    const n = Number(t);
    if (n > MAX_FRET) throw new Error(`Fret ${n} out of range in shape "${s}"`);
    return n;
  });
  return frets as unknown as SixTuple<Fret>;
}

/** Formats frets as 'x32010', or dash-separated ('x-10-12-12-11-10') when any fret exceeds 9. */
export function formatShape(frets: readonly Fret[]): string {
  const parts = frets.map((f) => (f === null ? 'x' : String(f)));
  return frets.some((f) => f !== null && f > 9) ? parts.join('-') : parts.join('');
}

/** True when both shapes have identical frets on every string. */
export function sameFrets(a: readonly Fret[], b: readonly Fret[]): boolean {
  return a.length === b.length && a.every((f, i) => f === b[i]);
}

/** Every fretted string with its finger, ordered by string (barre strings listed individually). */
export function fingerPlacements(v: Pick<Voicing, 'frets' | 'fingers'>): FingerPlacement[] {
  const out: FingerPlacement[] = [];
  v.frets.forEach((fret, string) => {
    const finger = v.fingers[string];
    if (fret !== null && fret > 0 && finger !== null && finger !== undefined) out.push({ finger, string, fret });
  });
  return out;
}

/** Number of distinct fingers used. */
export function fingerCount(v: Pick<Voicing, 'fingers'>): number {
  return new Set(v.fingers.filter((f): f is Finger => f !== null)).size;
}

/** max − min over fretted (non-open, non-muted) strings; 0 when fewer than two strings are fretted. */
export function frettedSpan(v: Pick<Voicing, 'frets'>): number {
  const fretted = v.frets.filter((f): f is number => f !== null && f > 0);
  if (fretted.length < 2) return 0;
  return Math.max(...fretted) - Math.min(...fretted);
}

/** True when the shape declares a barre or stops several strings with one finger. */
export function requiresBarre(v: Pick<Voicing, 'barre' | 'fingers'>): boolean {
  if (v.barre) return true;
  const fingers = v.fingers.filter((f): f is Finger => f !== null);
  return new Set(fingers).size !== fingers.length;
}

export interface VoicingSummary {
  notes: SoundingNote[];
  pitchClasses: PitchClass[];
  bass: SoundingNote | null;
  /** Per string low → high; null if muted; spelled relative to the intended chord. */
  noteNames: (string | null)[];
}

/** Sounding notes, unique pitch classes, bass and per-string spelled names of a voicing. */
export function voicingSummary(v: Voicing): VoicingSummary {
  const notes = soundingNotes(v);
  const byString = new Map(notes.map((n) => [n.string, n]));
  return {
    notes,
    pitchClasses: uniquePitchClasses(notes),
    bass: bassNote(notes),
    noteNames: v.frets.map((_, string) => {
      const n = byString.get(string);
      return n ? spellInChord(n.pc, v.rootName, v.quality) : null;
    }),
  };
}

/** Candidate with the voicing's intended root and quality, if identification produced one. */
export function intendedCandidate(v: Voicing): ChordCandidate | undefined {
  return identifyVoicing(v).candidates.find((c) => c.rootPc === mod12(v.rootPc) && c.quality === v.quality);
}

function isFinger(x: unknown): x is Finger {
  return x === 1 || x === 2 || x === 3 || x === 4;
}

function isSixArray(x: unknown): x is readonly unknown[] {
  return Array.isArray(x) && x.length === 6;
}

export interface ValidateVoicingOptions {
  /** Full catalog, used to check easierAlternativeIds. Skipped when omitted. */
  catalog?: readonly Voicing[];
}

/**
 * Validates one curated voicing: fret/finger data, physical plausibility, and that the
 * intended harmony (root, quality, spelling, inversion, display name) matches the pitches the
 * frets actually produce. Returns an empty array when valid.
 */
export function validateVoicing(v: Voicing, options: ValidateVoicingOptions = {}): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const id = typeof v?.id === 'string' && v.id ? v.id : '(unknown)';
  const add = (path: string, message: string): void => {
    issues.push({ path: path ? `${id}.${path}` : id, message });
  };

  if (typeof v?.id !== 'string' || v.id.trim() === '') add('id', 'id must be a non-empty string');
  try {
    getTuning(v.tuningId);
  } catch {
    add('tuningId', `unknown tuning "${String(v.tuningId)}"`);
    return issues;
  }

  // --- Structure ---------------------------------------------------------------------------
  if (!isSixArray(v.frets)) {
    add('frets', 'frets must have exactly six entries (low E → high E)');
    return issues;
  }
  if (!isSixArray(v.fingers)) {
    add('fingers', 'fingers must have exactly six entries (low E → high E)');
    return issues;
  }
  let structural = false;
  v.frets.forEach((fret, s) => {
    if (fret !== null && !(Number.isInteger(fret) && fret >= 0 && fret <= MAX_FRET)) {
      add(`frets[${s}]`, `fret must be null (muted) or an integer 0–${MAX_FRET}`);
      structural = true;
    }
  });
  v.fingers.forEach((finger, s) => {
    if (finger !== null && !isFinger(finger)) {
      add(`fingers[${s}]`, 'finger must be null or 1–4');
      structural = true;
    }
  });
  if (structural) return issues;

  const frets = v.frets as readonly Fret[];
  const fingers = v.fingers as readonly FingerAssignment[];

  // --- Finger / fret consistency -----------------------------------------------------------
  frets.forEach((fret, s) => {
    const finger = fingers[s] ?? null;
    if ((fret === null || fret === 0) && finger !== null) {
      add(`fingers[${s}]`, `finger ${finger} assigned to ${fret === null ? 'a muted' : 'an open'} string`);
    }
    if (fret !== null && fret > 0 && finger === null) {
      add(`fingers[${s}]`, `fretted string (fret ${fret}) has no finger`);
    }
  });

  const placements = fingerPlacements({ frets: v.frets, fingers: v.fingers });
  const stringsByFinger = new Map<Finger, FingerPlacement[]>();
  for (const p of placements) stringsByFinger.set(p.finger, [...(stringsByFinger.get(p.finger) ?? []), p]);

  const barre = v.barre;
  if (barre) {
    const b = barre;
    let barreOk = true;
    if (!isFinger(b.finger)) {
      add('barre.finger', 'barre finger must be 1–4');
      barreOk = false;
    }
    if (!Number.isInteger(b.fret) || b.fret < 1 || b.fret > MAX_FRET) {
      add('barre.fret', `barre fret must be an integer 1–${MAX_FRET}`);
      barreOk = false;
    }
    if (
      !Number.isInteger(b.fromString) ||
      !Number.isInteger(b.toString) ||
      b.fromString < 0 ||
      b.toString > 5 ||
      b.fromString >= b.toString
    ) {
      add('barre', 'barre must span at least two strings with 0 ≤ fromString < toString ≤ 5');
      barreOk = false;
    }
    if (barreOk) {
      for (const end of [b.fromString, b.toString]) {
        if (frets[end] !== b.fret || fingers[end] !== b.finger) {
          add(`barre`, `barre end string ${end} must be fret ${b.fret} with finger ${b.finger}`);
        }
      }
      for (const p of stringsByFinger.get(b.finger) ?? []) {
        if (p.string < b.fromString || p.string > b.toString) {
          add(`fingers[${p.string}]`, `barre finger ${b.finger} used outside the barre (strings ${b.fromString}–${b.toString})`);
        } else if (p.fret !== b.fret) {
          add(`frets[${p.string}]`, `barre finger ${b.finger} must be at the barre fret ${b.fret}`);
        }
      }
      for (let s = b.fromString; s <= b.toString; s += 1) {
        const fret = frets[s] ?? null;
        if (fret !== null && fret < b.fret) {
          add(`frets[${s}]`, `string inside the barre cannot sound below the barre fret ${b.fret}`);
        }
      }
    }
  }

  for (const [finger, ps] of stringsByFinger) {
    if (ps.length < 2) continue;
    if (!barre || barre.finger !== finger) {
      add('fingers', `finger ${finger} used on strings ${ps.map((p) => p.string).join(', ')} without an explicit barre`);
    }
  }

  // Lower-numbered fingers cannot sit on a higher fret than higher-numbered fingers.
  for (const a of placements) {
    for (const b of placements) {
      if (a.finger < b.finger && a.fret > b.fret) {
        add(
          `fingers[${a.string}]`,
          `impossible assignment: finger ${a.finger} at fret ${a.fret} is above finger ${b.finger} at fret ${b.fret}`,
        );
      }
    }
  }

  const span = frettedSpan(v);
  if (span > MAX_FRETTED_SPAN) add('frets', `fretted span of ${span} frets exceeds ${MAX_FRETTED_SPAN}`);

  // --- Intended harmony --------------------------------------------------------------------
  if (!Number.isInteger(v.rootPc) || v.rootPc < 0 || v.rootPc > 11) {
    add('rootPc', 'rootPc must be an integer 0–11');
    return issues;
  }
  if (!isChordQuality(v.quality)) {
    add('quality', `unknown quality "${String(v.quality)}"`);
    return issues;
  }
  if (typeof v.rootName !== 'string' || !isNoteName(v.rootName)) {
    add('rootName', `invalid root name "${String(v.rootName)}"`);
    return issues;
  }
  if (noteNameToPc(v.rootName) !== v.rootPc) {
    add('rootName', `rootName ${v.rootName} does not match rootPc ${v.rootPc}`);
  }

  const expectedSpelling = spellChord(v.rootName, v.quality);
  // Symbols are built from rootName verbatim, so it must already be in canonical form
  // (upper-case letter, ASCII accidentals, no whitespace): 'F#', not 'f#', ' F#' or 'F♯'.
  if (v.rootName !== expectedSpelling[0]) {
    add('rootName', `rootName must be written "${expectedSpelling[0]!}"`);
  }
  const spellingOk =
    Array.isArray(v.spelling) &&
    v.spelling.length === expectedSpelling.length &&
    expectedSpelling.every((name, i) => v.spelling[i] === name);
  if (!spellingOk) {
    add('spelling', `spelling must be ${expectedSpelling.join(' ')}`);
  }

  const summary = voicingSummary(v);
  if (!summary.bass) {
    add('frets', 'every string is muted; nothing sounds');
    return issues;
  }

  const candidate = intendedCandidate(v);
  if (!candidate) {
    const found = identifyVoicing(v).candidates.map((c) => c.symbol);
    add(
      'frets',
      `sounding pitches do not form ${v.rootName} ${v.quality}` + (found.length ? ` (found: ${found.join(', ')})` : ''),
    );
    return issues;
  }
  if (v.tags?.includes('partial') && candidate.match !== 'exact') {
    add('tags', "'partial' shapes must still contain every chord tone");
  }

  const bassIsRoot = summary.bass.pc === v.rootPc;
  const bassName = bassIsRoot ? undefined : spellInChord(summary.bass.pc, v.rootName, v.quality);
  if (bassIsRoot && v.inversion !== undefined) {
    add('inversion', 'omit inversion when the bass is the root');
  } else if (!bassIsRoot && v.inversion !== candidate.inversion) {
    add('inversion', `bass ${bassName ?? ''} implies inversion '${candidate.inversion}'`);
  }

  const expectedName = chordSymbol(v.rootName, v.quality, { bassName, omitted: candidate.omitted });
  if (v.displayName !== expectedName) add('displayName', `displayName must be "${expectedName}"`);

  if (![1, 2, 3].includes(v.difficulty)) add('difficulty', 'difficulty must be 1, 2 or 3');
  if (!Array.isArray(v.tags)) add('tags', 'tags must be an array');

  if (options.catalog && v.easierAlternativeIds) {
    v.easierAlternativeIds.forEach((altId, i) => {
      const alt = options.catalog!.find((c) => c.id === altId);
      if (altId === v.id) add(`easierAlternativeIds[${i}]`, 'a voicing cannot be its own easier alternative');
      else if (!alt) add(`easierAlternativeIds[${i}]`, `unknown voicing "${altId}"`);
      else if (alt.rootPc !== v.rootPc || alt.quality !== v.quality) {
        add(`easierAlternativeIds[${i}]`, `"${altId}" is not the same chord (root and quality must match)`);
      }
    });
  }

  return issues;
}
