import { describe, expect, it } from 'vitest';
import { nearestString, Tuner } from './tuner';

const SR = 48000;
function sine(freq: number, n = 2048, phase = 0): Float32Array {
  return Float32Array.from({ length: n }, (_, i) => 0.4 * Math.sin(phase + (2 * Math.PI * freq * i) / SR) + 0.1 * Math.sin(2 * phase + (4 * Math.PI * freq * i) / SR));
}

describe('tuner', () => {
  it('nearestString picks the closest open string and its cents', () => {
    expect(nearestString(82.41)).toMatchObject({ string: 0, stringMidi: 40 });
    const a = nearestString(110 * Math.pow(2, -15 / 1200));
    expect(a.string).toBe(1);
    expect(a.cents).toBeCloseTo(-15, 0);
    expect(nearestString(329.63 * Math.pow(2, 30 / 1200))).toMatchObject({ string: 5 });
  });

  it('reads a flat A string and becomes stable after ~300 ms', () => {
    const t = new Tuner();
    const f = 110 * Math.pow(2, -15 / 1200);
    let last = null;
    let stableAt: number | null = null;
    for (let ms = 0; ms <= 600; ms += 50) {
      last = t.pushFrame(sine(f, 2048, ms), SR, ms);
      if (last?.stable && stableAt === null) stableAt = ms;
    }
    expect(last).not.toBeNull();
    expect(last!.string).toBe(1);
    expect(last!.midi).toBe(45);
    expect(last!.noteCents).toBeCloseTo(-15, 0);
    expect(stableAt).not.toBeNull();
    expect(stableAt!).toBeGreaterThanOrEqual(300);
  });

  it('is not stable while the pitch moves, and resets on silence', () => {
    const t = new Tuner();
    let r = null;
    for (let i = 0; i < 12; i++) r = t.pushFrame(sine(196 * Math.pow(2, (i * 8) / 1200)), SR, i * 50);
    expect(r?.stable).toBe(false);
    expect(t.pushFrame(new Float32Array(2048), SR, 650)).toBeNull();
  });
});
