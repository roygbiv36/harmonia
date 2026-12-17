import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../synth';
import { OnsetDetector, type SubOnset } from './onset';
import { makeNoise, renderGuitar } from './synthetic';
import { renderStrum } from './testing';

function detect(x: Float32Array, sr: number, t0 = 0): SubOnset[] {
  const det = new OnsetDetector(sr);
  const out: SubOnset[] = [];
  for (let i = 0; i < x.length; i += 128) det.push(x.subarray(i, i + 128), t0 + i / sr, (o) => out.push(o));
  return out;
}

describe('OnsetDetector (spectral flux, adaptive threshold)', () => {
  it('finds a strum within 15 ms of the first string', () => {
    const f = renderStrum([0, 2, 2, 0, 0, 0], { start: 0.3, spread: 0.01 });
    const o = detect(f.samples, f.sampleRate);
    expect(o.length).toBeGreaterThanOrEqual(1);
    expect(Math.abs(o[0]!.time - 0.3)).toBeLessThan(0.015);
  });

  it('reports times on the caller clock', () => {
    const f = renderStrum([null, 3, 2, 0, 1, 0], { start: 0.25 });
    const o = detect(f.samples, f.sampleRate, 100);
    expect(Math.abs(o[0]!.time - 100.25)).toBeLessThan(0.015);
  });

  it('finds two separate strums', () => {
    const sr = 48000;
    const a = renderStrum([0, 2, 2, 0, 0, 0], { start: 0.2, durationSec: 1.4 });
    const b = renderStrum([null, 0, 2, 2, 1, 0], { start: 0.9, durationSec: 1.4, seed: 9 });
    const x = a.samples.map((v, i) => v + b.samples[i]!);
    const o = detect(x, sr);
    expect(o.some((e) => Math.abs(e.time - 0.2) < 0.015)).toBe(true);
    expect(o.some((e) => Math.abs(e.time - 0.9) < 0.015)).toBe(true);
  });

  it('finds a single quiet pluck', () => {
    const x = renderGuitar([{ midi: 57, start: 0.3, velocity: 0.5 }], { sampleRate: 44100, durationSec: 0.8, seed: 2, model: 'ks', peak: 0.05 });
    const o = detect(x, 44100);
    expect(o).toHaveLength(1);
    expect(Math.abs(o[0]!.time - 0.3)).toBeLessThan(0.015);
  });

  it('stays quiet on steady noise and silence', () => {
    for (const kind of ['white', 'pink', 'room'] as const) {
      const n = makeNoise(kind, 48000, 48000, mulberry32(11)).map((v) => v * 0.05);
      expect(detect(n, 48000)).toHaveLength(0);
    }
    expect(detect(new Float32Array(48000), 48000)).toHaveLength(0);
  });

  it('does not depend on the block size', () => {
    const f = renderStrum([0, 2, 2, 0, 0, 0], { start: 0.3 });
    const a = detect(f.samples, f.sampleRate).map((o) => o.time);
    const det = new OnsetDetector(f.sampleRate);
    const b: number[] = [];
    for (let i = 0; i < f.samples.length; i += 1000) det.push(f.samples.subarray(i, i + 1000), i / f.sampleRate, (o) => b.push(o.time));
    expect(b).toHaveLength(a.length);
    b.forEach((t, i) => expect(t).toBeCloseTo(a[i]!, 9));
  });
});
