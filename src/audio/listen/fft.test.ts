import { describe, expect, it } from 'vitest';
import { amplitudeSpectrum, fft, hannWindow, ifft, isPowerOfTwo, nextPowerOfTwo } from './fft';
import { mulberry32 } from '../synth';

function naiveDft(re: Float64Array, im: Float64Array): { re: Float64Array; im: Float64Array } {
  const n = re.length;
  const or = new Float64Array(n);
  const oi = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    for (let t = 0; t < n; t++) {
      const a = (-2 * Math.PI * k * t) / n;
      or[k]! += re[t]! * Math.cos(a) - im[t]! * Math.sin(a);
      oi[k]! += re[t]! * Math.sin(a) + im[t]! * Math.cos(a);
    }
  }
  return { re: or, im: oi };
}

describe('fft', () => {
  it('power-of-two helpers', () => {
    expect(isPowerOfTwo(1024)).toBe(true);
    expect(isPowerOfTwo(1000)).toBe(false);
    expect(nextPowerOfTwo(8160)).toBe(8192);
    expect(nextPowerOfTwo(8192)).toBe(8192);
  });

  it.each([2, 8, 64, 256])('matches a naive DFT for n=%i', (n) => {
    const rand = mulberry32(n);
    const re = Float64Array.from({ length: n }, () => rand() * 2 - 1);
    const im = Float64Array.from({ length: n }, () => rand() * 2 - 1);
    const want = naiveDft(re, im);
    fft(re, im);
    for (let k = 0; k < n; k++) {
      expect(re[k]).toBeCloseTo(want.re[k]!, 9);
      expect(im[k]).toBeCloseTo(want.im[k]!, 9);
    }
  });

  it('ifft inverts fft', () => {
    const rand = mulberry32(3);
    const x = Float64Array.from({ length: 512 }, () => rand() - 0.5);
    const re = x.slice();
    const im = new Float64Array(512);
    fft(re, im);
    ifft(re, im);
    for (let i = 0; i < 512; i++) {
      expect(re[i]).toBeCloseTo(x[i]!, 12);
      expect(im[i]).toBeCloseTo(0, 12);
    }
  });

  it('rejects non-power-of-two sizes', () => {
    expect(() => fft(new Float64Array(6), new Float64Array(6))).toThrow();
  });

  it('Hann window is symmetric and zero at the ends', () => {
    const w = hannWindow(9);
    expect(w[0]).toBeCloseTo(0, 12);
    expect(w[4]).toBeCloseTo(1, 12);
    expect(w[2]).toBeCloseTo(w[6]!, 12);
  });

  it('amplitudeSpectrum reports a sine at its frequency and amplitude', () => {
    const sr = 48000;
    const n = 8192;
    const f = 440;
    const x = Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin((2 * Math.PI * f * i) / sr));
    const amp = amplitudeSpectrum(x, 16384);
    let best = 0;
    for (let k = 1; k < amp.length; k++) if (amp[k]! > amp[best]!) best = k;
    expect((best * sr) / 16384).toBeCloseTo(f, -0.5); // within one bin (2.9 Hz)
    expect(amp[best]).toBeGreaterThan(0.27);
    expect(amp[best]).toBeLessThan(0.31);
  });
});
