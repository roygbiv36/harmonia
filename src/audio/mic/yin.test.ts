import { describe, expect, it } from 'vitest';
import { frequencyToMidi, midiToFrequency } from '../../domain/pitch';
import { detectPitch, frameRms } from './yin';

const FRAME = 2048;
const OPEN_STRINGS = [
  ['E2', 40],
  ['A2', 45],
  ['D3', 50],
  ['G3', 55],
  ['B3', 59],
  ['E4', 64],
] as const;
const RATES = [44100, 48000] as const;

function cents(freq: number, ref: number): number {
  return 1200 * Math.log2(freq / ref);
}

function sine(freq: number, sampleRate: number, amp = 0.5, phase = 0.3, n = FRAME): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / sampleRate + phase);
  return out;
}

/**
 * Plucked-string-like frame: sum of 10 harmonics with amplitude falling as 1/n^1.2, per-harmonic
 * phase offsets and an overall exponential decay across the frame.
 */
function plucked(freq: number, sampleRate: number, n = FRAME): Float32Array {
  const out = new Float32Array(n);
  const harmonics = 10;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    let v = 0;
    for (let h = 1; h <= harmonics; h++) {
      if (freq * h >= sampleRate / 2) break;
      v += Math.pow(h, -1.2) * Math.sin(2 * Math.PI * freq * h * t + h * 0.7);
    }
    out[i] = 0.3 * v * Math.exp(-t * 3);
  }
  return out;
}

/** Deterministic PRNG (mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function whiteNoise(seed: number, amp = 0.3, n = FRAME): Float32Array {
  const rnd = mulberry32(seed);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * (rnd() * 2 - 1);
  return out;
}

describe('detectPitch — open strings', () => {
  for (const rate of RATES) {
    for (const [name, midi] of OPEN_STRINGS) {
      const f0 = midiToFrequency(midi);
      it(`pure sine ${name} at ${rate} Hz is within ±5 cents`, () => {
        const est = detectPitch(sine(f0, rate), rate);
        expect(est.kind).toBe('pitched');
        expect(est.frequency).not.toBeNull();
        expect(Math.abs(cents(est.frequency!, f0))).toBeLessThanOrEqual(5);
        expect(est.confidence).toBeGreaterThan(0.9);
      });

      it(`harmonic-rich plucked ${name} at ${rate} Hz is within ±5 cents`, () => {
        const est = detectPitch(plucked(f0, rate), rate);
        expect(est.kind).toBe('pitched');
        expect(Math.abs(cents(est.frequency!, f0))).toBeLessThanOrEqual(5);
        expect(Math.round(frequencyToMidi(est.frequency!))).toBe(midi);
        expect(est.confidence).toBeGreaterThan(0.85);
      });
    }
  }

  it('is deterministic', () => {
    const frame = plucked(midiToFrequency(45), 48000);
    expect(detectPitch(frame, 48000)).toEqual(detectPitch(frame, 48000));
  });
});

describe('detectPitch — octave robustness', () => {
  it.each(RATES)('a strong 2nd harmonic is not reported an octave high (%i Hz)', (rate) => {
    for (const [, midi] of OPEN_STRINGS) {
      const f0 = midiToFrequency(midi);
      const frame = new Float32Array(FRAME);
      for (let i = 0; i < FRAME; i++) {
        const t = i / rate;
        // 2nd harmonic three times as loud as the fundamental.
        frame[i] = 0.1 * Math.sin(2 * Math.PI * f0 * t) + 0.3 * Math.sin(2 * Math.PI * 2 * f0 * t + 1.1);
      }
      const est = detectPitch(frame, rate);
      expect(est.kind).toBe('pitched');
      expect(Math.abs(cents(est.frequency!, f0))).toBeLessThanOrEqual(5);
    }
  });
});

describe('detectPitch — plucked tone with background noise', () => {
  it.each(OPEN_STRINGS)('%s with low-level seeded noise stays within ±5 cents', (_name, midi) => {
    const f0 = midiToFrequency(midi);
    const tone = plucked(f0, 48000);
    const noise = whiteNoise(midi, 0.02);
    const frame = tone.map((v, i) => v + noise[i]!);
    const est = detectPitch(frame, 48000);
    expect(est.kind).toBe('pitched');
    expect(Math.abs(cents(est.frequency!, f0))).toBeLessThanOrEqual(5);
  });
});

describe('detectPitch — non-pitched input', () => {
  it('all-zero frame is silence', () => {
    const est = detectPitch(new Float32Array(FRAME), 48000);
    expect(est).toEqual({ frequency: null, confidence: 0, rms: 0, kind: 'silence' });
  });

  it('a quiet tone below the RMS gate is silence', () => {
    const est = detectPitch(sine(110, 48000, 0.005), 48000);
    expect(est.kind).toBe('silence');
    expect(est.frequency).toBeNull();
  });

  it('respects a custom silence gate', () => {
    const est = detectPitch(sine(110, 48000, 0.005), 48000, { silenceRms: 0.001 });
    expect(est.kind).toBe('pitched');
  });

  it.each([1, 2, 3, 42, 1234])('seeded white noise (seed %i) is not confidently pitched', (seed) => {
    const est = detectPitch(whiteNoise(seed), 44100);
    expect(est.kind === 'pitched' && est.confidence >= 0.85).toBe(false);
    if (est.kind === 'unpitched') expect(est.frequency).toBeNull();
  });

  it('a tone above maxFrequency is not reported as pitched in range', () => {
    const est = detectPitch(sine(3000, 48000), 48000);
    if (est.kind === 'pitched') {
      // Only a subharmonic within range is acceptable; never above maxFrequency.
      expect(est.frequency!).toBeLessThanOrEqual(1030);
    }
  });

  it('confidence is always within 0..1 and rms is reported', () => {
    for (const frame of [sine(196, 44100), whiteNoise(7), plucked(82.41, 48000)]) {
      const est = detectPitch(frame, 44100);
      expect(est.confidence).toBeGreaterThanOrEqual(0);
      expect(est.confidence).toBeLessThanOrEqual(1);
      expect(est.rms).toBeCloseTo(frameRms(frame), 10);
    }
  });

  it('handles an empty frame and invalid sample rate safely', () => {
    expect(detectPitch(new Float32Array(0), 48000).kind).toBe('silence');
    expect(detectPitch(sine(110, 48000), 0).kind).toBe('unpitched');
  });
});

describe('frameRms', () => {
  it('is amp/√2 for a sine over whole cycles', () => {
    // 48000 / 2048 * 10 Hz → exactly 10 cycles in the frame.
    const frame = sine((48000 / FRAME) * 10, 48000, 0.5, 0);
    expect(frameRms(frame)).toBeCloseTo(0.5 / Math.SQRT2, 4);
  });
});

describe('detectPitch — adversarial guitar-like signals', () => {
  for (const rate of RATES) {
    it(`weak fundamental (phone-mic-like, 2nd harmonic ~7× louder) is not an octave high (${rate} Hz)`, () => {
      const amps = [0.15, 1, 0.8, 0.6, 0.4, 0.3, 0.2, 0.15];
      for (const [, midi] of OPEN_STRINGS) {
        const f0 = midiToFrequency(midi);
        const frame = new Float32Array(FRAME);
        for (let i = 0; i < FRAME; i++) {
          const t = i / rate;
          let v = 0;
          amps.forEach((a, h) => (v += a * Math.sin(2 * Math.PI * f0 * (h + 1) * t + h * 1.3)));
          frame[i] = 0.2 * v;
        }
        const est = detectPitch(frame, rate);
        expect(est.kind).toBe('pitched');
        expect(Math.abs(cents(est.frequency!, f0))).toBeLessThanOrEqual(5);
      }
    });

    it(`a DC offset does not bias the estimate (${rate} Hz)`, () => {
      for (const [, midi] of OPEN_STRINGS) {
        const f0 = midiToFrequency(midi);
        const frame = sine(f0, rate).map((v) => v + 0.1);
        const est = detectPitch(frame, rate);
        expect(est.kind).toBe('pitched');
        expect(Math.abs(cents(est.frequency!, f0))).toBeLessThanOrEqual(5);
      }
    });

    it(`resolves detuned strings to within 3 cents of the true pitch (${rate} Hz)`, () => {
      for (const [, midi] of OPEN_STRINGS) {
        for (const detune of [-37, -13, 7, 23, 49]) {
          const f = midiToFrequency(midi) * Math.pow(2, detune / 1200);
          const est = detectPitch(sine(f, rate), rate);
          expect(Math.abs(cents(est.frequency!, f))).toBeLessThanOrEqual(3);
        }
      }
    });
  }

  it('fretted notes up to B5 (MIDI 83, ≈987.8 Hz) are in range and accurate', () => {
    for (const midi of [52, 69, 76, 83]) {
      const f0 = midiToFrequency(midi);
      const est = detectPitch(sine(f0, 48000), 48000);
      expect(est.kind).toBe('pitched');
      expect(Math.abs(cents(est.frequency!, f0))).toBeLessThanOrEqual(5);
    }
  });
});
