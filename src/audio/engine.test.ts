import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Fret, SixTuple } from '../domain/types';
import { AudioEngine, DEFAULT_VOLUME, LIMITER_SETTINGS, STOP_RAMP_SEC, WebAudioOutput, type EngineSnapshot } from './engine';
import { FakeTimers } from './fakes';
import { getAudioEngine, resetAudioEngineForTests } from './index';
import { PluckCache } from './synth';
import type { BeatEvent } from './types';

const v = (frets: SixTuple<Fret>) => ({ frets, tuningId: 'standard' });
const EM = v([0, 2, 2, 0, 0, 0]);
const C = v([null, 3, 2, 0, 1, 0]);
const D = v([null, null, 0, 2, 3, 2]);

// ------------------------------------------------------------------------------------------------
// Minimal fake Web Audio graph
// ------------------------------------------------------------------------------------------------

class FakeParam {
  value: number;
  events: { type: string; value: number; time: number }[] = [];
  constructor(v = 1) {
    this.value = v;
  }
  setValueAtTime(value: number, time: number) {
    this.events.push({ type: 'set', value, time });
    return this;
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push({ type: 'ramp', value, time });
    return this;
  }
  setTargetAtTime(value: number, time: number) {
    this.events.push({ type: 'target', value, time });
    this.value = value;
    return this;
  }
  cancelScheduledValues(time: number) {
    this.events.push({ type: 'cancel', value: 0, time });
    return this;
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

class FakeCompressor extends FakeNode {
  threshold = new FakeParam(-24);
  knee = new FakeParam(30);
  ratio = new FakeParam(12);
  attack = new FakeParam(0.003);
  release = new FakeParam(0.25);
}

class FakeBuffer {
  private readonly data: Float32Array;
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.data = new Float32Array(length);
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

class FakeAudioContext {
  currentTime = 0;
  sampleRate = 8000;
  state: string = 'suspended';
  destination = new FakeNode();
  sources: FakeSource[] = [];
  gains: FakeGain[] = [];
  compressors: FakeCompressor[] = [];
  listeners = new Map<string, Set<() => void>>();
  resumeCalls = 0;
  closed = false;
  allowResume = true;

  createGain() {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createDynamicsCompressor() {
    const c = new FakeCompressor();
    this.compressors.push(c);
    return c;
  }
  createBufferSource() {
    const s = new FakeSource();
    this.sources.push(s);
    return s;
  }
  createBuffer(ch: number, len: number, sr: number) {
    return new FakeBuffer(ch, len, sr);
  }
  async resume() {
    this.resumeCalls++;
    if (this.allowResume) this.setState('running');
  }
  async close() {
    this.closed = true;
    this.state = 'closed';
  }
  addEventListener(type: string, fn: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: () => void) {
    this.listeners.get(type)?.delete(fn);
  }
  setState(s: string) {
    this.state = s;
    for (const fn of this.listeners.get('statechange') ?? []) fn();
  }
  /** Note sources (excluding the 1-sample unlock primer). */
  get noteSources() {
    return this.sources.filter((s) => (s.buffer?.length ?? 0) > 1);
  }
}

class FakeDocument {
  hidden = false;
  private fns = new Set<() => void>();
  addEventListener(_t: string, fn: () => void) {
    this.fns.add(fn);
  }
  removeEventListener(_t: string, fn: () => void) {
    this.fns.delete(fn);
  }
  setHidden(h: boolean) {
    this.hidden = h;
    for (const fn of [...this.fns]) fn();
  }
  get listenerCount() {
    return this.fns.size;
  }
}

// Small cached buffers keep the tests fast.
const sharedCache = new PluckCache({ durationSec: 2 });

function makeEngine(opts: { ctx?: FakeAudioContext | null } = {}) {
  const ctx = opts.ctx === undefined ? new FakeAudioContext() : opts.ctx;
  const timers = new FakeTimers();
  const doc = new FakeDocument();
  let created = 0;
  const engine = new AudioEngine({
    createContext: () => {
      created++;
      return ctx as unknown as AudioContext | null;
    },
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    document: doc as unknown as Document,
    cache: sharedCache,
  });
  const advance = (seconds: number, step = 0.025) => {
    const steps = Math.round(seconds / step);
    for (let i = 0; i < steps; i++) {
      if (ctx) ctx.currentTime += step;
      timers.fire();
    }
  };
  return { engine, ctx: ctx as FakeAudioContext, timers, doc, advance, created: () => created };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe('AudioEngine: lifecycle', () => {
  it('does not create an AudioContext at construction; locked until unlock', async () => {
    const { engine, created, ctx } = makeEngine();
    expect(created()).toBe(0);
    expect(engine.status).toBe('locked');
    expect(engine.getSnapshot()).toEqual({
      status: 'locked',
      volume: DEFAULT_VOLUME,
      muted: false,
      playing: false,
      paused: false,
      currentBeat: null,
    });
    await engine.playVoicing(EM); // no-op while locked
    expect(created()).toBe(0);
    expect(await engine.unlock()).toBe('ready');
    expect(created()).toBe(1);
    expect(ctx.resumeCalls).toBe(1);
    expect(engine.status).toBe('ready');
    await engine.unlock();
    expect(created()).toBe(1);
  });

  it('is unsupported when createContext returns null', async () => {
    const { engine } = makeEngine({ ctx: null });
    expect(await engine.unlock()).toBe('unsupported');
    expect(engine.status).toBe('unsupported');
    await expect(engine.playVoicing(EM)).resolves.toBeUndefined();
    expect(engine.currentTime()).toBe(0);
  });

  it('stays locked if the context cannot resume (no gesture)', async () => {
    const ctx = new FakeAudioContext();
    ctx.allowResume = false;
    const { engine } = makeEngine({ ctx });
    expect(await engine.unlock()).toBe('locked');
    ctx.allowResume = true;
    expect(await engine.unlock()).toBe('ready');
  });

  it('builds master gain → limiter → destination with conservative settings', async () => {
    const { engine, ctx } = makeEngine();
    await engine.unlock();
    const master = ctx.gains[0]!;
    const limiter = ctx.compressors[0]!;
    expect(master.gain.value).toBeCloseTo(DEFAULT_VOLUME, 9);
    expect(master.connections).toContain(limiter);
    expect(limiter.connections).toContain(ctx.destination);
    expect(limiter.threshold.value).toBe(LIMITER_SETTINGS.threshold);
    expect(limiter.threshold.value).toBeCloseTo(-6, 9);
    expect(limiter.ratio.value).toBeGreaterThanOrEqual(12);
    expect(limiter.attack.value).toBeLessThanOrEqual(0.005);
  });

  it('notifies subscribers and supports unsubscribe', async () => {
    const { engine } = makeEngine();
    const seen: EngineSnapshot[] = [];
    const off = engine.subscribe((s) => seen.push(s));
    await engine.unlock();
    expect(seen.at(-1)!.status).toBe('ready');
    engine.setVolume(0.3);
    expect(seen.at(-1)!.volume).toBe(0.3);
    const snap = engine.getSnapshot();
    engine.setVolume(0.3); // no change → no notification, same snapshot
    expect(engine.getSnapshot()).toBe(snap);
    off();
    const count = seen.length;
    engine.setMuted(true);
    expect(seen).toHaveLength(count);
  });
});

describe('AudioEngine: playback', () => {
  let rig: ReturnType<typeof makeEngine>;
  beforeEach(async () => {
    rig = makeEngine();
    await rig.engine.unlock();
  });

  it('plays a voicing strum with one source per sounding string, low → high', async () => {
    const { engine, ctx, advance } = rig;
    let done = false;
    const p = engine.playVoicing(C).then(() => (done = true));
    expect(engine.status).toBe('playing');
    advance(0.3);
    expect(ctx.noteSources).toHaveLength(5);
    const starts = ctx.noteSources.map((s) => s.startedAt!);
    for (let i = 1; i < starts.length; i++) expect(starts[i]!).toBeGreaterThan(starts[i - 1]!);
    advance(2);
    await p;
    expect(done).toBe(true);
    expect(engine.status).toBe('ready');
  });

  it('playString plays one note; muted string plays nothing', async () => {
    const { engine, ctx, advance } = rig;
    void engine.playString(D, 3);
    advance(0.2);
    expect(ctx.noteSources).toHaveLength(1);
    await engine.playString(D, 0); // muted → resolves immediately (and stops the previous note)
    advance(0.2);
    expect(ctx.noteSources).toHaveLength(1);
  });

  it('muted schedules nothing', async () => {
    const { engine, ctx, advance } = rig;
    engine.setMuted(true);
    await engine.playVoicing(EM);
    await engine.compare(EM, D);
    await engine.playNote(60);
    const prog = engine.playProgression([EM, C], { tempo: 160 });
    advance(4);
    await prog;
    expect(ctx.noteSources).toHaveLength(0);
    expect(engine.getSnapshot().muted).toBe(true);
  });

  it('muting mid-progression cancels sounding notes and schedules no more; beats continue', async () => {
    const { engine, ctx, advance } = rig;
    const beats: BeatEvent[] = [];
    void engine.playProgression([EM, C], { tempo: 80 }, { onBeat: (b) => beats.push(b) });
    advance(0.5);
    const n = ctx.noteSources.length;
    expect(n).toBe(6);
    engine.setMuted(true);
    for (const s of ctx.noteSources) expect(s.stoppedAt.length).toBeGreaterThanOrEqual(2); // stop() re-issued
    advance(4);
    expect(ctx.noteSources).toHaveLength(n);
    expect(beats.length).toBeGreaterThan(4);
  });

  it('stop cancels every scheduled note with a short ramp and resolves the pending promise', async () => {
    const { engine, ctx, advance, timers } = rig;
    let resolved = false;
    const p = engine.playProgression([EM, C, D], { tempo: 80, loop: true }).then(() => (resolved = true));
    advance(1.6);
    const now = ctx.currentTime;
    engine.stop();
    await p;
    expect(resolved).toBe(true);
    expect(timers.count).toBe(0);
    expect(engine.getSnapshot().playing).toBe(false);
    // Every source that had not finished got stop(now + ramp).
    const unfinished = ctx.noteSources.filter((s) => s.stoppedAt[0]! > now);
    expect(unfinished.length).toBeGreaterThan(0);
    for (const s of unfinished) expect(s.stoppedAt.at(-1)).toBeCloseTo(now + STOP_RAMP_SEC, 9);
    const count = ctx.noteSources.length;
    advance(5);
    expect(ctx.noteSources).toHaveLength(count);
  });

  it('each play call stops the previous sound first (no pile-up)', async () => {
    const { engine, ctx, advance } = rig;
    let firstDone = false;
    void engine.playVoicing(EM).then(() => (firstDone = true));
    advance(0.3);
    void engine.playVoicing(C);
    await flush();
    expect(firstDone).toBe(true);
    for (const s of ctx.noteSources.slice(0, 6)) expect(s.stoppedAt.at(-1)).toBeCloseTo(ctx.currentTime + STOP_RAMP_SEC, 9);
  });

  it('compare plays both chords with the same note durations', async () => {
    const { engine, ctx, advance } = rig;
    const p = engine.compare(D, EM);
    advance(4.5);
    await p;
    expect(ctx.noteSources).toHaveLength(10);
    const lengths = ctx.noteSources.map((s) => s.stoppedAt[0]! - s.startedAt!);
    for (const l of lengths) expect(l).toBeCloseTo(lengths[0]!, 9);
  });

  it('progression emits beats and the snapshot tracks the current beat', async () => {
    const { engine, advance } = rig;
    const seen: (BeatEvent | null)[] = [];
    engine.subscribe((s) => seen.push(s.currentBeat));
    let ended = false;
    const p = engine.playProgression([EM, C], { tempo: 160 }, { onEnd: () => (ended = true) });
    advance(0.5);
    expect(engine.getSnapshot().currentBeat).toMatchObject({ entryIndex: 0, beat: 1 });
    expect(engine.currentBeat()).toMatchObject({ entryIndex: 0 });
    advance(3);
    await p;
    expect(ended).toBe(true);
    expect(engine.getSnapshot().currentBeat).toBeNull();
    expect(seen.filter(Boolean)).toHaveLength(8);
  });

  it('pause/resume continue a progression', async () => {
    const { engine, ctx, advance } = rig;
    void engine.playProgression([EM, C], { tempo: 80 });
    advance(1);
    engine.pause();
    expect(engine.getSnapshot()).toMatchObject({ playing: false, paused: true, status: 'ready' });
    const n = ctx.noteSources.length;
    advance(5);
    expect(ctx.noteSources).toHaveLength(n);
    await engine.resume();
    expect(engine.getSnapshot()).toMatchObject({ playing: true, paused: false, status: 'playing' });
    advance(3);
    expect(ctx.noteSources.some((s) => (s.buffer?.length ?? 0) > 1 && s.startedAt! > ctx.currentTime - 3)).toBe(true);
    engine.stop();
  });

  it('page hidden pauses a progression and stops auditions; nothing plays in background', async () => {
    const { engine, doc, advance, ctx } = rig;
    void engine.playProgression([EM, C], { tempo: 80 });
    advance(0.5);
    doc.setHidden(true);
    expect(engine.getSnapshot()).toMatchObject({ playing: false, paused: true });
    const n = ctx.noteSources.length;
    advance(3);
    expect(ctx.noteSources).toHaveLength(n);
    doc.setHidden(false);
    expect(engine.getSnapshot().paused).toBe(true); // no auto-resume
    await engine.resume();
    expect(engine.getSnapshot().playing).toBe(true);
    engine.stop();

    let done = false;
    void engine.playVoicing(EM).then(() => (done = true));
    doc.setHidden(true);
    await flush();
    expect(done).toBe(true);
    expect(engine.getSnapshot().playing).toBe(false);
  });

  it('context interruption → suspended; resume() recovers', async () => {
    const { engine, ctx, advance } = rig;
    void engine.playProgression([EM, C], { tempo: 80 });
    advance(0.5);
    ctx.setState('interrupted'); // iOS Safari
    expect(engine.status).toBe('suspended');
    expect(engine.getSnapshot().paused).toBe(true);
    await engine.resume();
    expect(engine.status).toBe('playing');
    ctx.setState('suspended');
    expect(engine.status).toBe('suspended');
    await engine.unlock();
    expect(engine.status).toBe('ready'); // unlock resumes the context; progression stays paused
    expect(engine.getSnapshot().paused).toBe(true);
    engine.stop();
  });

  it('setVolume clamps; mute drives master gain to 0', () => {
    const { engine, ctx } = rig;
    const master = ctx.gains[0]!;
    engine.setVolume(2);
    expect(engine.getSnapshot().volume).toBe(1);
    engine.setVolume(-1);
    expect(engine.getSnapshot().volume).toBe(0);
    engine.setVolume(0.4);
    expect(master.gain.value).toBeCloseTo(0.4, 9);
    engine.setMuted(true);
    expect(master.gain.value).toBe(0);
    engine.setMuted(false);
    expect(master.gain.value).toBeCloseTo(0.4, 9);
  });

  it('dispose stops, closes the context and detaches listeners; can unlock again', async () => {
    const { engine, ctx, doc, advance } = rig;
    void engine.playProgression([EM], { tempo: 80 });
    advance(0.3);
    engine.dispose();
    expect(ctx.closed).toBe(true);
    expect(doc.listenerCount).toBe(0);
    expect(engine.status).toBe('locked');
    expect(engine.getSnapshot().playing).toBe(false);
  });

  it('a context closed externally is replaced on the next unlock', async () => {
    const { engine, ctx, created } = rig;
    ctx.setState('closed');
    expect(engine.status).toBe('locked');
    await engine.unlock();
    expect(created()).toBe(2);
  });
});

describe('WebAudioOutput', () => {
  it('schedules a source with gain envelope; cancel ramps to 0 within ~10 ms', () => {
    const ctx = new FakeAudioContext();
    ctx.currentTime = 1;
    const dest = new FakeNode();
    const out = new WebAudioOutput(ctx as unknown as BaseAudioContext, dest as unknown as AudioNode, sharedCache);
    expect(out.clock.now()).toBe(1);
    const h = out.scheduleNote({ string: 0, midi: 40, startTime: 1.5, duration: 1, gain: 0.3 });
    const src = ctx.sources[0]!;
    const amp = ctx.gains[0]!;
    expect(src.startedAt).toBe(1.5);
    expect(src.stoppedAt[0]).toBeGreaterThan(2.5);
    expect(amp.connections).toContain(dest);
    expect(amp.gain.events[0]).toEqual({ type: 'set', value: 0.3, time: 1.5 });
    ctx.currentTime = 1.2; // before the note starts
    h.cancel();
    expect(src.stoppedAt.at(-1)).toBeCloseTo(1.2 + STOP_RAMP_SEC, 9);
    expect(amp.gain.events.at(-1)).toEqual({ type: 'ramp', value: 0, time: 1.2 + STOP_RAMP_SEC });
    h.cancel(); // idempotent
    expect(src.stoppedAt).toHaveLength(2);
  });

  it('never starts a note in the past and caches buffers per MIDI', () => {
    const ctx = new FakeAudioContext();
    ctx.currentTime = 5;
    const out = new WebAudioOutput(ctx as unknown as BaseAudioContext, new FakeNode() as unknown as AudioNode, sharedCache);
    out.scheduleNote({ string: 0, midi: 40, startTime: 4, duration: 1, gain: 0.3 });
    out.scheduleNote({ string: 0, midi: 40, startTime: 6, duration: 1, gain: 0.3 });
    expect(ctx.sources[0]!.startedAt).toBe(5);
    expect(ctx.sources[0]!.buffer).toBe(ctx.sources[1]!.buffer);
  });
});

describe('getAudioEngine', () => {
  it('is a lazily created singleton that does not create a context', () => {
    resetAudioEngineForTests();
    const a = getAudioEngine();
    expect(getAudioEngine()).toBe(a);
    // jsdom has no AudioContext → unsupported without ever constructing one.
    expect(['locked', 'unsupported']).toContain(a.status);
    resetAudioEngineForTests();
    expect(getAudioEngine()).not.toBe(a);
    resetAudioEngineForTests();
  });
});

// ------------------------------------------------------------------------------------------------
// Adversarial cases added in review
// ------------------------------------------------------------------------------------------------

describe('AudioEngine: construction never touches Web Audio', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetAudioEngineForTests();
  });

  it('getAudioEngine() does not construct an AudioContext even when one is available', async () => {
    let constructed = 0;
    class SpyAudioContext extends FakeAudioContext {
      constructor() {
        super();
        constructed++;
      }
    }
    vi.stubGlobal('AudioContext', SpyAudioContext);
    resetAudioEngineForTests();
    const engine = getAudioEngine();
    expect(constructed).toBe(0);
    expect(engine.status).toBe('locked');
    await engine.playVoicing(EM); // no implicit unlock → still no context
    engine.setVolume(0.5);
    engine.setMuted(true);
    expect(constructed).toBe(0);
    expect(engine.currentTime()).toBe(0);
  });

  it("is 'unsupported' at construction when the platform has no AudioContext", () => {
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', undefined);
    const engine = new AudioEngine({ document: null });
    expect(engine.status).toBe('unsupported');
    expect(engine.getSnapshot().status).toBe('unsupported');
  });
});

describe('AudioEngine: adversarial playback', () => {
  let rig: ReturnType<typeof makeEngine>;
  beforeEach(async () => {
    rig = makeEngine();
    await rig.engine.unlock();
  });

  it('renders every buffer before the first tick so first-use synthesis cannot push notes late', () => {
    const { engine, ctx } = rig;
    const spy = vi.spyOn(ctx, 'createBuffer');
    void engine.playVoicing(v([3, 2, 0, 0, 3, 3])); // G: 43 47 50 55 62 67, nothing cached yet
    // Only the first lookahead window has been scheduled, yet all six pitches are rendered.
    expect(ctx.noteSources.length).toBeLessThan(6);
    expect(spy).toHaveBeenCalledTimes(6);
    engine.stop();
  });

  it('muted: resuming a paused progression re-strikes nothing', async () => {
    const { engine, ctx, advance } = rig;
    void engine.playProgression([EM, C], { tempo: 80 });
    advance(0.5);
    engine.pause();
    engine.setMuted(true);
    const n = ctx.noteSources.length;
    await engine.resume();
    advance(4);
    expect(ctx.noteSources).toHaveLength(n);
    expect(engine.getSnapshot().playing).toBe(true);
    engine.stop();
  });

  it('stop during an A/B comparison cancels B before it sounds', async () => {
    const { engine, ctx, advance, timers } = rig;
    const p = engine.compare(EM, D);
    advance(0.5);
    engine.stop();
    await p;
    const now = ctx.currentTime;
    advance(5);
    expect(ctx.noteSources).toHaveLength(6); // only A's strum ever reached the output
    for (const s of ctx.noteSources) expect(s.stoppedAt.at(-1)!).toBeLessThanOrEqual(now + STOP_RAMP_SEC + 1e-9);
    expect(timers.count).toBe(0);
  });

  it('a pitch the context cannot render is skipped instead of throwing', async () => {
    const { engine, advance } = rig;
    const p = engine.playNote(127); // 12.5 kHz at an 8 kHz sample rate
    advance(2);
    await expect(p).resolves.toBeUndefined();
    expect(engine.getSnapshot().playing).toBe(false);
  });

  it('A/B compare gives both chords equal summed energy at the output', async () => {
    const { engine, ctx, advance } = rig;
    void engine.compare(D, EM);
    advance(4.5);
    const levels = ctx.gains.slice(1).map((g) => g.gain.events.find((e) => e.type === 'set')!.value);
    expect(levels).toHaveLength(10);
    const energy = (xs: number[]) => xs.reduce((s, x) => s + x * x, 0);
    expect(energy(levels.slice(0, 4))).toBeCloseTo(energy(levels.slice(4)), 12);
  });
});

describe('AudioEngine: audible lead (audio-synchronised visuals)', () => {
  it('is 0 before unlock and when nothing is scheduled', async () => {
    const { engine } = makeEngine();
    expect(engine.audibleLead()).toBe(0);
    await engine.unlock();
    expect(engine.audibleLead()).toBe(0);
  });

  it('is the start delay still to run plus the reported output latency, shrinking as the clock advances', async () => {
    const { engine, ctx, advance } = makeEngine();
    await engine.unlock();
    (ctx as unknown as { outputLatency: number }).outputLatency = 0.03;
    void engine.playVoicing(EM);
    expect(engine.audibleLead()).toBeCloseTo(0.05 + 0.03, 9); // DEFAULT_START_DELAY + latency
    advance(0.025);
    expect(engine.audibleLead()).toBeCloseTo(0.025 + 0.03, 9);
    advance(0.1);
    expect(engine.audibleLead()).toBeCloseTo(0.03, 9); // already sounding: only latency remains
    engine.stop();
    expect(engine.audibleLead()).toBe(0);
  });

  it('falls back to baseLatency and ignores absurd latency values', async () => {
    const { engine, ctx } = makeEngine();
    await engine.unlock();
    (ctx as unknown as { baseLatency: number }).baseLatency = 0.01;
    void engine.playVoicing(EM);
    expect(engine.audibleLead()).toBeCloseTo(0.06, 9);
    (ctx as unknown as { outputLatency: number }).outputLatency = 9;
    expect(engine.audibleLead()).toBeCloseTo(0.55, 9); // capped at 0.5 s
  });
});
