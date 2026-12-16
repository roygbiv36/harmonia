import { describe, expect, it } from 'vitest';
import type { Fret, SixTuple } from '../domain/types';
import {
  COMPARE_GAP,
  DEFAULT_NOTE_DURATION,
  DEFAULT_STAGGER,
  STAGGER_MAX,
  STAGGER_MIN,
  STRUM_BASE_GAIN,
  clampStagger,
  compareSlotLength,
  equalEnergyGain,
  planCompare,
  planNote,
  planStrum,
  planString,
} from './strum';

const v = (frets: SixTuple<Fret>) => ({ frets, tuningId: 'standard' });
const EM = v([0, 2, 2, 0, 0, 0]);
const C = v([null, 3, 2, 0, 1, 0]);
const D = v([null, null, 0, 2, 3, 2]);
const DSUS2 = v([null, null, 0, 2, 3, 0]);
const MUTED = v([null, null, null, null, null, null]);

const energy = (notes: { gain: number }[]) => notes.reduce((s, n) => s + n.gain * n.gain, 0);

describe('constants', () => {
  it('match docs/AUDIO.md 20–35 ms stagger', () => {
    expect(STAGGER_MIN).toBe(0.02);
    expect(STAGGER_MAX).toBe(0.035);
    expect(DEFAULT_STAGGER).toBe(0.028);
  });
});

describe('clampStagger', () => {
  it('clamps and defaults', () => {
    expect(clampStagger()).toBe(DEFAULT_STAGGER);
    expect(clampStagger(Number.NaN)).toBe(DEFAULT_STAGGER);
    expect(clampStagger(0)).toBe(STAGGER_MIN);
    expect(clampStagger(0.005)).toBe(STAGGER_MIN);
    expect(clampStagger(0.1)).toBe(STAGGER_MAX);
    expect(clampStagger(0.03)).toBe(0.03);
  });
});

describe('planStrum', () => {
  it('plays actual Em pitches low → high (E B E G B E)', () => {
    const notes = planStrum(EM, 1);
    expect(notes.map((n) => n.midi)).toEqual([40, 47, 52, 55, 59, 64]);
    expect(notes.map((n) => n.string)).toEqual([0, 1, 2, 3, 4, 5]);
    for (let i = 1; i < notes.length; i++) expect(notes[i]!.startTime).toBeGreaterThan(notes[i - 1]!.startTime);
    expect(notes[0]!.startTime).toBe(1);
  });

  it('never schedules muted strings (x32010 → 5, xx0232 → 4, all muted → 0)', () => {
    const c = planStrum(C, 0);
    expect(c).toHaveLength(5);
    expect(c.map((n) => n.midi)).toEqual([48, 52, 55, 60, 64]);
    expect(c.some((n) => n.string === 0)).toBe(false);
    const d = planStrum(D, 0);
    expect(d).toHaveLength(4);
    expect(d.map((n) => n.midi)).toEqual([50, 57, 62, 66]);
    expect(planStrum(MUTED, 0)).toEqual([]);
  });

  it('first sounding string starts at startTime even when bass strings are muted', () => {
    expect(planStrum(D, 2)[0]!.startTime).toBe(2);
  });

  it('uses default stagger 28 ms', () => {
    const notes = planStrum(EM, 0);
    for (let i = 1; i < notes.length; i++) {
      expect(notes[i]!.startTime - notes[i - 1]!.startTime).toBeCloseTo(DEFAULT_STAGGER, 9);
    }
  });

  it('clamps stagger into 20–35 ms', () => {
    const fast = planStrum(EM, 0, { stagger: 0.001 });
    const slow = planStrum(EM, 0, { stagger: 0.5 });
    for (let i = 1; i < 6; i++) {
      expect(fast[i]!.startTime - fast[i - 1]!.startTime).toBeCloseTo(STAGGER_MIN, 9);
      expect(slow[i]!.startTime - slow[i - 1]!.startTime).toBeCloseTo(STAGGER_MAX, 9);
    }
  });

  it("'up' strums high → low", () => {
    const notes = planStrum(C, 0, { direction: 'up' });
    expect(notes.map((n) => n.string)).toEqual([5, 4, 3, 2, 1]);
    expect(notes[0]!.startTime).toBe(0);
  });

  it('applies duration (default 1.6 s)', () => {
    expect(planStrum(EM, 0).every((n) => n.duration === DEFAULT_NOTE_DURATION)).toBe(true);
    expect(planStrum(EM, 0, { duration: 0.8 }).every((n) => n.duration === 0.8)).toBe(true);
  });

  it('normalises to equal total energy regardless of string count', () => {
    const em = planStrum(EM, 0);
    const c = planStrum(C, 0);
    const d = planStrum(D, 0);
    expect(em[0]!.gain).toBeCloseTo(STRUM_BASE_GAIN / Math.sqrt(6), 12);
    expect(d[0]!.gain).toBeCloseTo(STRUM_BASE_GAIN / 2, 12);
    expect(energy(em)).toBeCloseTo(STRUM_BASE_GAIN ** 2, 12);
    expect(energy(c)).toBeCloseTo(energy(em), 12);
    expect(energy(d)).toBeCloseTo(energy(em), 12);
    expect(new Set(c.map((n) => n.gain)).size).toBe(1);
  });

  it('level scales gain (light re-strum) and stays within 0..1', () => {
    const full = planStrum(EM, 0);
    const light = planStrum(EM, 0, { level: 0.5 });
    expect(light[0]!.gain).toBeCloseTo(full[0]!.gain / 2, 12);
    expect(planStrum(EM, 0, { level: 7 })[0]!.gain).toBeCloseTo(full[0]!.gain, 12);
    expect(full.every((n) => n.gain > 0 && n.gain <= 1)).toBe(true);
  });

  it('equalEnergyGain is 0 for no strings', () => {
    expect(equalEnergyGain(0)).toBe(0);
  });
});

describe('planString', () => {
  it('plays the actual pitch of one string', () => {
    expect(planString(C, 1, 3)).toEqual([
      { string: 1, midi: 48, startTime: 3, duration: DEFAULT_NOTE_DURATION, gain: STRUM_BASE_GAIN },
    ]);
  });

  it('is empty for a muted or out-of-range string', () => {
    expect(planString(C, 0, 0)).toEqual([]);
    expect(planString(C, 6, 0)).toEqual([]);
    expect(planString(C, -1, 0)).toEqual([]);
  });

  it('single string has the same energy as a full strum', () => {
    expect(energy(planString(EM, 0, 0))).toBeCloseTo(energy(planStrum(EM, 0)), 12);
  });
});

describe('planNote', () => {
  it('plans one note with defaults', () => {
    expect(planNote(69, 1)).toEqual([
      { string: -1, midi: 69, startTime: 1, duration: DEFAULT_NOTE_DURATION, gain: STRUM_BASE_GAIN },
    ]);
  });
});

describe('planCompare', () => {
  it('gives A and B identical slot lengths, fixed gap, equal loudness', () => {
    const plan = planCompare(D, EM, 10);
    const slot = compareSlotLength();
    expect(plan.aStart).toBe(10);
    expect(plan.bStart).toBeCloseTo(10 + slot + COMPARE_GAP, 12);
    expect(plan.end - plan.bStart).toBeCloseTo(plan.bStart - COMPARE_GAP - plan.aStart, 12);
    const a = plan.notes.filter((n) => n.startTime < plan.bStart);
    const b = plan.notes.filter((n) => n.startTime >= plan.bStart);
    expect(a).toHaveLength(4);
    expect(b).toHaveLength(6);
    expect(energy(a)).toBeCloseTo(energy(b), 12);
    expect(new Set(plan.notes.map((n) => n.duration))).toEqual(new Set([DEFAULT_NOTE_DURATION]));
    // Every note finishes inside its own slot.
    for (const n of a) expect(n.startTime + n.duration).toBeLessThanOrEqual(plan.aStart + slot + 1e-9);
    for (const n of b) expect(n.startTime + n.duration).toBeLessThanOrEqual(plan.end + 1e-9);
  });

  it('honours duration, stagger and gap options identically for both chords', () => {
    const plan = planCompare(DSUS2, D, 0, { duration: 1, stagger: 0.03, gap: 0.25 });
    expect(plan.bStart).toBeCloseTo(1 + 5 * 0.03 + 0.25, 12);
    expect(plan.end).toBeCloseTo(plan.bStart + 1 + 5 * 0.03, 12);
    expect(plan.notes.every((n) => n.duration === 1)).toBe(true);
  });
});
