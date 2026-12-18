import { describe, expect, it } from 'vitest';
import { midiToFrequency } from '../../../domain/pitch';
import { mulberry32, renderPluck } from '../../synth';
import { PersonalVoiceBank, floatToPcm16, pcm16ToFloat, PERSONAL_VOICE_VERSION, type PersonalVoiceRoot } from './bank';
import { bakedLengthFor, buildPersonalRoot, findPluckOnset, medianPitch, personalRate, rejectionMessage, resampleLinear, rmsRange, synthReferenceRms } from './build';
import { coverage, pickPersonalRoot } from './map';
import { noteName, PERSONAL_VOICE_PLAN } from './plan';
import { getActivePersonalVoice, setPersonalVoiceBank, setPersonalVoiceEnabled } from './registry';

const SR = 48000;

/** A synthetic home recording: silence + room noise, then a pluck `cents` off `midi`, ringing for `ring` s. */
function recording(midi: number, cents: number, { lead = 0.35, ring = 3.2, level = 0.4, seed = 3 } = {}): Float32Array {
  const f = midiToFrequency(midi) * Math.pow(2, cents / 1200);
  const pluck = renderPluck(f, SR, ring, { seed, decay: 3.5, brightness: 0.5 });
  const out = new Float32Array(Math.round((lead + ring) * SR));
  const rand = mulberry32(seed);
  let peak = 0;
  for (let i = 0; i < pluck.length; i++) peak = Math.max(peak, Math.abs(pluck[i]!));
  const off = Math.round(lead * SR);
  for (let i = 0; i < out.length; i++) out[i] = (rand() * 2 - 1) * 0.0005 + (i >= off && i - off < pluck.length ? (pluck[i - off]! / peak) * level : 0);
  return out;
}

describe('own-guitar voice plan and mapping', () => {
  it('records the six open strings and roots every ~3 semitones to E5, no gap over 4', () => {
    const midis = PERSONAL_VOICE_PLAN.map((n) => n.midi);
    for (const open of [40, 45, 50, 55, 59, 64]) expect(midis).toContain(open);
    expect(midis[0]).toBe(40);
    expect(midis.at(-1)).toBe(76);
    for (let i = 1; i < midis.length; i++) expect(midis[i]! - midis[i - 1]!).toBeLessThanOrEqual(4);
    expect(PERSONAL_VOICE_PLAN[1]!.instruction).toBe('Low E string, 3rd fret');
    expect(noteName(70)).toBe('B♭4');
  });

  it('falls back to the nearest personal root within ±3 semitones, else to the Martin sample', () => {
    const roots = [
      { midi: 40, tuneCents: 0 },
      { midi: 45, tuneCents: 0 },
      { midi: 55, tuneCents: 0 },
    ];
    expect(pickPersonalRoot(roots, 40)?.midi).toBe(40);
    expect(pickPersonalRoot(roots, 42)?.midi).toBe(40); // tie 2 vs 3 → nearest
    expect(pickPersonalRoot(roots, 43)?.midi).toBe(45);
    expect(pickPersonalRoot(roots, 48)?.midi).toBe(45); // +3
    expect(pickPersonalRoot(roots, 49)).toBeNull(); // 4 from 45, 6 from 55 → Martin
    expect(pickPersonalRoot(roots, 50)).toBeNull(); // 5 from both → Martin
    expect(pickPersonalRoot([{ midi: 44, tuneCents: 0 }, { midi: 46, tuneCents: 0 }], 45)?.midi).toBe(44); // tie → lower
    expect(pickPersonalRoot(roots, 30)).toBeNull();
    const cov = coverage(roots);
    expect(cov.find((c) => c.midi === 52)!.source).toBe(55);
    expect(cov.find((c) => c.midi === 76)!.source).toBe('martin');
    // A full plan covers everything.
    expect(coverage(PERSONAL_VOICE_PLAN.map((n) => ({ midi: n.midi, tuneCents: 0 }))).every((c) => c.source !== 'martin')).toBe(true);
  });
});

describe('own-guitar voice builder (synthetic plucks)', () => {
  it('finds the pick attack after leading silence', () => {
    const x = recording(45, 0, { lead: 0.5 });
    const on = findPluckOnset(x, SR);
    expect(Math.abs(on - 0.5 * SR)).toBeLessThan(0.004 * SR);
    expect(findPluckOnset(new Float32Array(SR * 2), SR)).toBe(-1);
  });

  it('trims, corrects a sharp guitar to within ±3 cents, loops and normalises (A2, +18 cents)', () => {
    const r = buildPersonalRoot(recording(45, 18), SR, 45);
    if (!r.ok) throw new Error(`rejected: ${r.reason}`);
    const root = r.root;
    expect(root.tuneCents).toBeGreaterThan(15);
    expect(root.tuneCents).toBeLessThan(21);
    // Every note the root may play (42–48) measures within ±3 cents at the runtime rate.
    expect(root.pitchCheck.map((p) => p.midi)).toEqual([42, 43, 44, 45, 46, 47, 48]);
    for (const p of root.pitchCheck) expect(Math.abs(p.cents)).toBeLessThanOrEqual(3);
    // Trimmed: the attack is at the start (2 ms pre-roll).
    let first = 0;
    while (Math.abs(root.samples[first]!) < 0.01) first++;
    expect(first / SR).toBeLessThan(0.01);
    // Extended to the register's baked length, with a loop of whole periods inside the recording.
    expect(root.durationSec).toBeCloseTo(bakedLengthFor(45), 3);
    const period = SR / (midiToFrequency(45) * Math.pow(2, 18 / 1200));
    const periods = (root.loopEnd - root.loopStart) / period;
    expect(Math.abs(periods - Math.round(periods))).toBeLessThan(0.1);
    expect(root.loopEnd).toBeLessThan(3.2 * SR);
    // Loudness matches the synth over the opening window; peaks ≤ −1 dBFS.
    expect(rmsRange(root.samples, 0, Math.round(0.4 * SR)) * root.gain).toBeCloseTo(synthReferenceRms(), 3);
    let peak = 0;
    for (const v of root.samples) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeLessThanOrEqual(0.8901);
    // The extension keeps ringing at the measured decay: the tail is quieter but not silent.
    const tail = rmsRange(root.samples, Math.round((root.durationSec - 0.5) * SR), Math.round((root.durationSec - 0.1) * SR));
    expect(tail).toBeGreaterThan(0);
    expect(tail).toBeLessThan(rmsRange(root.samples, 0, Math.round(0.4 * SR)));
  }, 30_000); // YIN over seconds of audio at 48 kHz: ~1–2 s idle, far longer under a loaded parallel run

  it('builds a flat high note too (E4, −25 cents)', () => {
    const r = buildPersonalRoot(recording(64, -25, { ring: 2.6 }), SR, 64);
    if (!r.ok) throw new Error(`rejected: ${r.reason}`);
    expect(r.root.tuneCents).toBeCloseTo(-25, 0);
    for (const p of r.root.pitchCheck) expect(Math.abs(p.cents)).toBeLessThanOrEqual(3);
    // Playing the root at its runtime rate lands on E4 exactly (±3 cents).
    const y = resampleLinear(r.root.samples, personalRate(r.root, 64), 1.2, SR);
    const f = medianPitch(y, SR, midiToFrequency(64), 0.15, 1.0)!;
    expect(Math.abs(1200 * Math.log2(f / midiToFrequency(64)))).toBeLessThan(3);
  }, 30_000); // YIN over seconds of audio at 48 kHz: ~1–2 s idle, far longer under a loaded parallel run

  it('rejects with a calm redo: wrong note, too quiet, clipped, too short', () => {
    const wrong = buildPersonalRoot(recording(47, 0), SR, 45); // B2 played for A2
    expect(wrong).toMatchObject({ ok: false, reason: 'wrong-note', heardMidi: 47 });
    if (!wrong.ok) expect(rejectionMessage(wrong, 'A2', noteName)).toBe("That sounded like B2. Let's try A2 again.");
    expect(buildPersonalRoot(recording(45, 0, { level: 0.004 }), SR, 45)).toMatchObject({ ok: false, reason: 'too-quiet' });
    const loud = recording(45, 0, { level: 3 }).map((v) => Math.max(-1, Math.min(1, v)));
    expect(buildPersonalRoot(loud, SR, 45)).toMatchObject({ ok: false, reason: 'clipped' });
    expect(buildPersonalRoot(recording(45, 0, { ring: 0.8 }), SR, 45)).toMatchObject({ ok: false, reason: 'too-short' });
  }, 30_000); // YIN over seconds of audio at 48 kHz: ~1–2 s idle, far longer under a loaded parallel run
});

describe('personal voice bank and registry', () => {
  const fakeCtx = () => {
    const made: { length: number; sampleRate: number }[] = [];
    return {
      made,
      createBuffer(_ch: number, length: number, sampleRate: number) {
        const data = new Float32Array(length);
        made.push({ length, sampleRate });
        return { duration: length / sampleRate, getChannelData: () => data } as unknown as AudioBuffer;
      },
    };
  };
  const root = (midi: number, tuneCents = 0): PersonalVoiceRoot => ({
    midi,
    sampleRate: 44100,
    pcm: floatToPcm16(new Float32Array([0, 0.5, -0.5, 0.25])),
    tuneCents,
    gain: 1.1,
    durationSec: 1,
    worstCents: 0.5,
    recordedAt: 'x',
    version: PERSONAL_VOICE_VERSION,
  });

  it('16-bit PCM round-trips', () => {
    const back = pcm16ToFloat(floatToPcm16(new Float32Array([0, 0.5, -1, 1])));
    expect(back[1]).toBeCloseTo(0.5, 4);
    expect(back[2]).toBeCloseTo(-1, 4);
  });

  it('gives the engine a voice for covered notes (exact rate, gain) and null for the Martin fallback', () => {
    const bank = new PersonalVoiceBank([root(45, -10), root(40)]);
    const ctx = fakeCtx();
    const v = bank.voiceFor(47, ctx as unknown as BaseAudioContext)!;
    expect(v.root.midi).toBe(45);
    expect(v.rate).toBeCloseTo(Math.pow(2, 2 / 12 + 10 / 1200), 10);
    expect(v.gain).toBe(1.1);
    expect(bank.voiceFor(52, ctx as unknown as BaseAudioContext)).toBeNull();
    bank.voiceFor(46, ctx as unknown as BaseAudioContext);
    expect(ctx.made).toHaveLength(1); // one buffer per root per context
    expect(bank.bytes).toBe(16);
  });

  it('is active only when loaded AND turned on; deleting returns to the Martin voice', () => {
    setPersonalVoiceBank(new PersonalVoiceBank([root(45)]));
    expect(getActivePersonalVoice()).toBeNull();
    setPersonalVoiceEnabled(true);
    expect(getActivePersonalVoice()).not.toBeNull();
    setPersonalVoiceBank(null);
    expect(getActivePersonalVoice()).toBeNull();
    setPersonalVoiceEnabled(false);
  });
});

describe('engine hook: WebAudioOutput plays the personal voice first', () => {
  class Param {
    value = 1;
    setValueAtTime() {}
    linearRampToValueAtTime() {}
    cancelScheduledValues() {}
  }
  class Node {
    connect() {}
    disconnect() {}
  }
  class Source extends Node {
    buffer: { length: number; duration: number } | null = null;
    playbackRate = new Param();
    onended: (() => void) | null = null;
    start() {}
    stop() {}
  }
  const ctx = {
    currentTime: 0,
    sampleRate: 8000,
    sources: [] as Source[],
    createBufferSource() {
      const s = new Source();
      this.sources.push(s);
      return s;
    },
    createGain() {
      return Object.assign(new Node(), { gain: new Param() });
    },
    createBuffer(_c: number, length: number, sampleRate: number) {
      const data = new Float32Array(length);
      return { length, sampleRate, duration: length / sampleRate, getChannelData: () => data };
    },
  };

  it('uses a personal root within ±3 semitones and falls back outside it', async () => {
    const { WebAudioOutput } = await import('../../engine');
    const bank = new PersonalVoiceBank([
      {
        midi: 45,
        sampleRate: 8000,
        pcm: new Int16Array(8000),
        tuneCents: 0,
        gain: 1,
        durationSec: 1,
        worstCents: 0,
        recordedAt: 'x',
        version: PERSONAL_VOICE_VERSION,
      },
    ]);
    const out = new WebAudioOutput(ctx as unknown as BaseAudioContext, new Node() as unknown as AudioNode, undefined, null, () => bank);
    out.scheduleNote({ string: 1, midi: 47, startTime: 0, duration: 0.5, gain: 0.3 });
    expect(ctx.sources[0]!.buffer!.length).toBe(8000); // the personal root's buffer
    expect(ctx.sources[0]!.playbackRate.value).toBeCloseTo(Math.pow(2, 2 / 12), 10);
    out.scheduleNote({ string: 5, midi: 64, startTime: 0, duration: 0.5, gain: 0.3 });
    expect(ctx.sources[1]!.buffer!.length).not.toBe(8000); // synth (no Martin bank here)
    expect(ctx.sources[1]!.playbackRate.value).toBe(1);
  });
});
