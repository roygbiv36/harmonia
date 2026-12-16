import { identifyVoicing } from '../domain/chords';
import type { Voicing } from '../domain/types';
import { validateVoicing } from '../domain/voicing';
import {
  CATALOG_VERSION,
  getVoicing,
  requireVoicing,
  START_VOICING_ID,
  STANDARD_TUNING_ID,
  VOICING_IDS,
  VOICINGS,
} from './index';
import { validateVoicings } from './validateVoicings';

const byId = (id: string): Voicing => requireVoicing(id);
const issuesFor = (v: Voicing) => validateVoicings([...VOICINGS.filter((x) => x.id !== v.id), v]).map((i) => `${i.path}: ${i.message}`);

describe('catalog lookup', () => {
  it('exposes ids, version and start voicing', () => {
    expect(CATALOG_VERSION).toBeGreaterThanOrEqual(1);
    expect(STANDARD_TUNING_ID).toBe('standard');
    expect(VOICING_IDS.size).toBe(VOICINGS.length);
    expect(VOICING_IDS.has(START_VOICING_ID)).toBe(true);
    expect(getVoicing('em-open')!.displayName).toBe('Em');
    expect(getVoicing('nope')).toBeUndefined();
    expect(() => requireVoicing('nope')).toThrow(/Unknown voicing/);
  });
});

describe('validateVoicings on the real catalog', () => {
  it('has zero issues', () => {
    expect(validateVoicings(VOICINGS)).toEqual([]);
  });

  it('every voicing classifies exact or ambiguous with the intended chord among candidates', () => {
    for (const v of VOICINGS) {
      const id = identifyVoicing(v);
      expect(['exact', 'ambiguous'], v.id).toContain(id.status);
      expect(id.candidates.some((c) => c.rootPc === v.rootPc && c.quality === v.quality && c.match === 'exact'), v.id).toBe(true);
    }
  });

  it('documents the ambiguous fixtures explicitly', () => {
    const ambiguous = VOICINGS.filter((v) => identifyVoicing(v).status === 'ambiguous').map((v) => v.id).sort();
    expect(ambiguous).toEqual(['asus2-open', 'dsus2-open', 'dsus4-open']);
  });

  it('has no impossible finger assignments', () => {
    for (const v of VOICINGS) {
      const placed = v.frets
        .map((fret, string) => ({ fret, string, finger: v.fingers[string] }))
        .filter((p): p is { fret: number; string: number; finger: 1 | 2 | 3 | 4 } => p.fret !== null && p.fret > 0 && p.finger != null);
      for (const a of placed) for (const b of placed) if (a.finger < b.finger) expect(a.fret, v.id).toBeLessThanOrEqual(b.fret);
      expect(new Set(placed.map((p) => p.finger)).size, v.id).toBe(placed.length); // no barres in starter catalog
    }
  });
});

describe('validateVoicings rejects broken fixtures', () => {
  it('wrong finger on an open string', () => {
    const em = byId('em-open');
    expect(issuesFor({ ...em, fingers: [null, 2, 3, 1, null, null] })).toContain('em-open.fingers[3]: finger 1 assigned to an open string');
  });
  it('missing finger', () => {
    const c = byId('c-open');
    expect(issuesFor({ ...c, fingers: [null, 3, 2, null, null, null] })).toContain('c-open.fingers[4]: fretted string (fret 1) has no finger');
  });
  it('duplicate finger without barre', () => {
    const a = byId('a-open');
    expect(issuesFor({ ...a, fingers: [null, null, 1, 1, 1, null] }).join('\n')).toMatch(/finger 1 used on strings 2, 3, 4 without an explicit barre/);
  });
  it('lower finger on a higher fret', () => {
    const d = byId('d-open');
    // xx0232 with fingers 3 and 1 swapped: finger 1 on fret 3, finger 3 on fret 2.
    expect(issuesFor({ ...d, fingers: [null, null, null, 3, 1, 2] }).join('\n')).toMatch(/impossible assignment: finger 1 at fret 3/);
  });
  it('wrong spelling', () => {
    const e = byId('e-open');
    expect(issuesFor({ ...e, spelling: ['E', 'Ab', 'B'] })).toEqual(['e-open.spelling: spelling must be E G# B']);
  });
  it('wrong displayName', () => {
    const gb = byId('gb-open');
    expect(issuesFor({ ...gb, displayName: 'G' })).toEqual(['gb-open.displayName: displayName must be "G/B"']);
  });
  it('inversion mismatch', () => {
    const gb = byId('gb-open');
    expect(issuesFor({ ...gb, inversion: 'second' })).toEqual(["gb-open.inversion: bass B implies inversion 'first'"]);
    const g = byId('g-open');
    expect(issuesFor({ ...g, inversion: 'first' })).toEqual(['g-open.inversion: omit inversion when the bass is the root']);
  });
  it('wrong harmony (frets do not produce the intended chord)', () => {
    const d = byId('dsus2-open');
    expect(issuesFor({ ...d, quality: 'major', spelling: ['D', 'F#', 'A'], displayName: 'D' }).join('\n')).toMatch(/do not form D major/);
  });
  it('002200 cannot be curated as Dsus2', () => {
    const fake: Voicing = { ...byId('dsus2-open'), id: 'fake-dsus2', frets: [0, 0, 2, 2, 0, 0], fingers: [null, null, 1, 2, null, null] };
    expect(validateVoicing(fake).map((i) => i.message).join('\n')).toMatch(/found: Esus4, Asus2\/E/);
  });
  it('duplicate ids and duplicate shapes', () => {
    const em = byId('em-open');
    const issues = validateVoicings([...VOICINGS, em]).map((i) => i.message);
    expect(issues.some((m) => /duplicate id/.test(m))).toBe(true);
    const copy = validateVoicings([...VOICINGS, { ...em, id: 'em-copy' }]).map((i) => `${i.path}: ${i.message}`);
    expect(copy).toEqual(['em-copy.frets: same frets and fingers as "em-open"']);
  });
  it('unknown easier alternative and unknown tuning', () => {
    const g = byId('g-open');
    expect(issuesFor({ ...g, easierAlternativeIds: ['ghost'] })).toEqual(['g-open.easierAlternativeIds[0]: unknown voicing "ghost"']);
    expect(issuesFor({ ...g, tuningId: 'open-g' })).toEqual(['g-open.tuningId: unknown tuning "open-g"']);
  });
});
