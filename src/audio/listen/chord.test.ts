import { describe, expect, it } from 'vitest';
import { requireVoicing } from '../../catalog';
import { VOICINGS } from '../../catalog/voicings';
import { mulberry32 } from '../synth';
import { computeSpectrum } from './analysis';
import { identifyFrame, mistakeNotes, nearNeighbors, stringMidis, verifyFrame, type ChordVerification } from './chord';
import { makeNoise } from './synthetic';
import { analysisWindow, renderStrum, type StrumFixtureOptions } from './testing';
import { estimateTuning, TuningTracker } from './tuning';

const MODELS = ['ks', 'modal'] as const;

function verifyPlayed(played: readonly (number | null)[], expectedId: string, o: StrumFixtureOptions = {}): ChordVerification {
  const f = renderStrum(played, o);
  return verifyFrame(analysisWindow(f), f.sampleRate, requireVoicing(expectedId));
}

/**
 * Known, documented false rejection on clean synthetic strums (see LISTENING_SYNTHETIC_RESULTS.md):
 * D/F# partial (2x023x) in the Karplus–Strong model hears a neighbouring note on the top strings.
 */
const KNOWN_REJECTED = new Set(['ks:dfs-partial']);

/** Clean strums: never a false rejection; most are confirmed, the rest are honestly 'uncertain'. */
function cleanSweep(o: StrumFixtureOptions = {}): { matched: number; total: number; rejected: string[] } {
  let matched = 0;
  let total = 0;
  const rejected: string[] = [];
  for (const model of MODELS) {
    for (const v of VOICINGS) {
      const r = verifyPlayed(v.frets, v.id, { ...o, model });
      total++;
      if (r.verdict === 'match') matched++;
      else if (r.verdict !== 'uncertain' && !KNOWN_REJECTED.has(`${model}:${v.id}`)) rejected.push(`${model}:${v.id}:${r.verdict}`);
    }
  }
  return { matched, total, rejected };
}

describe('stringMidis / mistakeNotes', () => {
  it('maps frets to sounding MIDI notes', () => {
    expect(stringMidis(requireVoicing('em-open'))).toEqual([40, 47, 52, 55, 59, 64]);
    expect(stringMidis(requireVoicing('c-open'))).toEqual([null, 48, 52, 55, 60, 64]);
  });

  it('lists the neighbour chord note as a likely mistake (Em vs Em7 on the D string)', () => {
    const em = requireVoicing('em-open');
    const m = mistakeNotes(em, nearNeighbors(em));
    expect(m[2]).toEqual(expect.arrayContaining([50, 51, 53])); // D3 (Em7), adjacent frets
    expect(m[0]).toEqual(expect.arrayContaining([41])); // adjacent fret on an open string
  });
});

describe('verify: salience picks the right notes for each voicing', () => {
  for (const model of MODELS) {
    for (const v of VOICINGS) {
      if (KNOWN_REJECTED.has(`${model}:${v.id}`)) continue;
      it(`${model}: ${v.id} clean strum → no string called missing or wrong`, () => {
        const r = verifyPlayed(v.frets, v.id, { model });
        expect(['match', 'uncertain']).toContain(r.verdict);
        for (const s of r.perString) expect(['present', 'muted', 'uncertain']).toContain(s.status);
      });
    }
  }

  it('confirms most clean strums (≥ 34 of 42 fixtures) and rejects none', () => {
    const r = cleanSweep();
    expect(r.rejected).toEqual([]);
    expect(r.matched).toBeGreaterThanOrEqual(34);
  });

  it('a confirmed match has every unmasked string positively heard', () => {
    for (const id of ['em7-open', 'c-open', 'd-open', 'am-open', 'g-open']) {
      const r = verifyPlayed(requireVoicing(id).frets, id, { model: 'modal' });
      expect(r.verdict).toBe('match');
      for (const s of r.perString) if (s.status === 'uncertain') expect(s.reason).toBe('masked');
      expect(r.perString.filter((s) => s.status === 'present').length).toBeGreaterThanOrEqual(2);
    }
  });

  it('Bm7 (x20202) is never falsely confirmed: its F#4 is masked by B2 harmonics → uncertain', () => {
    const r = verifyPlayed(requireVoicing('bm7-open').frets, 'bm7-open');
    expect(r.verdict).toBe('uncertain');
  });
});

describe('verify catches mistakes', () => {
  for (const model of MODELS) {
    it(`${model}: a muted G string in Em → not a match, G string missing`, () => {
      const r = verifyPlayed([0, 2, 2, null, 0, 0], 'em-open', { model });
      expect(r.verdict).not.toBe('match');
      expect(r.perString[3]!.status).toBe('missing');
    });

    it(`${model}: a dead (touched) A string in C → not a match, A string missing`, () => {
      const r = verifyPlayed([null, 3, 2, 0, 1, 0], 'c-open', { model, deadStrings: [1] });
      expect(r.verdict).not.toBe('match');
      expect(r.perString[1]!.status).toBe('missing');
    });

    it(`${model}: wrong fret on the D string in C (fret 3 instead of 2) → wrong-note F3`, () => {
      const r = verifyPlayed([null, 3, 3, 0, 1, 0], 'c-open', { model });
      expect(r.verdict).toBe('close');
      expect(r.perString[2]).toMatchObject({ status: 'wrong-note', heardMidi: 53 });
    });

    it(`${model}: wrong fret on the G string in Am → wrong-note G#3`, () => {
      const r = verifyPlayed([null, 0, 2, 1, 1, 0], 'am-open', { model });
      expect(r.verdict).not.toBe('match');
      expect(r.perString[3]).toMatchObject({ status: 'wrong-note', heardMidi: 56 });
    });

    it(`${model}: an unwanted open low E in C is never a match`, () => {
      const r = verifyPlayed([0, 3, 2, 0, 1, 0], 'c-open', { model });
      expect(r.verdict).not.toBe('match');
    });
  }
});

describe('verify separates the key neighbour pairs', () => {
  // [played, expected, string that differs, what that string should report]
  const pairs: Array<[string, string, number, 'missing' | 'wrong-note']> = [
    ['em-open', 'em7-open', 2, 'missing'], // Em7 asks for D3 on the D string: Em plays E3 → D3 missing
    ['em7-open', 'em-open', 2, 'wrong-note'], // E3 expected, D3 heard
    ['am-open', 'am7-open', 3, 'missing'],
    ['am7-open', 'am-open', 3, 'wrong-note'],
    ['am-open', 'a-open', 4, 'wrong-note'],
    ['a-open', 'am-open', 4, 'wrong-note'],
    ['c-open', 'cmaj7-open', 4, 'missing'],
    ['dsus2-open', 'd-open', 5, 'wrong-note'],
    ['d-open', 'dsus2-open', 5, 'wrong-note'],
    ['d-open', 'dsus4-open', 5, 'wrong-note'],
    ['dsus4-open', 'd-open', 5, 'wrong-note'],
    ['gb-open', 'g-open', 0, 'missing'],
    ['e-open', 'e7-open', 2, 'missing'],
    ['e7-open', 'e-open', 2, 'wrong-note'],
  ];
  for (const model of MODELS) {
    for (const [played, expected, string, status] of pairs) {
      it(`${model}: plays ${played}, expects ${expected} → not a match (string ${string} ${status})`, () => {
        const r = verifyPlayed(requireVoicing(played).frets, expected, { model });
        expect(r.verdict).not.toBe('match');
        expect(r.perString[string]!.status).toBe(status);
      });
    }
  }

  it('plays G, expects G/B → never a match', () => {
    for (const model of MODELS) expect(verifyPlayed(requireVoicing('g-open').frets, 'gb-open', { model }).verdict).not.toBe('match');
  });
});

describe('identify', () => {
  const pairs = [
    ['em-open', 'em7-open'],
    ['am-open', 'am7-open'],
    ['am-open', 'a-open'],
    ['c-open', 'cmaj7-open'],
    ['dsus2-open', 'd-open'],
    ['d-open', 'dsus4-open'],
    ['g-open', 'gb-open'],
    ['e-open', 'e7-open'],
  ];
  it('separates the key pairs: never names the partner, names the played chord in ≥ 14 of 16', () => {
    let named = 0;
    for (const [a, b] of pairs) {
      for (const id of [a!, b!]) {
        const f = renderStrum(requireVoicing(id).frets);
        const r = identifyFrame(analysisWindow(f), f.sampleRate, { candidates: [requireVoicing(a!), requireVoicing(b!)] });
        expect([id, 'unknown']).toContain(r.best);
        if (r.best === id) named++;
      }
    }
    expect(named).toBeGreaterThanOrEqual(14);
  });

  it('ranks the played chord first over the whole catalog, top 3 with unknown', () => {
    for (const id of ['em7-open', 'c-open', 'd-open', 'am-open']) {
      const f = renderStrum(requireVoicing(id).frets, { model: 'modal' });
      const r = identifyFrame(analysisWindow(f), f.sampleRate);
      expect(r.best).toBe(id);
      expect(r.top).toHaveLength(3);
      expect(r.top.map((c) => c.id)).toContain('unknown');
    }
  });

  it('says unknown for a chord outside the candidate set', () => {
    const f = renderStrum(requireVoicing('c-open').frets);
    const r = identifyFrame(analysisWindow(f), f.sampleRate, { candidates: [requireVoicing('em-open'), requireVoicing('em7-open')] });
    expect(r.best).toBe('unknown');
  });
});

describe('global tuning offset', () => {
  for (const cents of [-30, -20, 20, 30]) {
    it(`estimates a guitar uniformly ${cents} c off`, () => {
      for (const model of MODELS) {
        const f = renderStrum(requireVoicing('em7-open').frets, { detuneCents: cents, model });
        const w = analysisWindow(f);
        expect(Math.abs(estimateTuning(computeSpectrum(w, f.sampleRate)).cents - cents)).toBeLessThan(2);
        expect(verifyFrame(w, f.sampleRate, requireVoicing('em7-open')).verdict).toBe('match');
      }
    });
  }

  it('a guitar uniformly 20 c flat still matches as often as an in-tune one, and is never rejected', () => {
    const inTune = cleanSweep();
    const flat = cleanSweep({ detuneCents: -20 });
    expect(flat.rejected).toEqual([]);
    expect(flat.matched).toBeGreaterThanOrEqual(inTune.matched - 2);
  });

  it('a detuned guitar is still not matched to the neighbour chord', () => {
    for (const cents of [-20, 20]) {
      expect(verifyPlayed(requireVoicing('em-open').frets, 'em7-open', { detuneCents: cents }).verdict).not.toBe('match');
      expect(verifyPlayed(requireVoicing('em7-open').frets, 'em-open', { detuneCents: cents }).verdict).not.toBe('match');
    }
  });

  it('TuningTracker reports the median of confident estimates', () => {
    const t = new TuningTracker();
    expect(t.current()).toBeNull();
    for (const c of [-19, -21, -20, 40]) t.push({ cents: c, confidence: 0.9, peaks: 10 });
    t.push({ cents: 0, confidence: 0.1, peaks: 2 }); // ignored
    expect(t.current()).toBe(-19.5);
  });
});

describe('uncertain on noise and silence (never a guess)', () => {
  for (const kind of ['white', 'pink', 'room'] as const) {
    for (const level of [0.01, 0.1]) {
      it(`${kind} noise at ${level} → uncertain, identify unknown`, () => {
        const n = makeNoise(kind, 8160, 48000, mulberry32(5)).map((x) => x * level);
        const r = verifyFrame(n, 48000, requireVoicing('em-open'));
        expect(r.verdict).toBe('uncertain');
        expect(r.perString.every((s) => s.status === 'uncertain')).toBe(true);
        expect(identifyFrame(n, 48000).best).toBe('unknown');
      });
    }
  }

  it('silence → uncertain', () => {
    expect(verifyFrame(new Float32Array(8160), 48000, requireVoicing('c-open')).verdict).toBe('uncertain');
  });
});

describe('sample rates', () => {
  it('works at 44.1 kHz', () => {
    const r = verifyPlayed(requireVoicing('em7-open').frets, 'em7-open', { sampleRate: 44100 });
    expect(r.verdict).toBe('match');
    const wrong = verifyPlayed(requireVoicing('em7-open').frets, 'em-open', { sampleRate: 44100 });
    expect(wrong.verdict).not.toBe('match');
  });
});
