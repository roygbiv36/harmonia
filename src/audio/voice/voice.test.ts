import { describe, expect, it } from 'vitest';
import type { Fret, SixTuple } from '../../domain/types';
import { midiToFrequency } from '../../domain/pitch';
import { detectPitch } from '../mic/yin';
import { AudioEngine, SAMPLE_RELEASE_SEC, STOP_RAMP_SEC, STRING_DAMP_SEC, STRING_PAN, WebAudioOutput } from '../engine';
import { FakeTimers } from '../fakes';
import { DEFAULT_STAGGER, planStrum } from '../strum';
import { PluckCache, renderPluck } from '../synth';
import { STRUM_ACCENT, strumSeed, strumVelocities } from './articulation';
import { GUITAR_SAMPLES } from './guitarSamples.generated';
import { PITCH_REPORT } from './pitchReport.generated';
import { SampleBank } from './sampleBank';
import { pickRoot, playbackRateFor, rootFrequency, sampleSetBytes, type SampleSet } from './sampleMap';
import { findOnset, trimToOnset } from './trim';

const v = (frets: SixTuple<Fret>) => ({ frets, tuningId: 'standard' });
const EM = v([0, 2, 2, 0, 0, 0]);
const C = v([null, 3, 2, 0, 1, 0]);
const D = v([null, null, 0, 2, 3, 2]);
const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);

// ------------------------------------------------------------------------------------------------
// Minimal fake Web Audio graph with decodeAudioData, playbackRate and StereoPanner
// ------------------------------------------------------------------------------------------------

class FakeParam {
  value: number;
  events: { type: string; value: number; time: number }[] = [];
  constructor(v = 1) {
    this.value = v;
  }
  setValueAtTime(value: number, time: number) {
    this.events.push({ type: 'set', value, time });
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push({ type: 'ramp', value, time });
  }
  setTargetAtTime(value: number, time: number) {
    this.events.push({ type: 'target', value, time });
    this.value = value;
  }
  cancelScheduledValues(time: number) {
    this.events.push({ type: 'cancel', value: 0, time });
  }
}
class FakeNode {
  connections: unknown[] = [];
  connect(n: unknown) {
    this.connections.push(n);
    return n;
  }
  disconnect() {
    this.connections = [];
  }
}
class FakeGain extends FakeNode {
  gain = new FakeParam(1);
}
class FakePanner extends FakeNode {
  pan = new FakeParam(0);
}
class FakeCompressor extends FakeNode {
  threshold = new FakeParam();
  knee = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
}
class FakeBuffer {
  readonly data: Float32Array;
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
    data?: Float32Array,
  ) {
    this.data = data ?? new Float32Array(length);
  }
  get duration() {
    return this.length / this.sampleRate;
  }
  getChannelData() {
    return this.data;
  }
}
class FakeSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  playbackRate = new FakeParam(1);
  startedAt: number | null = null;
  stoppedAt: number[] = [];
  onended: (() => void) | null = null;
  start(t = 0) {
    this.startedAt = t;
  }
  stop(t = 0) {
    this.stoppedAt.push(t);
  }
}

const SR = 8000;
/** Fake "encoded file": Float32 samples; the fake decoder prepends priming silence like AAC. */
function encode(samples: Float32Array): ArrayBuffer {
  return samples.slice().buffer;
}
const PRIMING = 300;

class FakeAudioContext {
  currentTime = 0;
  sampleRate = SR;
  state = 'suspended';
  destination = new FakeNode();
  sources: FakeSource[] = [];
  gains: FakeGain[] = [];
  panners: FakePanner[] = [];
  decoded: number[] = [];
  failDecode = false;
  private listeners = new Set<() => void>();
  createGain() {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createStereoPanner() {
    const p = new FakePanner();
    this.panners.push(p);
    return p;
  }
  createDynamicsCompressor() {
    return new FakeCompressor();
  }
  createBufferSource() {
    const s = new FakeSource();
    this.sources.push(s);
    return s;
  }
  createBuffer(ch: number, len: number, sr: number) {
    return new FakeBuffer(ch, len, sr);
  }
  decodeAudioData(bytes: ArrayBuffer): Promise<FakeBuffer> {
    if (this.failDecode) return Promise.reject(new Error('EncodingError'));
    const raw = new Float32Array(bytes);
    const data = new Float32Array(raw.length + PRIMING);
    data.set(raw, PRIMING);
    this.decoded.push(raw.length);
    return Promise.resolve(new FakeBuffer(1, data.length, this.sampleRate, data));
  }
  async resume() {
    this.state = 'running';
    for (const fn of this.listeners) fn();
  }
  async close() {
    this.state = 'closed';
  }
  addEventListener(_t: string, fn: () => void) {
    this.listeners.add(fn);
  }
  removeEventListener(_t: string, fn: () => void) {
    this.listeners.delete(fn);
  }
  get noteSources() {
    return this.sources.filter((s) => (s.buffer?.length ?? 0) > 1);
  }
}

/** A tiny two-root set so fake decoding is quick. */
const TINY: SampleSet = {
  id: 'tiny',
  dir: 'audio/guitar/',
  range: [40, 76],
  makeupGain: 0.9,
  roots: [
    { midi: 46, file: 'low.m4a', tuneCents: -10, durationSec: 2, bytes: 10 },
    { midi: 64, file: 'high.m4a', tuneCents: 5, durationSec: 2, bytes: 10 },
  ],
};

/** Fake file: 2 s decaying tone at the root's measured pitch, starting with a sharp attack. */
function fakeFile(rootMidi: number, tuneCents: number): Float32Array {
  const f = midiToFrequency(rootMidi) * Math.pow(2, tuneCents / 1200);
  const x = new Float32Array(2 * SR);
  for (let i = 0; i < x.length; i++) x[i] = Math.sin((2 * Math.PI * f * i) / SR) * Math.exp(-i / SR);
  return x;
}

function makeBank(opts: { fail?: boolean; set?: SampleSet } = {}) {
  const set = opts.set ?? TINY;
  const fetched: string[] = [];
  const bank = new SampleBank({
    set,
    baseUrl: '/app/',
    fetchBytes: async (url) => {
      fetched.push(url);
      if (opts.fail) throw new Error('offline');
      const root = set.roots.find((r) => url.endsWith(r.file))!;
      return encode(fakeFile(root.midi, root.tuneCents));
    },
  });
  return { bank, fetched };
}

const cache = new PluckCache({ durationSec: 2 });

function makeEngine(samples: SampleBank | null) {
  const ctx = new FakeAudioContext();
  const timers = new FakeTimers();
  const engine = new AudioEngine({
    createContext: () => ctx as unknown as AudioContext,
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    document: null,
    cache,
    samples,
  });
  const advance = (seconds: number, step = 0.025) => {
    for (let i = 0; i < Math.round(seconds / step); i++) {
      ctx.currentTime += step;
      timers.fire();
    }
  };
  return { engine, ctx, advance };
}

/** Median YIN pitch of a rendered buffer. */
function measure(x: Float32Array, sr: number, nominal: number): number {
  const frame = 2048;
  const found: number[] = [];
  for (let i = Math.round(0.1 * sr); i + frame <= Math.round(0.5 * sr); i += 2048) {
    const e = detectPitch(x.subarray(i, i + frame), sr, {
      minFrequency: nominal * 0.8,
      maxFrequency: nominal * 1.25,
      silenceRms: 1e-4,
      threshold: 0.2,
    });
    if (e.frequency !== null) found.push(e.frequency);
  }
  found.sort((a, b) => a - b);
  return found[found.length >> 1]!;
}

// ------------------------------------------------------------------------------------------------

describe('sample map (shipped set)', () => {
  it('covers MIDI 40–76 with at most a 2-semitone shift from a recorded root', () => {
    for (let m = 40; m <= 76; m++) {
      const root = pickRoot(GUITAR_SAMPLES, m);
      expect(root, `MIDI ${m}`).not.toBeNull();
      expect(Math.abs(m - root!.midi)).toBeLessThanOrEqual(2);
    }
    expect(pickRoot(GUITAR_SAMPLES, 39)).toBeNull();
    expect(pickRoot(GUITAR_SAMPLES, 77)).toBeNull();
    expect(pickRoot(GUITAR_SAMPLES, Number.NaN)).toBeNull();
  });

  it('picks the nearest root, the lower one on a tie', () => {
    expect(pickRoot(TINY, 55)!.midi).toBe(46); // 9 below 64, 9 above 46 → lower
    expect(pickRoot(TINY, 56)!.midi).toBe(64);
    expect(pickRoot(TINY, 40)!.midi).toBe(46);
  });

  it('playbackRate maths gives the equal-tempered pitch after removing the measured tuning', () => {
    for (let m = 40; m <= 76; m++) {
      const root = pickRoot(GUITAR_SAMPLES, m)!;
      const sounding = rootFrequency(root) * playbackRateFor(root, m);
      expect(Math.abs(cents(sounding, midiToFrequency(m)))).toBeLessThan(1e-6);
    }
    expect(playbackRateFor({ midi: 60, tuneCents: 0 }, 72)).toBeCloseTo(2, 12);
    expect(playbackRateFor({ midi: 60, tuneCents: -12 }, 60)).toBeCloseTo(Math.pow(2, 12 / 1200), 12);
  });

  it('ships a small set: every root under 100 KB, under 1.5 MB in total', () => {
    expect(GUITAR_SAMPLES.roots.length).toBeGreaterThanOrEqual(12);
    for (const r of GUITAR_SAMPLES.roots) {
      expect(r.bytes).toBeLessThan(100_000);
      expect(r.durationSec).toBeGreaterThanOrEqual(3.5);
      expect(Math.abs(r.tuneCents)).toBeLessThan(25); // a real, nearly in-tune recording
    }
    expect(sampleSetBytes(GUITAR_SAMPLES)).toBeLessThan(1.5 * 1024 * 1024);
  });
});

describe('pitch accuracy', () => {
  it('decoded samples at the runtime playbackRate are within ±3 cents for every MIDI 40–76 (offline report)', () => {
    // PITCH_REPORT is measured by scripts/audio/build-guitar-samples.ts: it decodes the shipped .m4a
    // files with afconvert, resamples each at the rate below and measures the pitch with YIN.
    expect(PITCH_REPORT.map((r) => r.midi)).toEqual(Array.from({ length: 37 }, (_, i) => 40 + i));
    for (const r of PITCH_REPORT) {
      expect(Math.abs(r.cents), `MIDI ${r.midi}`).toBeLessThanOrEqual(3);
      expect(Math.abs(cents(r.measuredHz, midiToFrequency(r.midi)) - r.cents)).toBeLessThan(0.05);
      // The report must describe the code that ships: same root and the same rate as now.
      const root = pickRoot(GUITAR_SAMPLES, r.midi)!;
      expect(r.root).toBe(root.midi);
      expect(r.rate).toBeCloseTo(playbackRateFor(root, r.midi), 12);
    }
  });

  it('a decoded sample played at the runtime rate sounds the exact pitch (end-to-end with the fake decoder)', async () => {
    const { bank } = makeBank();
    const ctx = new FakeAudioContext();
    expect(await bank.load(ctx as unknown as BaseAudioContext)).toBe(true);
    for (const m of [40, 45, 50, 57, 63, 66, 71, 76]) {
      const voice = bank.voiceFor(m)!;
      const x = voice.buffer.getChannelData(0);
      const n = Math.floor((x.length - 2) / voice.rate);
      const y = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const p = i * voice.rate;
        const k = Math.floor(p);
        y[i] = x[k]! + (x[k + 1]! - x[k]!) * (p - k);
      }
      expect(Math.abs(cents(measure(y, SR, midiToFrequency(m)), midiToFrequency(m))), `MIDI ${m}`).toBeLessThan(3);
    }
  });

  it('the synth fallback is within ±3 cents for every MIDI 40–76 at 44.1 and 48 kHz', () => {
    for (const sr of [44100, 48000]) {
      for (let m = 40; m <= 76; m++) {
        const f = midiToFrequency(m);
        const x = renderPluck(f, sr, 0.55, { seed: m });
        expect(Math.abs(cents(measure(x, sr, f), f)), `MIDI ${m} @ ${sr}`).toBeLessThan(3);
      }
    }
  });
});

describe('strum articulation', () => {
  it('velocities are energy-normalised, deterministic, and the first string is struck harder', () => {
    let firstMinusLast = 0;
    for (let n = 2; n <= 6; n++) {
      for (let seed = 1; seed <= 50; seed++) {
        const vs = strumVelocities(n, seed);
        expect(vs).toHaveLength(n);
        expect(vs.reduce((s, x) => s + x * x, 0)).toBeCloseTo(n, 12);
        expect(vs.every((x) => x > 0.7 && x < 1.3)).toBe(true);
        expect(strumVelocities(n, seed)).toEqual(vs);
        firstMinusLast += vs[0]! - vs[n - 1]!;
      }
    }
    expect(firstMinusLast / 250).toBeGreaterThan(STRUM_ACCENT);
    expect(strumVelocities(1, 9)).toEqual([1]);
    expect(strumVelocities(0, 9)).toEqual([]);
  });

  it('planStrum carries velocities; repeated strums at other times vary; equal energy holds', () => {
    const a = planStrum(EM, 0);
    const b = planStrum(EM, 2);
    expect(a.every((n) => typeof n.velocity === 'number')).toBe(true);
    expect(a.map((n) => n.velocity)).not.toEqual(b.map((n) => n.velocity));
    const energy = (ns: typeof a) => ns.reduce((s, n) => s + (n.gain * n.velocity!) ** 2, 0);
    expect(energy(planStrum(D, 0))).toBeCloseTo(energy(a), 12);
    expect(strumSeed([40, 47], 0)).toBe(strumSeed([40, 47], 0));
  });
});

describe('onset trim (AAC priming)', () => {
  it('aligns the attack whether or not the decoder removed the priming delay', () => {
    const tone = new Float32Array(SR);
    tone.set(fakeFile(52, 0).subarray(0, SR - 100), 100); // 100 samples of lead-in, then the attack
    const primed = new Float32Array(tone.length + 2112);
    primed.set(tone, 2112);
    const a = trimToOnset(tone, SR);
    const b = trimToOnset(primed, SR);
    expect(findOnset(primed, SR) - findOnset(tone, SR)).toBe(2112);
    expect(b.length).toBe(a.length);
    expect(Array.from(b.subarray(0, 200))).toEqual(Array.from(a.subarray(0, 200)));
    expect(findOnset(new Float32Array(100), SR)).toBe(0);
  });
});

describe('SampleBank', () => {
  it('fetches nothing until load(), then decodes every root and trims the priming', async () => {
    const { bank, fetched } = makeBank();
    expect(bank.state).toBe('idle');
    expect(fetched).toEqual([]);
    const ctx = new FakeAudioContext();
    const p = bank.load(ctx as unknown as BaseAudioContext);
    expect(bank.state).toBe('loading');
    expect(bank.voiceFor(64)).toBeNull(); // not usable until every root is decoded
    expect(await p).toBe(true);
    expect(bank.state).toBe('ready');
    expect(fetched.sort()).toEqual(['/app/audio/guitar/high.m4a', '/app/audio/guitar/low.m4a']);
    const voice = bank.voiceFor(66)!;
    expect(voice.root.midi).toBe(64);
    expect(voice.rate).toBeCloseTo(playbackRateFor(TINY.roots[1]!, 66), 12);
    expect(voice.gain).toBe(TINY.makeupGain);
    expect(voice.buffer.length).toBeLessThan(2 * SR + PRIMING); // priming trimmed
    expect(bank.voiceFor(30)).toBeNull();
  });

  it('a new context decodes again from cached bytes (no refetch)', async () => {
    const { bank, fetched } = makeBank();
    await bank.load(new FakeAudioContext() as unknown as BaseAudioContext);
    const ctx2 = new FakeAudioContext();
    expect(bank.isReadyFor(ctx2)).toBe(false);
    expect(await bank.load(ctx2 as unknown as BaseAudioContext)).toBe(true);
    expect(bank.isReadyFor(ctx2)).toBe(true);
    expect(fetched).toHaveLength(2);
    expect(ctx2.decoded).toHaveLength(2);
  });

  it('fails cleanly when a fetch fails, when decoding fails, or without decodeAudioData', async () => {
    const offline = makeBank({ fail: true }).bank;
    expect(await offline.load(new FakeAudioContext() as unknown as BaseAudioContext)).toBe(false);
    expect(offline.state).toBe('failed');
    expect(offline.voiceFor(50)).toBeNull();

    const bad = makeBank().bank;
    const ctx = new FakeAudioContext();
    ctx.failDecode = true;
    expect(await bad.load(ctx as unknown as BaseAudioContext)).toBe(false);
    expect(bad.state).toBe('failed');
    ctx.failDecode = false; // a failed bank retries on the next load
    expect(await bad.load(ctx as unknown as BaseAudioContext)).toBe(true);

    const none = makeBank();
    expect(await none.bank.load({ sampleRate: SR } as unknown as BaseAudioContext)).toBe(false);
    expect(none.fetched).toEqual([]);
  });
});

describe('WebAudioOutput: sampled voice and articulation', () => {
  async function readyOutput() {
    const { bank } = makeBank();
    const ctx = new FakeAudioContext();
    await bank.load(ctx as unknown as BaseAudioContext);
    const dest = new FakeNode();
    const out = new WebAudioOutput(ctx as unknown as BaseAudioContext, dest as unknown as AudioNode, cache, bank);
    return { ctx, out, dest, bank };
  }

  it('plays the recorded root at the exact rate with gain × velocity × makeup and a natural release', async () => {
    const { ctx, out, bank } = await readyOutput();
    expect(out.sampled).toBe(true);
    out.scheduleNote({ string: 1, midi: 45, startTime: 1, duration: 1, gain: 0.4, velocity: 1.1 });
    const src = ctx.sources[0]!;
    const amp = ctx.gains[0]!;
    expect(src.buffer).toBe(bank.voiceFor(45)!.buffer);
    expect(src.playbackRate.value).toBeCloseTo(playbackRateFor(TINY.roots[0]!, 45), 12);
    expect(amp.gain.events[0]).toEqual({ type: 'set', value: 0.4 * 1.1 * TINY.makeupGain, time: 1 });
    expect(amp.gain.events.at(-1)).toEqual({ type: 'ramp', value: 0, time: 2 + SAMPLE_RELEASE_SEC });
    expect(src.stoppedAt[0]).toBeCloseTo(2 + SAMPLE_RELEASE_SEC, 9);
  });

  it('a string struck again damps its previous note; other strings and free notes keep ringing', async () => {
    const { ctx, out } = await readyOutput();
    out.scheduleNote({ string: 2, midi: 52, startTime: 0, duration: 2, gain: 0.3 });
    out.scheduleNote({ string: 3, midi: 55, startTime: 0.03, duration: 2, gain: 0.3 });
    out.scheduleNote({ string: -1, midi: 60, startTime: 0.05, duration: 2, gain: 0.3 });
    out.scheduleNote({ string: -1, midi: 62, startTime: 0.4, duration: 2, gain: 0.3 });
    out.scheduleNote({ string: 2, midi: 50, startTime: 0.5, duration: 2, gain: 0.3 });
    const [e3, g3, free1] = ctx.sources;
    expect(e3!.stoppedAt.at(-1)).toBeCloseTo(0.5 + STRING_DAMP_SEC, 9);
    expect(ctx.gains[0]!.gain.events.slice(-3)).toEqual([
      { type: 'cancel', value: 0, time: 0.5 },
      { type: 'set', value: 0.3 * TINY.makeupGain, time: 0.5 },
      { type: 'ramp', value: 0, time: 0.5 + STRING_DAMP_SEC },
    ]);
    expect(g3!.stoppedAt).toHaveLength(1); // untouched
    expect(free1!.stoppedAt).toHaveLength(1);
  });

  it('a note in its release is cut from its current level; one that already ended is left alone', async () => {
    const { ctx, out } = await readyOutput();
    out.scheduleNote({ string: 1, midi: 45, startTime: 0, duration: 0.2, gain: 0.5 });
    out.scheduleNote({ string: 1, midi: 47, startTime: 0.2 + SAMPLE_RELEASE_SEC / 2, duration: 0.2, gain: 0.5 });
    const set = ctx.gains[0]!.gain.events.filter((e) => e.type === 'set').at(-1)!;
    expect(set.value).toBeCloseTo((0.5 * TINY.makeupGain) / 2, 9);
    expect(ctx.sources[0]!.stoppedAt.at(-1)).toBeCloseTo(0.2 + SAMPLE_RELEASE_SEC / 2 + STRING_DAMP_SEC, 9);
    out.scheduleNote({ string: 0, midi: 40, startTime: 0, duration: 0.2, gain: 0.3 });
    out.scheduleNote({ string: 0, midi: 43, startTime: 1, duration: 0.2, gain: 0.3 });
    expect(ctx.sources[2]!.stoppedAt).toHaveLength(1);
  });

  it('spreads strings subtly in stereo, low E left of high E', async () => {
    const { ctx, out, dest } = await readyOutput();
    out.scheduleNote({ string: 0, midi: 40, startTime: 0, duration: 1, gain: 0.3 });
    out.scheduleNote({ string: 5, midi: 64, startTime: 0, duration: 1, gain: 0.3 });
    out.scheduleNote({ string: 0, midi: 41, startTime: 1, duration: 1, gain: 0.3 });
    out.scheduleNote({ string: -1, midi: 60, startTime: 0, duration: 1, gain: 0.3 });
    expect(ctx.panners.map((p) => p.pan.value)).toEqual([STRING_PAN[0], STRING_PAN[5]]);
    expect(ctx.panners.every((p) => p.connections.includes(dest))).toBe(true);
    expect(ctx.gains[0]!.connections).toContain(ctx.panners[0]);
    expect(ctx.gains[3]!.connections).toContain(dest); // free note: centre
    expect(Math.max(...STRING_PAN.map(Math.abs))).toBeLessThanOrEqual(0.25);
  });
});

describe('AudioEngine with samples', () => {
  it('loads lazily after unlock and plays the synth until every sample is decoded', async () => {
    const { bank, fetched } = makeBank();
    const { engine, ctx, advance } = makeEngine(bank);
    expect(engine.voice).toBe('synth');
    expect(fetched).toEqual([]);
    await engine.unlock();
    expect(fetched).toHaveLength(2);
    expect(engine.voice).toBe('loading');
    void engine.playNote(64); // before decode completes → synth buffer, rate 1
    advance(0.2);
    expect(ctx.noteSources[0]!.playbackRate.value).toBe(1);
    expect(ctx.noteSources[0]!.buffer!.length).toBe(2 * SR); // the PluckCache buffer
    expect(await engine.whenVoiceReady()).toBe(true);
    expect(engine.voice).toBe('sampled');
    void engine.playNote(66);
    advance(0.2);
    const src = ctx.noteSources.at(-1)!;
    expect(src.buffer).toBe(bank.voiceFor(66)!.buffer);
    expect(src.playbackRate.value).toBeCloseTo(bank.voiceFor(66)!.rate, 12);
    engine.stop();
  });

  it('falls back to the synth when the samples cannot load', async () => {
    const { bank } = makeBank({ fail: true });
    const { engine, ctx, advance } = makeEngine(bank);
    await engine.unlock();
    expect(await engine.whenVoiceReady()).toBe(false);
    expect(engine.voice).toBe('failed');
    let done = false;
    const p = engine.playVoicing(EM).then(() => (done = true));
    advance(0.3);
    expect(ctx.noteSources).toHaveLength(6);
    expect(ctx.noteSources.every((s) => s.playbackRate.value === 1)).toBe(true);
    advance(2);
    await p;
    expect(done).toBe(true);
  });

  it('samples: null keeps the synth and never fetches', async () => {
    const { engine } = makeEngine(null);
    await engine.unlock();
    expect(engine.voice).toBe('synth');
    expect(await engine.whenVoiceReady()).toBe(false);
  });

  describe('sampled playback', () => {
    async function sampledRig() {
      const { bank } = makeBank();
      const rig = makeEngine(bank);
      await rig.engine.unlock();
      await rig.engine.whenVoiceReady();
      return rig;
    }

    it('never sounds muted strings', async () => {
      const { engine, ctx, advance } = await sampledRig();
      void engine.playVoicing(D); // xx0232
      advance(0.4);
      expect(ctx.noteSources).toHaveLength(4);
      void engine.playString(C, 0); // muted string → nothing
      advance(0.4);
      expect(ctx.noteSources).toHaveLength(4);
      engine.stop();
    });

    it('strums with the planned per-string spread, low → high down and high → low up', async () => {
      const { engine, ctx, advance } = await sampledRig();
      void engine.playVoicing(EM);
      advance(0.4);
      const down = ctx.noteSources.map((s) => s.startedAt!);
      for (let i = 1; i < 6; i++) expect(down[i]! - down[i - 1]!).toBeCloseTo(DEFAULT_STAGGER, 9);
      void engine.playVoicing(C, { direction: 'up', stagger: 0.02 });
      advance(0.4);
      const up = ctx.noteSources.slice(6);
      expect(up).toHaveLength(5);
      for (let i = 1; i < 5; i++) expect(up[i]!.startedAt! - up[i - 1]!.startedAt!).toBeCloseTo(0.02, 9);
      // Up-strum reaches the high E (a 64 root, rate ≈ 1) first and the C3 (lower root) last.
      expect(up[0]!.buffer).toBe(ctx.noteSources[5]!.buffer);
      engine.stop();
    });

    it('A/B compare keeps equal summed energy with velocities applied', async () => {
      const { engine, ctx, advance } = await sampledRig();
      void engine.compare(D, EM);
      advance(4.5);
      const levels = ctx.gains.slice(1).map((g) => g.gain.events.find((e) => e.type === 'set')!.value);
      expect(levels).toHaveLength(10);
      const energy = (xs: number[]) => xs.reduce((s, x) => s + x * x, 0);
      expect(energy(levels.slice(0, 4))).toBeCloseTo(energy(levels.slice(4)), 12);
      expect(new Set(levels.slice(4)).size).toBeGreaterThan(1); // strings are not all struck alike
    });

    it('stop() silences every sampled note within the stop ramp', async () => {
      const { engine, ctx, advance } = await sampledRig();
      const p = engine.playVoicing(EM);
      advance(0.3);
      engine.stop();
      await p;
      const now = ctx.currentTime;
      for (const s of ctx.noteSources) expect(s.stoppedAt.at(-1)!).toBeLessThanOrEqual(now + STOP_RAMP_SEC + 1e-9);
      expect(engine.getSnapshot().playing).toBe(false);
    });

    it('a progression chord change damps the old pitch on a shared string (Em → D on the D string)', async () => {
      const { engine, ctx, advance } = await sampledRig();
      void engine.playProgression([EM, D], { tempo: 120, beatsPerEntry: [1, 1] });
      advance(1.2);
      const e3 = ctx.noteSources[2]!; // Em, string 2: E3
      const d3 = ctx.noteSources[6]!; // D's first note: D3, also on string 2
      expect(e3.buffer).not.toBe(null);
      // The scheduler ends E3 where D3 begins; the output then cuts E3's release short, so the two
      // pitches overlap on the string for at most STRING_DAMP_SEC.
      expect(e3.stoppedAt.at(-1)!).toBeCloseTo(d3.startedAt! + STRING_DAMP_SEC, 9);
      engine.stop();
    });
  });
});
