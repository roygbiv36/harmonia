import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PitchEstimate } from '../../practice/types';
import { classifyMicError, MIC_CONSTRAINTS, MicAdapter, type MicAdapterDeps } from './micAdapter';

const SAMPLE_RATE = 48000;

class FakeTrack extends EventTarget {
  stopped = false;
  stop = vi.fn(() => {
    this.stopped = true;
  });
}

function fakeStream(trackCount = 2): { stream: MediaStream; tracks: FakeTrack[] } {
  const tracks = Array.from({ length: trackCount }, () => new FakeTrack());
  const stream = { getTracks: () => tracks } as unknown as MediaStream;
  return { stream, tracks };
}

function fakeContext(signal: (i: number) => number = (i) => 0.4 * Math.sin((2 * Math.PI * 110 * i) / SAMPLE_RATE)) {
  const analyser = {
    fftSize: 0,
    getFloatTimeDomainData: vi.fn((buf: Float32Array) => {
      for (let i = 0; i < buf.length; i++) buf[i] = signal(i);
    }),
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  const ctx = {
    state: 'running' as AudioContextState,
    sampleRate: SAMPLE_RATE,
    createMediaStreamSource: vi.fn(() => source),
    createAnalyser: vi.fn(() => analyser),
    resume: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => {
      ctx.state = 'closed';
      return Promise.resolve();
    }),
  };
  return { ctx, analyser, source, context: ctx as unknown as AudioContext };
}

/** Manual frame scheduler so tests control exactly when analysis frames run. */
function fakeFrames() {
  let next = 1;
  const queue = new Map<number, () => void>();
  return {
    requestFrame: vi.fn((cb: () => void) => {
      const h = next++;
      queue.set(h, cb);
      return h;
    }),
    cancelFrame: vi.fn((h: number) => {
      queue.delete(h);
    }),
    /** Run all currently queued frames once. */
    flush() {
      const cbs = [...queue.values()];
      queue.clear();
      cbs.forEach((cb) => cb());
    },
    get pending() {
      return queue.size;
    },
  };
}

function setup(overrides: Partial<MicAdapterDeps> = {}) {
  const { stream, tracks } = fakeStream();
  const context = fakeContext();
  const frames = fakeFrames();
  let t = 0;
  const getUserMedia = vi.fn((_c: MediaStreamConstraints) => Promise.resolve(stream));
  const createContext = vi.fn(() => context.context);
  const deps: MicAdapterDeps = {
    getUserMedia,
    createContext,
    requestFrame: frames.requestFrame,
    cancelFrame: frames.cancelFrame,
    now: () => (t += 16),
    ...overrides,
  };
  const adapter = new MicAdapter(deps);
  return { adapter, deps, getUserMedia, createContext, stream, tracks, context, frames };
}

function domError(name: string): Error {
  const e = new Error(name);
  e.name = name;
  return e;
}

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
});

describe('MicAdapter — permission', () => {
  it('does not call getUserMedia (or create a context) until start()', async () => {
    const { adapter, getUserMedia, createContext } = setup();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(createContext).not.toHaveBeenCalled();
    expect(adapter.isActive).toBe(false);
    await adapter.start(() => undefined);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('does not touch navigator.mediaDevices at construction with default deps', () => {
    const spy = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: spy } });
    try {
      const adapter = new MicAdapter();
      expect(adapter.isActive).toBe(false);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    }
  });

  it('requests raw audio with browser voice processing disabled', async () => {
    const { adapter, getUserMedia } = setup();
    await adapter.start(() => undefined);
    const constraints = getUserMedia.mock.calls[0]![0];
    expect(constraints).toBe(MIC_CONSTRAINTS);
    expect(constraints.audio).toEqual({ echoCancellation: false, noiseSuppression: false, autoGainControl: false });
    expect(constraints.video).toBe(false);
  });

  it.each(['NotAllowedError', 'SecurityError'])('%s → denied', async (name) => {
    const { adapter, createContext } = setup({ getUserMedia: () => Promise.reject(domError(name)) });
    await expect(adapter.start(() => undefined)).resolves.toBe('denied');
    expect(adapter.isActive).toBe(false);
    expect(createContext).not.toHaveBeenCalled();
  });

  it.each(['NotFoundError', 'NotReadableError', 'OverconstrainedError', 'AbortError', 'TypeError'])(
    '%s → unavailable',
    async (name) => {
      const { adapter } = setup({ getUserMedia: () => Promise.reject(domError(name)) });
      await expect(adapter.start(() => undefined)).resolves.toBe('unavailable');
      expect(adapter.isActive).toBe(false);
    },
  );

  it('missing getUserMedia API → unavailable', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    const frames = fakeFrames();
    const adapter = new MicAdapter({ requestFrame: frames.requestFrame, cancelFrame: frames.cancelFrame });
    await expect(adapter.start(() => undefined)).resolves.toBe('unavailable');
  });

  it('context creation failure releases the stream → unavailable', async () => {
    const { adapter, tracks } = setup({
      createContext: () => {
        throw new Error('no audio');
      },
    });
    await expect(adapter.start(() => undefined)).resolves.toBe('unavailable');
    expect(tracks.every((t) => t.stop.mock.calls.length === 1)).toBe(true);
    expect(adapter.isActive).toBe(false);
  });

  it('classifyMicError handles non-error values', () => {
    expect(classifyMicError(undefined)).toBe('unavailable');
    expect(classifyMicError('NotAllowedError')).toBe('unavailable');
    expect(classifyMicError({ name: 'NotAllowedError' })).toBe('denied');
    expect(classifyMicError({ name: 'PermissionDeniedError' })).toBe('denied');
  });
});

describe('MicAdapter — analysis', () => {
  it('analyses AnalyserNode time-domain frames with fftSize 2048 and reports estimates', async () => {
    const { adapter, context, frames } = setup();
    const seen: Array<{ e: PitchEstimate; t: number }> = [];
    await expect(adapter.start((e, t) => seen.push({ e, t }))).resolves.toBe('granted');
    expect(adapter.isActive).toBe(true);
    expect(context.analyser.fftSize).toBe(2048);
    expect(context.source.connect).toHaveBeenCalledWith(context.analyser);
    expect(context.analyser.connect).not.toHaveBeenCalled(); // never routed to speakers
    frames.flush();
    frames.flush();
    expect(context.analyser.getFloatTimeDomainData).toHaveBeenCalledTimes(2);
    const buf = context.analyser.getFloatTimeDomainData.mock.calls[0]![0];
    expect(buf).toBeInstanceOf(Float32Array);
    expect(buf.length).toBe(2048);
    expect(seen).toHaveLength(2);
    expect(seen[0]!.e.kind).toBe('pitched');
    expect(seen[0]!.e.frequency!).toBeCloseTo(110, 0);
    expect(seen[1]!.t).toBeGreaterThan(seen[0]!.t);
  });

  it('resumes a suspended context', async () => {
    const { adapter, context } = setup();
    context.ctx.state = 'suspended';
    await adapter.start(() => undefined);
    expect(context.ctx.resume).toHaveBeenCalled();
  });

  it('a second start() while active does not request permission again', async () => {
    const { adapter, getUserMedia } = setup();
    await adapter.start(() => undefined);
    await expect(adapter.start(() => undefined)).resolves.toBe('granted');
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('concurrent start() calls share one permission request', async () => {
    const { adapter, getUserMedia } = setup();
    const [a, b] = await Promise.all([adapter.start(() => undefined), adapter.start(() => undefined)]);
    expect(a).toBe('granted');
    expect(b).toBe('granted');
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });
});

describe('MicAdapter — release', () => {
  it('stop() stops every track, disconnects nodes, closes the context and cancels frames', async () => {
    const { adapter, tracks, context, frames } = setup();
    const onStopped = vi.fn();
    await adapter.start(() => undefined, { onStopped });
    expect(frames.pending).toBe(1);
    adapter.stop();
    expect(tracks).toHaveLength(2);
    for (const t of tracks) expect(t.stop).toHaveBeenCalledTimes(1);
    expect(context.source.disconnect).toHaveBeenCalled();
    expect(context.analyser.disconnect).toHaveBeenCalled();
    expect(context.ctx.close).toHaveBeenCalledTimes(1);
    expect(frames.cancelFrame).toHaveBeenCalled();
    expect(frames.pending).toBe(0);
    expect(adapter.isActive).toBe(false);
    expect(onStopped).toHaveBeenCalledWith('manual');
  });

  it('zeroes the analysis buffer on stop (no samples linger)', async () => {
    const { adapter, context, frames } = setup();
    await adapter.start(() => undefined);
    frames.flush();
    const buf = context.analyser.getFloatTimeDomainData.mock.calls[0]![0];
    expect(buf.some((v) => v !== 0)).toBe(true);
    adapter.stop();
    expect(buf.every((v) => v === 0)).toBe(true);
  });

  it('stop() is idempotent', async () => {
    const { adapter, tracks, context } = setup();
    const onStopped = vi.fn();
    await adapter.start(() => undefined, { onStopped });
    adapter.stop();
    adapter.stop();
    adapter.stop();
    for (const t of tracks) expect(t.stop).toHaveBeenCalledTimes(1);
    expect(context.ctx.close).toHaveBeenCalledTimes(1);
    expect(onStopped).toHaveBeenCalledTimes(1);
  });

  it('stop() before start() is a harmless no-op', () => {
    const { adapter, getUserMedia } = setup();
    expect(() => adapter.stop()).not.toThrow();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('no estimates are delivered after stop()', async () => {
    const { adapter, frames } = setup();
    const onEstimate = vi.fn();
    await adapter.start(onEstimate);
    adapter.stop();
    frames.flush();
    expect(onEstimate).not.toHaveBeenCalled();
  });

  it('stop() during a pending permission prompt releases the stream when it arrives', async () => {
    const { stream, tracks } = fakeStream();
    let resolve!: (s: MediaStream) => void;
    const { adapter, createContext } = setup({
      getUserMedia: () => new Promise<MediaStream>((r) => (resolve = r)),
    });
    const p = adapter.start(() => undefined);
    adapter.stop();
    resolve(stream);
    await expect(p).resolves.toBe('unavailable');
    for (const t of tracks) expect(t.stop).toHaveBeenCalledTimes(1);
    expect(createContext).not.toHaveBeenCalled();
    expect(adapter.isActive).toBe(false);
  });

  it('stops automatically when the document becomes hidden', async () => {
    const { adapter, tracks, context } = setup();
    const onStopped = vi.fn();
    await adapter.start(() => undefined, { onStopped });
    setVisibility('visible');
    expect(adapter.isActive).toBe(true);
    setVisibility('hidden');
    expect(adapter.isActive).toBe(false);
    for (const t of tracks) expect(t.stop).toHaveBeenCalledTimes(1);
    expect(context.ctx.close).toHaveBeenCalledTimes(1);
    expect(onStopped).toHaveBeenCalledWith('hidden');
  });

  it('removes its visibility listener after stop', async () => {
    const { adapter } = setup();
    const remove = vi.spyOn(document, 'removeEventListener');
    await adapter.start(() => undefined);
    adapter.stop();
    expect(remove).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });

  it('stops when an input track ends (device unplugged / permission revoked)', async () => {
    const { adapter, tracks } = setup();
    const onStopped = vi.fn();
    await adapter.start(() => undefined, { onStopped });
    tracks[0]!.dispatchEvent(new Event('ended'));
    expect(adapter.isActive).toBe(false);
    for (const t of tracks) expect(t.stop).toHaveBeenCalled();
    expect(onStopped).toHaveBeenCalledWith('track-ended');
  });

  it('start() again while the prompt is open, after stop(), issues a fresh request instead of joining the cancelled one', async () => {
    const first = fakeStream();
    const second = fakeStream();
    const resolvers: Array<(s: MediaStream) => void> = [];
    const getUserMedia = vi.fn(() => new Promise<MediaStream>((r) => resolvers.push(r)));
    const { adapter } = setup({ getUserMedia, createContext: () => fakeContext().context });
    const p1 = adapter.start(() => undefined);
    adapter.stop();
    const p2 = adapter.start(() => undefined);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    resolvers[0]!(first.stream);
    resolvers[1]!(second.stream);
    await expect(p1).resolves.toBe('unavailable');
    await expect(p2).resolves.toBe('granted');
    for (const t of first.tracks) expect(t.stop).toHaveBeenCalledTimes(1);
    for (const t of second.tracks) expect(t.stop).not.toHaveBeenCalled();
    expect(adapter.isActive).toBe(true);
    adapter.stop();
    for (const t of second.tracks) expect(t.stop).toHaveBeenCalledTimes(1);
  });

  it('a second start() while active redirects estimates to the newest callback', async () => {
    const { adapter, frames } = setup();
    const a = vi.fn();
    const b = vi.fn();
    await adapter.start(a);
    frames.flush();
    expect(a).toHaveBeenCalledTimes(1);
    await expect(adapter.start(b)).resolves.toBe('granted');
    frames.flush();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    adapter.stop();
  });

  it('a throwing estimate callback does not freeze analysis with the mic left open', async () => {
    const { adapter, frames } = setup();
    let calls = 0;
    await adapter.start(() => {
      calls++;
      throw new Error('ui bug');
    });
    expect(() => frames.flush()).toThrow('ui bug');
    expect(frames.pending).toBe(1);
    expect(() => frames.flush()).toThrow('ui bug');
    expect(calls).toBe(2);
    adapter.stop();
    expect(frames.pending).toBe(0);
  });

  it('page already hidden when permission arrives: released, unavailable, no onStopped', async () => {
    const { adapter, tracks } = setup();
    const onStopped = vi.fn();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    await expect(adapter.start(() => undefined, { onStopped })).resolves.toBe('unavailable');
    expect(adapter.isActive).toBe(false);
    for (const t of tracks) expect(t.stop).toHaveBeenCalledTimes(1);
    expect(onStopped).not.toHaveBeenCalled();
  });

  it('can start again after stop', async () => {
    const { adapter, getUserMedia } = setup({ createContext: () => fakeContext().context });
    await adapter.start(() => undefined);
    adapter.stop();
    await expect(adapter.start(() => undefined)).resolves.toBe('granted');
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    adapter.stop();
  });
});

describe('microphone privacy — source audit', () => {
  // Raw source text of every non-test module in this folder (resolved by Vite at test time).
  const raw = import.meta.glob<string>(['./*.ts', '!./*.test.ts'], { query: '?raw', import: 'default', eager: true });
  const sources = Object.entries(raw).map(([path, text]) => ({ f: path.replace('./', ''), text }));

  it('finds the mic sources', () => {
    expect(sources.map((s) => s.f)).toEqual(expect.arrayContaining(['micAdapter.ts', 'yin.ts', 'stability.ts', 'index.ts']));
  });

  it.each([
    'MediaRecorder',
    'fetch(',
    'XMLHttpRequest',
    'WebSocket',
    'sendBeacon',
    'localStorage',
    'sessionStorage',
    'indexedDB',
    'createObjectURL',
    'AudioWorklet',
    'ScriptProcessor',
  ])('no mic source references %s', (needle) => {
    for (const { f, text } of sources) expect(`${f}: ${text.includes(needle)}`).toBe(`${f}: false`);
  });

  it('never instantiates a recorder at runtime', async () => {
    const recorder = vi.fn();
    vi.stubGlobal('MediaRecorder', recorder);
    const { adapter, frames } = setup();
    await adapter.start(() => undefined);
    frames.flush();
    adapter.stop();
    expect(recorder).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
