import { describe, expect, it } from 'vitest';
import { EXERCISES, JOURNEY_VERSION, getExercise } from './lessons';
import { VOICINGS } from './voicings';
import { bassNote, soundingNotes, uniquePitchClasses } from '../domain/pitch';
import type { Voicing } from '../domain/types';
import type { Exercise } from './lessonTypes';

function v(id: string): Voicing {
  const found = VOICINGS.find((x) => x.id === id);
  if (!found) throw new Error(`missing voicing ${id}`);
  return found;
}

function ex(order: number): Exercise {
  const found = EXERCISES.find((e) => e.order === order);
  if (!found) throw new Error(`missing exercise ${order}`);
  return found;
}

function allText(e: Exercise): string[] {
  return [e.title, e.objective, e.completionEvidence, ...e.hints, ...e.steps.map((s) => s.prompt)];
}

function fingerCount(voicing: Voicing): number {
  return voicing.fingers.filter((f) => f !== null).length;
}

/** Placements as 'finger@string:fret'. */
function placements(voicing: Voicing): Set<string> {
  const out = new Set<string>();
  voicing.fingers.forEach((f, s) => {
    if (f !== null) out.add(`${f}@${s}:${voicing.frets[s]}`);
  });
  return out;
}

function fingerChanges(a: Voicing, b: Voicing): number {
  const pa = placements(a);
  const pb = placements(b);
  const fingersA = new Map([...pa].map((p) => [p.split('@')[0], p]));
  const fingersB = new Map([...pb].map((p) => [p.split('@')[0], p]));
  const all = new Set([...fingersA.keys(), ...fingersB.keys()]);
  let n = 0;
  for (const f of all) if (fingersA.get(f) !== fingersB.get(f)) n++;
  return n;
}

function sharedPcs(a: Voicing, b: Voicing): number[] {
  const pb = new Set(uniquePitchClasses(soundingNotes(b)));
  return uniquePitchClasses(soundingNotes(a)).filter((pc) => pb.has(pc));
}

describe('journey exercises', () => {
  it('has exactly seven exercises ordered 1..7 with stable ids and version 1', () => {
    expect(EXERCISES).toHaveLength(7);
    expect(EXERCISES.map((e) => e.order)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(EXERCISES.map((e) => e.id)).toEqual([
      'd1-first-sound',
      'd2-one-finger',
      'd3-new-color',
      'd4-home-departure',
      'd5-open-question',
      'd6-bass-motion',
      'd7-make-a-phrase',
    ]);
    for (const e of EXERCISES) expect(e.version).toBe(1);
    expect(JOURNEY_VERSION).toBe(1);
  });

  it('getExercise finds by id and returns undefined for unknown ids', () => {
    expect(getExercise('d4-home-departure')?.order).toBe(4);
    expect(getExercise('nope')).toBeUndefined();
  });

  it('keeps every duration band within 30–120 seconds', () => {
    for (const e of EXERCISES) {
      const [min, max] = e.durationSeconds;
      expect(min).toBeGreaterThanOrEqual(30);
      expect(max).toBeLessThanOrEqual(120);
      expect(min).toBeLessThanOrEqual(max);
    }
  });

  it('awards the expected markers and none twice', () => {
    expect(EXERCISES.map((e) => e.awardsMarker)).toEqual([
      'first-sound',
      'first-contrast',
      undefined,
      'first-common-tone-transition',
      undefined,
      undefined,
      'first-phrase',
    ]);
  });

  it('uses the success modes the curriculum asks for', () => {
    expect(ex(4).successMode).toBe('choice');
    expect(ex(7).successMode).toBe('phrase-saved');
    expect(ex(4).steps.some((s) => s.kind === 'choose')).toBe(true);
  });

  it('prerequisites are suggestions to earlier exercises only (never forward references)', () => {
    for (const e of EXERCISES) {
      for (const id of e.prerequisiteSuggestions) {
        const pre = getExercise(id);
        expect(pre, id).toBeDefined();
        expect(pre!.order).toBeLessThan(e.order);
      }
    }
  });

  it('every compare step with a focus string really differs on that string', () => {
    for (const e of EXERCISES) {
      for (const step of e.steps) {
        if (step.kind !== 'compare' || step.focusString === undefined) continue;
        const frets = step.voicingIds.map((id) => v(id).frets[step.focusString!]);
        expect(new Set(frets).size, `${e.id}: ${step.prompt}`).toBeGreaterThan(1);
      }
    }
  });
});

describe('musical facts behind each discovery', () => {
  it('1: Em is a two-finger shape with all six strings sounding', () => {
    const em = v('em-open');
    expect(ex(1).referenceVoicingIds).toEqual(['em-open']);
    expect(fingerCount(em)).toBe(2);
    expect(em.frets.every((f) => f !== null)).toBe(true);
  });

  it('2: high E string goes 0 → 2 → 3; Dsus2 → D is one finger, D → Dsus4 is two with curated fingers', () => {
    const ids = ['dsus2-open', 'd-open', 'dsus4-open'];
    expect(ex(2).referenceVoicingIds).toEqual(ids);
    expect(ids.map((id) => v(id).frets[5])).toEqual([0, 2, 3]);
    // Other strings identical.
    for (let s = 0; s < 5; s++) expect(new Set(ids.map((id) => v(id).frets[s])).size).toBe(1);
    expect(fingerChanges(v('dsus2-open'), v('d-open'))).toBe(1);
    expect(fingerChanges(v('d-open'), v('dsus4-open'))).toBe(2);
    // The lesson text must not claim D → Dsus4 is a one-finger move.
    const text = ex(2).steps.find((s) => s.voicingIds.join() === 'd-open,dsus4-open')!.prompt;
    expect(text).toMatch(/little finger/);
    expect(text).toMatch(/middle finger lifts/);
    for (const s of ex(2).steps) expect(s.focusString).toBe(5);
  });

  it('3: Am → Am7 lifts one finger on the G string; Am → A changes only the B string note; Asus2 is not used', () => {
    const e = ex(3);
    expect(e.referenceVoicingIds).not.toContain('asus2-open');
    for (const s of e.steps) expect(s.voicingIds).not.toContain('asus2-open');
    expect(fingerChanges(v('am-open'), v('am7-open'))).toBe(1);
    expect(v('am7-open').frets).toEqual([null, 0, 2, 0, 1, 0]);
    const am = v('am-open').frets;
    const a = v('a-open').frets;
    const differing = am.map((f, i) => (f !== a[i] ? i : -1)).filter((i) => i >= 0);
    expect(differing).toEqual([4]);
    const am7Step = e.steps.find((s) => s.kind === 'compare' && s.voicingIds.includes('am7-open'))!;
    const aStep = e.steps.find((s) => s.kind === 'compare' && s.voicingIds.includes('a-open'))!;
    expect(am7Step.focusString).toBe(3);
    expect(aStep.focusString).toBe(4);
  });

  it('4: Em and G share exactly two pitch classes (G and B), so a common-tone marker fits', () => {
    expect(sharedPcs(v('em-open'), v('g-open'))).toEqual([7, 11]);
    // Hand-computed: Em 022000 = MIDI 40 47 52 55 59 64 (E B E G B E); G 320003 = 43 47 50 55 59 67.
    expect(soundingNotes(v('em-open')).map((n) => n.midi)).toEqual([40, 47, 52, 55, 59, 64]);
    expect(soundingNotes(v('g-open')).map((n) => n.midi)).toEqual([43, 47, 50, 55, 59, 67]);
    // Middle finger stays on the A string at fret 2 (the anchor the lesson text names).
    expect(v('em-open').fingers[1]).toBe(2);
    expect(v('g-open').fingers[1]).toBe(2);
    expect(v('g-open').frets[1]).toBe(2);
    // The easier G also shares G and B with Em.
    expect(sharedPcs(v('em-open'), v('g-easy'))).toEqual([7, 11]);
    expect(ex(4).easierAlternatives).toContain('g-easy');
  });

  it('5: Cmaj7 → C differs only on the B string, open → fret 1, by one added finger', () => {
    const c7 = v('cmaj7-open').frets;
    const c = v('c-open').frets;
    const differing = c7.map((f, i) => (f !== c[i] ? i : -1)).filter((i) => i >= 0);
    expect(differing).toEqual([4]);
    expect([c7[4], c[4]]).toEqual([0, 1]);
    expect(fingerChanges(v('cmaj7-open'), v('c-open'))).toBe(1);
  });

  it('6: bass lines are G B E and G F# E (both D/F# shapes)', () => {
    const bassPc = (id: string) => bassNote(soundingNotes(v(id)))!.pc;
    expect(['g-open', 'gb-open', 'em-open'].map(bassPc)).toEqual([7, 11, 4]);
    expect(['g-open', 'dfs-full', 'em-open'].map(bassPc)).toEqual([7, 6, 4]);
    expect(bassPc('dfs-partial')).toBe(6);
    const e = ex(6);
    expect(e.easierAlternatives).toEqual(['dfs-partial']);
    expect(e.hints.join(' ')).toMatch(/Neither D\/F# shape has been checked on a real guitar/);
  });

  it('6: the unverified partial D/F# is only an easier alternative, never a primary or reference voicing', () => {
    // docs/CURRICULUM.md: simpler partial voicings only "after verification".
    expect(v('dfs-partial').physicallyVerified).toBe(false);
    for (const e of EXERCISES) {
      expect(e.referenceVoicingIds, e.id).not.toContain('dfs-partial');
      for (const s of e.steps) expect(s.voicingIds, `${e.id}: ${s.prompt}`).not.toContain('dfs-partial');
    }
    const walk = ex(6).steps.filter((s) => s.voicingIds.includes('dfs-full'));
    expect(walk.some((s) => s.kind === 'imitate')).toBe(true);
  });

  it('6: G → G/B keeps every upper string and only changes the bass', () => {
    const g = v('g-open').frets;
    const gb = v('gb-open').frets;
    expect(g.slice(1)).toEqual(gb.slice(1));
    expect(gb[0]).toBeNull();
  });

  it('7: phrase palette offers at least four shapes and an apply step', () => {
    const e = ex(7);
    const choose = e.steps.find((s) => s.kind === 'choose')!;
    expect(choose.voicingIds.length).toBeGreaterThanOrEqual(4);
    expect(e.steps.filter((s) => s.kind === 'apply').length).toBeGreaterThanOrEqual(2);
  });
});

describe('content tone', () => {
  const EMOTION = /\b(sad|happy|dark|bright(?:er)?|soft(?:er)?|tense|calm|settled|smooth(?:er)?|gentle|question|answer|home)\b/i;
  const HEDGE = /\b(may|might|some people|can|feel like|feels like|to you|prefer|your ear|either|chose|choose|which)\b/i;

  it('hedges every sentence that describes how something sounds or feels', () => {
    for (const e of EXERCISES) {
      for (const text of allText(e)) {
        for (const sentence of text.split(/(?<=[.?!])\s+/)) {
          if (EMOTION.test(sentence) && !/Home and departure/.test(sentence) && e.title !== sentence) {
            expect(HEDGE.test(sentence), `${e.id}: "${sentence}"`).toBe(true);
          }
        }
      }
    }
  });

  it('avoids notation jargon and gamified wording', () => {
    const JARGON = /\b(tab|tablature|staff|stave|clef|quaver|crotchet|semitone|interval|points?|streak|level up|unlock(?:ed)?|score)\b/i;
    for (const e of EXERCISES) {
      for (const text of allText(e)) expect(JARGON.test(text), `${e.id}: "${text}"`).toBe(false);
    }
  });
});
