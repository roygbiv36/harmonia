import { describe, expect, it } from 'vitest';
import { midiToFrequency } from '../../domain/pitch';
import type { MicFeedback, PitchEstimate } from '../../practice/types';
import { centsBetween, NoteStabilityGate, PROVISIONAL_THRESHOLDS } from './stability';

const TARGET = 45; // A2
const A2 = midiToFrequency(TARGET);
const FRAME_MS = 20;

function shift(freq: number, cents: number): number {
  return freq * Math.pow(2, cents / 1200);
}

function pitched(freq: number, confidence = 0.95): PitchEstimate {
  return { frequency: freq, confidence, rms: 0.1, kind: 'pitched' };
}
const silence: PitchEstimate = { frequency: null, confidence: 0, rms: 0.001, kind: 'silence' };
const unpitched: PitchEstimate = { frequency: null, confidence: 0.4, rms: 0.1, kind: 'unpitched' };

/** Push estimates at FRAME_MS intervals starting at t0; returns the feedback per frame. */
function feed(gate: NoteStabilityGate, ests: PitchEstimate[], t0 = 0): MicFeedback[] {
  return ests.map((e, i) => gate.push(e, t0 + i * FRAME_MS));
}

function repeat<T>(x: T, n: number): T[] {
  return Array.from({ length: n }, () => x);
}

describe('centsBetween', () => {
  it('is 0 at the target, ±100 per semitone, ±1200 per octave', () => {
    expect(centsBetween(A2, TARGET)).toBeCloseTo(0, 9);
    expect(centsBetween(midiToFrequency(46), TARGET)).toBeCloseTo(100, 9);
    expect(centsBetween(midiToFrequency(44), TARGET)).toBeCloseTo(-100, 9);
    expect(centsBetween(A2 * 2, TARGET)).toBeCloseTo(1200, 9);
    expect(centsBetween(A2 / 2, TARGET)).toBeCloseTo(-1200, 9);
    expect(centsBetween(440, 69)).toBeCloseTo(0, 9);
  });

  it('is NaN for invalid frequencies', () => {
    expect(centsBetween(0, TARGET)).toBeNaN();
    expect(centsBetween(-5, TARGET)).toBeNaN();
    expect(centsBetween(Number.POSITIVE_INFINITY, TARGET)).toBeNaN();
  });
});

describe('PROVISIONAL_THRESHOLDS', () => {
  it('matches the provisional spec values', () => {
    expect(PROVISIONAL_THRESHOLDS).toEqual({ toleranceCents: 25, stableMs: 200 });
  });

  it('are the gate defaults', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    expect(gate.toleranceCents).toBe(25);
    expect(gate.stableMs).toBe(200);
    expect(gate.minConfidence).toBe(0.85);
  });
});

describe('NoteStabilityGate', () => {
  it('silence → listening', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    expect(feed(gate, repeat(silence, 20))).toEqual(repeat('listening', 20));
  });

  it('matched only after 200 ms of continuous in-tolerance frames', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    const out = feed(gate, repeat(pitched(shift(A2, 10)), 12)); // t = 0 … 220 ms
    // t = 0..180 ms: not yet; t = 200 ms (index 10): matched.
    expect(out.slice(0, 10)).toEqual(repeat('listening', 10));
    expect(out[10]).toBe('matched');
    expect(out[11]).toBe('matched');
  });

  it('accepts frames at the edge of tolerance and slight drift within it', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    const ests = Array.from({ length: 11 }, (_, i) => pitched(shift(A2, i % 2 ? 24 : -24)));
    expect(feed(gate, ests).at(-1)).toBe('matched');
  });

  it('a single off frame resets the timer', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    const inTune = pitched(A2);
    const ests = [...repeat(inTune, 9), pitched(shift(A2, 40)), ...repeat(inTune, 10), inTune];
    const out = feed(gate, ests);
    // indices 0..8 in tune (160 ms), 9 off, 10..20 in tune: the run restarts at index 10 (t=200),
    // so matched first at index 20 (t=400), not earlier.
    expect(out.slice(0, 20)).not.toContain('matched');
    expect(out[20]).toBe('matched');
  });

  it.each([
    ['silence', silence],
    ['unpitched', unpitched],
    ['low confidence', pitched(A2, 0.6)],
  ] as const)('a single %s frame resets the timer', (_label, interruption) => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    const out = feed(gate, [...repeat(pitched(A2), 9), interruption, ...repeat(pitched(A2), 11)]);
    expect(out.slice(0, 20)).not.toContain('matched');
    expect(out[20]).toBe('matched');
  });

  it('unpitched or low-confidence frames → uncertain', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    expect(gate.push(unpitched, 0)).toBe('uncertain');
    expect(gate.push(pitched(A2, 0.84), 20)).toBe('uncertain');
    expect(gate.push({ frequency: null, confidence: 0.99, rms: 0.1, kind: 'pitched' }, 40)).toBe('uncertain');
  });

  it.each([1200, -1200, 1200 + 20, -1200 - 20, 2400])(
    'a confident pitch %i cents away (octave error) → uncertain, never matched or retry',
    (c) => {
      const gate = new NoteStabilityGate({ targetMidi: TARGET });
      const out = feed(gate, repeat(pitched(shift(A2, c), 0.99), 30));
      expect(new Set(out)).toEqual(new Set(['uncertain']));
    },
  );

  it('confident steady wrong note → retry after 200 ms (uncertain before)', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    const wrong = pitched(midiToFrequency(47)); // B2, 200 cents sharp
    const out = feed(gate, repeat(wrong, 12));
    expect(out.slice(0, 10)).toEqual(repeat('uncertain', 10));
    expect(out[10]).toBe('retry');
    expect(out[11]).toBe('retry');
  });

  it('slightly out of tolerance but steady → retry, not matched', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    const out = feed(gate, repeat(pitched(shift(A2, 40)), 11));
    expect(out.at(-1)).toBe('retry');
    expect(out).not.toContain('matched');
  });

  it('pitch jumping between wrong notes stays uncertain', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    const notes = [47, 49, 47, 52, 43, 47, 49, 52, 43, 47, 49, 52, 43, 47];
    const out = feed(gate, notes.map((m) => pitched(midiToFrequency(m))));
    expect(new Set(out)).toEqual(new Set(['uncertain']));
  });

  it('a gap in the frame stream breaks continuity', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    expect(gate.push(pitched(A2), 0)).toBe('listening');
    expect(gate.push(pitched(A2), 150)).toBe('listening'); // gap > 100 ms → run restarts at 150
    expect(gate.push(pitched(A2), 230)).toBe('listening');
    expect(gate.push(pitched(A2), 310)).toBe('listening');
    expect(gate.push(pitched(A2), 350)).toBe('matched');
  });

  it('time going backwards restarts the run', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    feed(gate, repeat(pitched(A2), 10), 1000);
    expect(gate.push(pitched(A2), 500)).toBe('listening');
  });

  it('reset() forgets a partial run', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    feed(gate, repeat(pitched(A2), 9));
    gate.reset();
    expect(gate.push(pitched(A2), 180)).toBe('listening');
    expect(gate.push(pitched(A2), 200)).toBe('listening');
    expect(gate.push(pitched(A2), 380)).toBe('listening'); // gap 180 > 100 restarts
  });

  it('honours custom thresholds', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET, toleranceCents: 10, stableMs: 100, minConfidence: 0.5 });
    expect(feed(gate, repeat(pitched(shift(A2, 15), 0.6), 6)).at(-1)).toBe('retry');
    gate.reset();
    expect(feed(gate, repeat(pitched(shift(A2, 5), 0.6), 6)).at(-1)).toBe('matched');
  });

  it('never returns anything outside the four feedback states', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    const allowed = new Set<MicFeedback>(['listening', 'uncertain', 'matched', 'retry']);
    const ests = [silence, unpitched, pitched(A2), pitched(A2 * 2), pitched(A2 * 1.3), pitched(A2, 0.1)];
    for (let i = 0; i < 200; i++) expect(allowed.has(gate.push(ests[i % ests.length]!, i * 7))).toBe(true);
  });

  it('an octave-displaced frame inside an in-tune run restarts the timer', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    feed(gate, repeat(pitched(A2), 9)); // t = 0 … 160
    expect(gate.push(pitched(A2 * 2), 180)).toBe('uncertain');
    expect(gate.push(pitched(A2), 200)).toBe('listening');
    expect(gate.push(pitched(A2), 380)).toBe('listening'); // gap 180 > 100 → restart at 380
  });

  it('a wrong note right after a long in-tune run is uncertain first, never an instant retry', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    feed(gate, repeat(pitched(A2), 20));
    expect(gate.push(pitched(midiToFrequency(47)), 400)).toBe('uncertain');
  });

  it('a non-finite timestamp cannot poison later frames', () => {
    const gate = new NoteStabilityGate({ targetMidi: TARGET });
    expect(gate.push(pitched(A2), Number.NaN)).toBe('uncertain');
    expect(gate.push(silence, Number.NaN)).toBe('listening');
    const out = feed(gate, repeat(pitched(A2), 11), 1000);
    expect(out[10]).toBe('matched');
  });
});
