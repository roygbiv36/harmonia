import { describe, expect, it, vi } from 'vitest';
import { midiToFrequency } from '../domain/pitch';
import { PLUCK_PEAK, PluckCache, mulberry32, renderPluck, seedForMidi } from './synth';

const SR = 16000;

/** Estimate fundamental by autocorrelation peak within ±10% of the expected period. */
function estimatePeriod(buf: Float32Array, expected: number, from: number, len: number): number {
  let best = 0;
  let bestLag = 0;
  const lo = Math.floor(expected * 0.9);
  const hi = Math.ceil(expected * 1.1);
  for (let lag = lo; lag <= hi; lag++) {
    let s = 0;
    for (let i = from; i < from + len; i++) s += buf[i]! * buf[i + lag]!;
    if (s > best) {
      best = s;
      bestLag = lag;
    }
  }
  // Parabolic interpolation around the peak for sub-sample accuracy.
  const r = (lag: number) => {
    let s = 0;
    for (let i = from; i < from + len; i++) s += buf[i]! * buf[i + lag]!;
    return s;
  };
  const a = r(bestLag - 1);
  const b = r(bestLag);
  const c = r(bestLag + 1);
  return bestLag + (0.5 * (a - c)) / (a - 2 * b + c);
}

function rms(buf: Float32Array, from: number, to: number): number {
  let s = 0;
  for (let i = from; i < to; i++) s += buf[i]! ** 2;
  return Math.sqrt(s / (to - from));
}

describe('mulberry32', () => {
  it('is deterministic and in [0,1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    expect(mulberry32(1)()).not.toBe(mulberry32(2)());
  });
});

describe('renderPluck', () => {
  it('is deterministic: same seed → identical buffer', () => {
    const a = renderPluck(196, SR, 0.5, { seed: 7 });
    const b = renderPluck(196, SR, 0.5, { seed: 7 });
    expect(Array.from(a)).toEqual(Array.from(b));
    const c = renderPluck(196, SR, 0.5, { seed: 8 });
    expect(Array.from(c)).not.toEqual(Array.from(a));
  });

  it('never uses Math.random', () => {
    const spy = vi.spyOn(Math, 'random');
    renderPluck(110, SR, 0.2);
    expect(spy).not.toHaveBeenCalled();
  });

  it('has requested length, peak ≤ 0.9 (normalised), ends at zero', () => {
    for (const f of [82.41, 196, 659.26]) {
      const buf = renderPluck(f, SR, 1);
      expect(buf.length).toBe(SR);
      let peak = 0;
      for (const x of buf) peak = Math.max(peak, Math.abs(x));
      expect(peak).toBeLessThanOrEqual(PLUCK_PEAK);
      expect(peak).toBeGreaterThan(PLUCK_PEAK - 1e-3);
      expect(buf[buf.length - 1]).toBe(0);
      expect(Math.abs(buf[buf.length - 2]!)).toBeLessThan(0.01);
      expect(buf.every((x) => Number.isFinite(x))).toBe(true);
    }
  });

  it('starts from silence with a fast (2 ms) attack', () => {
    const buf = renderPluck(220, SR, 0.5);
    expect(buf[0]).toBe(0);
    const early = rms(buf, 0, Math.round(0.02 * SR));
    expect(early).toBeGreaterThan(0.05);
  });

  it('decays naturally', () => {
    const buf = renderPluck(196, SR, 2);
    const start = rms(buf, Math.round(0.01 * SR), Math.round(0.1 * SR));
    const end = rms(buf, Math.round(1.8 * SR), Math.round(1.9 * SR));
    expect(end).toBeLessThan(start * 0.3);
  });

  it('decay option shortens/lengthens the tail', () => {
    const short = renderPluck(196, SR, 1.5, { decay: 0.5 });
    const long = renderPluck(196, SR, 1.5, { decay: 4 });
    const at = (b: Float32Array) => rms(b, Math.round(1.0 * SR), Math.round(1.1 * SR));
    expect(at(short)).toBeLessThan(at(long));
  });

  it('is in tune (fractional delay): period within 5 cents', () => {
    for (const midi of [40, 52, 64, 71]) {
      const f = midiToFrequency(midi);
      const buf = renderPluck(f, SR, 0.6, { brightness: 0.3 });
      const expected = SR / f;
      const period = estimatePeriod(buf, expected, Math.round(0.1 * SR), 2000);
      const cents = 1200 * Math.log2(expected / period);
      expect(Math.abs(cents)).toBeLessThan(5);
    }
  });

  it('rejects invalid input', () => {
    expect(() => renderPluck(0, SR, 1)).toThrow(RangeError);
    expect(() => renderPluck(440, 0, 1)).toThrow(RangeError);
    expect(() => renderPluck(SR, SR, 1)).toThrow(RangeError);
    expect(renderPluck(440, SR, 0)).toHaveLength(0);
  });
});

describe('PluckCache', () => {
  it('renders each (midi, sampleRate) once', () => {
    const render = vi.fn((f: number, sr: number, d: number) => new Float32Array(Math.round(sr * d) + Math.round(f)));
    const cache = new PluckCache({ render, durationSec: 0.1 });
    const a = cache.get(40, 8000);
    const b = cache.get(40, 8000);
    expect(a).toBe(b);
    expect(render).toHaveBeenCalledTimes(1);
    cache.get(40, 16000);
    cache.get(41, 8000);
    expect(render).toHaveBeenCalledTimes(3);
    expect(cache.size).toBe(3);
    expect(cache.has(41, 8000)).toBe(true);
    expect(render.mock.calls[0]![0]).toBeCloseTo(midiToFrequency(40), 9);
    cache.clear();
    expect(cache.size).toBe(0);
  });

  it('uses a deterministic per-MIDI seed', () => {
    expect(seedForMidi(40)).toBe(seedForMidi(40));
    expect(seedForMidi(40)).not.toBe(seedForMidi(41));
    const one = new PluckCache({ durationSec: 0.05 }).get(52, 8000);
    const two = new PluckCache({ durationSec: 0.05 }).get(52, 8000);
    expect(Array.from(one)).toEqual(Array.from(two));
  });
});
