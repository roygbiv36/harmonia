import { afterEach, describe, expect, it, vi } from 'vitest';
import { requireVoicing } from '../../catalog';
import { MIC_CONSTRAINTS } from '../mic/micAdapter';
import { AudioCapture, WORKLET_SOURCE, type CaptureDeps } from './capture';
import { createListener } from './listener';
import { renderStrum } from './testing';
import type { ListenEvent } from './types';

const SR = 48000;

class FakeTrack extends EventTarget {
  stop = vi.fn();
}

function fakeStream(n = 1) {
  const tracks = Array.from({ length: n }, () => new FakeTrack());
  return { stream: { getTracks: () => tracks } as unknown as MediaStream, tracks };
}

/** Minimal AudioContext fake. `signal` feeds the analyser path; `time` drives currentTime. */
function fakeContext(signal: (t: number) => number = () => 0) {
  const nodes: Array<{ connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const node = <T extends object>(extra: T) => {
    const n = { connect: vi.fn(), disconnect: vi.fn(), ...extra };
    nodes.push(n);
    return n;
  };
  const listeners = new Map<string, () => void>();
  const ctx = {
    state: 'suspended' as string,
    sampleRate: SR,
    currentTime: 0,
    destination: {},
    createMediaStreamSource: vi.fn(() => node({})),
    createGain: vi.fn(() => node({ gain: { value: 1 } })),
    createAnalyser: vi.fn(() =>
      node({
        fftSize: 2048,
        smoothingTimeConstant: 0.8,
        getFloatTimeDomainData(buf: Float32Array) {
          const end = Math.round(ctx.currentTime * SR);
          for (let i = 0; i < buf.length; i++) buf[i] = signal((end - buf.length + i) / SR);
        },
      }),
    ),
    resume: vi.fn(() => {
      ctx.state = 'running';
      return Promise.resolve();
    }),
    close: vi.fn(() => {
      ctx.state = 'closed';
      return Promise.resolve();
    }),
    addEventListener: vi.fn((t: string, fn: () => void) => listeners.set(t, fn)),
    removeEventListener: vi.fn(),
    getOutputTimestamp: () => ({ contextTime: ctx.currentTime, performanceTime: 1000 + ctx.currentTime * 1000 }),
  };
  return { ctx, nodes, listeners, context: ctx as unknown as AudioContext };
}

function fakeTimers() {
  let fn: (() => void) | null = null;
  return {
    setInterval: vi.fn((f: () => void) => {
      fn = f;
      return 1;
    }),
    clearInterval: vi.fn(() => {
      fn = null;
    }),
    tick: () => fn?.(),
    get running() {
      return fn !== null;
    },
  };
}

function setup(o: { signal?: (t: number) => number; deps?: Partial<CaptureDeps> } = {}) {
  const { stream, tracks } = fakeStream();
  const fc = fakeContext(o.signal);
  const timers = fakeTimers();
  const getUserMedia = vi.fn((_c: MediaStreamConstraints) => Promise.resolve(stream));
  const createContext = vi.fn(() => fc.context);
  const deps: CaptureDeps = {
    getUserMedia,
    createContext,
    path: 'analyser',
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    isSecureContext: () => true,
    ...o.deps,
  };
  return { deps, getUserMedia, createContext, tracks, fc, timers };
}

function domError(name: string): Error {
  const e = new Error(name);
  e.name = name;
  return e;
}

function setVisibility(v: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
  setVisibility('visible');
  vi.unstubAllGlobals();
});

describe('AudioCapture lifecycle', () => {
  it('does nothing until start(): no getUserMedia, no AudioContext', () => {
    const s = setup();
    new AudioCapture(s.deps);
    createListener({ onEvent: () => undefined, deps: s.deps });
    expect(s.getUserMedia).not.toHaveBeenCalled();
    expect(s.createContext).not.toHaveBeenCalled();
  });

  it('requests raw audio (no echo cancellation, noise suppression or AGC) and resumes the context inside start()', async () => {
    const s = setup();
    const cap = new AudioCapture(s.deps);
    const p = cap.start(() => undefined);
    // Synchronously (still inside the gesture): context created and resumed before the prompt resolves.
    expect(s.createContext).toHaveBeenCalledTimes(1);
    expect(s.fc.ctx.resume).toHaveBeenCalledTimes(1);
    expect(await p).toBe('granted');
    expect(s.getUserMedia).toHaveBeenCalledWith(MIC_CONSTRAINTS);
    cap.stop();
  });

  it('denied permission → "denied", context closed, nothing left running', async () => {
    const s = setup({ deps: { getUserMedia: vi.fn(() => Promise.reject(domError('NotAllowedError'))) } });
    const cap = new AudioCapture(s.deps);
    expect(await cap.start(() => undefined)).toBe('denied');
    expect(cap.isActive).toBe(false);
    expect(s.fc.ctx.close).toHaveBeenCalled();
  });

  it('no device → "unavailable"; insecure page → "insecure-context"', async () => {
    const s = setup({ deps: { getUserMedia: vi.fn(() => Promise.reject(domError('NotFoundError'))) } });
    expect(await new AudioCapture(s.deps).start(() => undefined)).toBe('unavailable');
    const t = setup({ deps: { isSecureContext: () => false } });
    expect(await new AudioCapture(t.deps).start(() => undefined)).toBe('insecure-context');
    expect(t.getUserMedia).not.toHaveBeenCalled();
  });

  it('stop() releases tracks, nodes, timer and context', async () => {
    const s = setup();
    const cap = new AudioCapture(s.deps);
    await cap.start(() => undefined);
    expect(s.timers.running).toBe(true);
    cap.stop();
    expect(s.tracks[0]!.stop).toHaveBeenCalled();
    expect(s.fc.ctx.close).toHaveBeenCalled();
    expect(s.timers.running).toBe(false);
    for (const n of s.fc.nodes) expect(n.disconnect).toHaveBeenCalled();
    expect(cap.isActive).toBe(false);
  });

  it('stops when the page becomes hidden', async () => {
    const s = setup();
    const cap = new AudioCapture(s.deps);
    const onStopped = vi.fn();
    await cap.start(() => undefined, { onStopped });
    setVisibility('hidden');
    expect(onStopped).toHaveBeenCalledWith('hidden');
    expect(s.tracks[0]!.stop).toHaveBeenCalled();
    expect(cap.isActive).toBe(false);
  });

  it('stops when the input track ends', async () => {
    const s = setup();
    const cap = new AudioCapture(s.deps);
    const onStopped = vi.fn();
    await cap.start(() => undefined, { onStopped });
    s.tracks[0]!.dispatchEvent(new Event('ended'));
    expect(onStopped).toHaveBeenCalledWith('track-ended');
  });

  it('stop() during the permission prompt releases the stream as soon as it arrives', async () => {
    const { stream, tracks } = fakeStream();
    let resolve!: (s: MediaStream) => void;
    const s = setup({ deps: { getUserMedia: vi.fn(() => new Promise<MediaStream>((r) => (resolve = r))) } });
    const cap = new AudioCapture(s.deps);
    const p = cap.start(() => undefined);
    cap.stop();
    resolve(stream);
    expect(await p).toBe('unavailable');
    expect(tracks[0]!.stop).toHaveBeenCalled();
  });

  it('analyser fallback delivers contiguous, timestamped blocks', async () => {
    const s = setup({ signal: (t) => Math.sin(2 * Math.PI * 110 * t) });
    const cap = new AudioCapture(s.deps);
    const blocks: Array<{ n: number; t: number }> = [];
    await cap.start((b, t) => blocks.push({ n: b.length, t }));
    for (let i = 1; i <= 5; i++) {
      s.fc.ctx.currentTime = i * 0.02;
      s.timers.tick();
    }
    cap.stop();
    expect(blocks.length).toBe(5);
    for (let i = 1; i < blocks.length; i++) {
      expect(blocks[i]!.t).toBeCloseTo(blocks[i - 1]!.t + blocks[i - 1]!.n / SR, 9);
    }
    expect(cap.path).toBeNull();
  });

  it('uses an inline AudioWorklet module (Blob URL, revoked) when available', async () => {
    const ports: Array<{ onmessage: ((e: MessageEvent) => void) | null; postMessage: ReturnType<typeof vi.fn> }> = [];
    class FakeWorkletNode {
      port = { onmessage: null as ((e: MessageEvent) => void) | null, postMessage: vi.fn() };
      connect = vi.fn();
      disconnect = vi.fn();
      constructor() {
        ports.push(this.port);
      }
    }
    vi.stubGlobal('AudioWorkletNode', FakeWorkletNode);
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:worklet');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const s = setup({ deps: { path: undefined } });
    const addModule = vi.fn(() => Promise.resolve());
    (s.fc.ctx as unknown as { audioWorklet: unknown }).audioWorklet = { addModule };
    const cap = new AudioCapture(s.deps);
    const got: number[] = [];
    expect(await cap.start((_b, t) => got.push(t))).toBe('granted');
    expect(cap.path).toBe('worklet');
    expect(addModule).toHaveBeenCalledWith('blob:worklet');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:worklet');
    ports[0]!.onmessage!({ data: { frame: 48000, samples: new Float32Array(1024) } } as MessageEvent);
    expect(got).toEqual([1]);
    cap.stop();
    expect(ports[0]!.postMessage).toHaveBeenCalledWith('stop');
    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
  });

  it('falls back to the analyser when the worklet module cannot load', async () => {
    vi.stubGlobal('AudioWorkletNode', class {});
    const s = setup({ deps: { path: undefined } });
    (s.fc.ctx as unknown as { audioWorklet: unknown }).audioWorklet = { addModule: vi.fn(() => Promise.reject(new Error('blocked'))) };
    const cap = new AudioCapture(s.deps);
    expect(await cap.start(() => undefined)).toBe('granted');
    expect(cap.path).toBe('analyser');
    cap.stop();
  });

  it('worklet source posts mono blocks stamped with currentFrame and transfers them', () => {
    expect(WORKLET_SOURCE).toContain("registerProcessor('harmonia-listen-tap'");
    expect(WORKLET_SOURCE).toContain('currentFrame');
    expect(WORKLET_SOURCE).toContain('[this.buf.buffer]');
  });
});

describe('createListener', () => {
  it('denied → error event with the manual-fallback reason', async () => {
    const s = setup({ deps: { getUserMedia: vi.fn(() => Promise.reject(domError('NotAllowedError'))) } });
    const events: ListenEvent[] = [];
    const l = createListener({ onEvent: (e) => events.push(e), deps: s.deps });
    expect(await l.start()).toBe('denied');
    expect(events).toEqual([{ type: 'error', reason: 'denied' }]);
    expect(l.active).toBe(false);
  });

  it('hidden page → error event "hidden" and the microphone is released', async () => {
    const s = setup();
    const events: ListenEvent[] = [];
    const l = createListener({ onEvent: (e) => events.push(e), deps: s.deps });
    await l.start();
    setVisibility('hidden');
    expect(events).toContainEqual({ type: 'error', reason: 'hidden' });
    expect(s.tracks[0]!.stop).toHaveBeenCalled();
  });

  it('end to end through the analyser path: a strum yields onset + chord events', async () => {
    const f = renderStrum(requireVoicing('em-open').frets, { start: 0.3, durationSec: 1.2 });
    const s = setup({ signal: (t) => f.samples[Math.round(t * SR)] ?? 0 });
    const events: ListenEvent[] = [];
    const l = createListener({ onEvent: (e) => events.push(e), deps: s.deps });
    l.setExpectation('em-open');
    expect(await l.start()).toBe('granted');
    for (let ms = 20; ms <= 1100; ms += 20) {
      s.fc.ctx.currentTime = ms / 1000;
      s.timers.tick();
    }
    expect(events.filter((e) => e.type === 'onset')).toHaveLength(1);
    const chord = events.find((e) => e.type === 'chord');
    expect(chord && chord.type === 'chord' && chord.verdict).toBe('match');
    expect(l.toPerformanceTime(0.5)).toBeCloseTo(1500, 6);
    l.stop();
    expect(l.active).toBe(false);
  });

  it('muteFor() hides the app’s own playback from the listener', async () => {
    const f = renderStrum(requireVoicing('em-open').frets, { start: 0.3, durationSec: 1.2 });
    const s = setup({ signal: (t) => f.samples[Math.round(t * SR)] ?? 0 });
    const events: ListenEvent[] = [];
    const l = createListener({ onEvent: (e) => events.push(e), deps: s.deps });
    await l.start();
    s.fc.ctx.currentTime = 0.02;
    s.timers.tick();
    l.muteFor(1.2);
    for (let ms = 40; ms <= 1100; ms += 20) {
      s.fc.ctx.currentTime = ms / 1000;
      s.timers.tick();
    }
    expect(events.filter((e) => e.type === 'onset' || e.type === 'chord')).toHaveLength(0);
    l.stop();
  });
});

/**
 * An in-process stand-in for a dedicated Worker: messages go to the real coreWorker module's onmessage (loaded with a
 * fake `self`), replies come back synchronously, structured-cloned like postMessage would.
 */
async function fakeCoreWorker(opts: { failOn?: CoreCommandType } = {}) {
  const scope: { onmessage: ((e: MessageEvent) => void) | null; postMessage: (m: unknown) => void } = {
    onmessage: null,
    postMessage: () => undefined,
  };
  vi.stubGlobal('self', scope);
  vi.resetModules();
  await import('./coreWorker');
  vi.unstubAllGlobals();
  const sent: string[] = [];
  const worker = {
    onmessage: null as ((e: MessageEvent) => void) | null,
    onerror: null as ((e: ErrorEvent) => void) | null,
    onmessageerror: null as (() => void) | null,
    terminated: false,
    postMessage(m: { type: CoreCommandType }) {
      sent.push(m.type);
      if (m.type === opts.failOn) {
        worker.onerror?.({ preventDefault: () => undefined } as unknown as ErrorEvent);
        return;
      }
      scope.onmessage?.({ data: structuredClone(m) } as MessageEvent);
    },
    terminate() {
      worker.terminated = true;
    },
  };
  scope.postMessage = (m) => worker.onmessage?.({ data: structuredClone(m) } as MessageEvent);
  return { worker, sent, make: () => worker as unknown as Worker };
}
type CoreCommandType = import('./coreProtocol').CoreCommand['type'];

describe('ListenerCore in a Worker (L2 measured main-thread cost)', () => {
  it('runs the core in the worker: same events, settings replayed at init, terminated on stop', async () => {
    const fw = await fakeCoreWorker();
    const f = renderStrum(requireVoicing('em-open').frets, { start: 0.3, durationSec: 1.2 });
    const s = setup({ signal: (t) => f.samples[Math.round(t * SR)] ?? 0 });
    const events: ListenEvent[] = [];
    const l = createListener({ onEvent: (e) => events.push(e), deps: s.deps, worker: fw.make });
    l.setExpectation('em-open');
    l.setCandidates(['em-open', 'em7-open']);
    expect(await l.start()).toBe('granted');
    for (let ms = 20; ms <= 1100; ms += 20) {
      s.fc.ctx.currentTime = ms / 1000;
      s.timers.tick();
    }
    expect(fw.sent.slice(0, 5)).toEqual(['init', 'expectation', 'candidates', 'muted', 'tuner']);
    expect(fw.sent).toContain('push');
    const chord = events.find((e) => e.type === 'chord');
    expect(chord && chord.type === 'chord' && chord.verdict).toBe('match');
    l.stop();
    expect(fw.worker.terminated).toBe(true);
  });

  it('a worker failure falls back to the main thread without losing the session', async () => {
    const fw = await fakeCoreWorker({ failOn: 'push' });
    const f = renderStrum(requireVoicing('em-open').frets, { start: 0.3, durationSec: 1.2 });
    const s = setup({ signal: (t) => f.samples[Math.round(t * SR)] ?? 0 });
    const events: ListenEvent[] = [];
    const l = createListener({ onEvent: (e) => events.push(e), deps: s.deps, worker: fw.make });
    l.setExpectation('em-open');
    await l.start();
    for (let ms = 20; ms <= 1100; ms += 20) {
      s.fc.ctx.currentTime = ms / 1000;
      s.timers.tick();
    }
    expect(fw.worker.terminated).toBe(true);
    const chord = events.find((e) => e.type === 'chord');
    expect(chord && chord.type === 'chord' && chord.verdict).toBe('match');
    expect(events.some((e) => e.type === 'error')).toBe(false);
    l.stop();
  });

  it('a worker that cannot be constructed means in-thread analysis', async () => {
    const f = renderStrum(requireVoicing('em-open').frets, { start: 0.3, durationSec: 1.2 });
    const s = setup({ signal: (t) => f.samples[Math.round(t * SR)] ?? 0 });
    const events: ListenEvent[] = [];
    const l = createListener({
      onEvent: (e) => events.push(e),
      deps: s.deps,
      worker: () => {
        throw new Error('no workers here');
      },
    });
    l.setExpectation('em-open');
    await l.start();
    for (let ms = 20; ms <= 1100; ms += 20) {
      s.fc.ctx.currentTime = ms / 1000;
      s.timers.tick();
    }
    expect(events.some((e) => e.type === 'chord')).toBe(true);
    l.stop();
  });
});
