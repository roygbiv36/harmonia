/**
 * Test doubles for the application layer (fake audio engine, fake microphone, test services).
 * For tests only — not exported from the src/app barrel; import from 'src/app/testing'.
 */
import { vi, type Mock } from 'vitest';
import type { EngineSnapshot } from '../audio/engine';
import type { MicStartOptions, MicStartResult } from '../audio/mic/micAdapter';
import { createMemoryRepositories } from '../persistence/memoryRepositories';
import type { Repositories } from '../persistence/types';
import type { AudioStatus, BeatEvent } from '../audio/types';
import type { PitchEstimate } from '../practice/types';
import type { AppAudioEngine, AppMic, AppServices } from './types';
import type { CaptureStartResult } from '../audio/listen';
import { ScriptedListener } from './scriptedListener';
export { ScriptedListener, allPresent, withStrings } from './scriptedListener';

type Listener = (s: EngineSnapshot) => void;

/**
 * Fake AudioEngine with vi.fn spies. Plays resolve immediately unless `holdPlayback` is set,
 * in which case they stay "playing" until stop() or finishPlayback().
 */
export class FakeAudioEngine implements AppAudioEngine {
  snapshot: EngineSnapshot;
  holdPlayback = false;
  /** Status unlock() switches to (default 'ready'). */
  unlockResult: AudioStatus = 'ready';
  private readonly listeners = new Set<Listener>();
  private pending: (() => void) | null = null;
  private kind: 'oneshot' | 'progression' | null = null;
  private beatHandler: ((b: BeatEvent) => void) | null = null;

  constructor(status: AudioStatus = 'locked') {
    this.snapshot = { status, volume: 0.7, muted: false, playing: false, paused: false, currentBeat: null };
  }

  /** Audible lead of the last plan, s (tests can set it to check audio-synchronised visuals). */
  lead = 0;
  audibleLead(): number {
    return this.lead;
  }

  private set(patch: Partial<EngineSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of [...this.listeners]) l(this.snapshot);
  }

  private play(kind: 'oneshot' | 'progression' = 'oneshot'): Promise<void> {
    this.stopInternal();
    if (this.snapshot.status !== 'ready' && this.snapshot.status !== 'playing') return Promise.resolve();
    if (!this.holdPlayback) return Promise.resolve();
    this.kind = kind;
    this.set({ playing: true, status: 'playing' });
    return new Promise<void>((resolve) => {
      this.pending = resolve;
    });
  }

  private stopInternal(): void {
    const done = this.pending;
    this.pending = null;
    this.kind = null;
    this.beatHandler = null;
    if (this.snapshot.playing || this.snapshot.paused) {
      const status = this.snapshot.status === 'playing' ? 'ready' : this.snapshot.status;
      this.set({ playing: false, paused: false, status, currentBeat: null });
    }
    done?.();
  }

  /** Like the real engine: pause a progression in place; one-shots are simply stopped. */
  private pauseInternal(status: AudioStatus): void {
    if (this.kind === 'progression' && this.snapshot.playing) {
      this.set({ playing: false, paused: true, status });
    } else if (this.kind === 'oneshot') {
      const done = this.pending;
      this.pending = null;
      this.kind = null;
      this.set({ playing: false, paused: false, status, currentBeat: null });
      done?.();
    } else if (status !== this.snapshot.status) {
      this.set({ status });
    }
  }

  /**
   * Simulate a device interruption (phone call, other app taking audio): the context suspends,
   * a progression pauses in place and one-shots stop.
   */
  interrupt(): void {
    this.pauseInternal('suspended');
  }

  /** Simulate a progression beat. */
  emitBeat(entryIndex: number, beat: number): void {
    this.beatHandler?.({ entryIndex, beat, time: 0 });
  }

  /** End the held playback naturally. */
  finishPlayback(): void {
    this.stopInternal();
  }

  /** Simulate an interruption/state change. */
  setStatus(status: AudioStatus): void {
    this.set({ status });
  }

  getSnapshot: Mock<() => EngineSnapshot> = vi.fn(() => this.snapshot);
  subscribe: Mock<(l: Listener) => () => void> = vi.fn((l: Listener) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  });
  unlock: Mock<() => Promise<AudioStatus>> = vi.fn(async () => {
    if (this.snapshot.status !== 'unsupported') this.set({ status: this.unlockResult });
    return this.snapshot.status;
  });
  pause: Mock<() => void> = vi.fn(() => {
    this.pauseInternal(this.snapshot.status === 'playing' ? 'ready' : this.snapshot.status);
  });
  /** Status resume() switches a suspended context to (default 'ready'). */
  resumeResult: AudioStatus = 'ready';
  resume: Mock<() => Promise<void>> = vi.fn(async () => {
    if (this.snapshot.status === 'suspended') this.set({ status: this.resumeResult });
    const running = this.snapshot.status === 'ready' || this.snapshot.status === 'playing';
    if (running && this.snapshot.paused && this.kind === 'progression') {
      this.set({ playing: true, paused: false, status: 'playing' });
    }
  });
  setVolume: Mock<(v: number) => void> = vi.fn((v: number) => this.set({ volume: v }));
  setMuted: Mock<(m: boolean) => void> = vi.fn((m: boolean) => this.set({ muted: m }));
  playVoicing = vi.fn((..._args: Parameters<AppAudioEngine['playVoicing']>) => this.play());
  playString = vi.fn((..._args: Parameters<AppAudioEngine['playString']>) => this.play());
  playNote = vi.fn((..._args: Parameters<AppAudioEngine['playNote']>) => this.play());
  compare = vi.fn((..._args: Parameters<AppAudioEngine['compare']>) => this.play());
  playProgression = vi.fn((...args: Parameters<AppAudioEngine['playProgression']>) => {
    const p = this.play('progression');
    this.beatHandler = args[2]?.onBeat ?? null;
    return p;
  });
  stop: Mock<() => void> = vi.fn(() => this.stopInternal());

  /** Every method that produces or prepares sound. */
  soundCalls(): number {
    return (
      this.unlock.mock.calls.length +
      this.resume.mock.calls.length +
      this.playVoicing.mock.calls.length +
      this.playString.mock.calls.length +
      this.playNote.mock.calls.length +
      this.compare.mock.calls.length +
      this.playProgression.mock.calls.length
    );
  }
}

/** Fake microphone: start() resolves with `result`; estimates are pushed by the test. */
export class FakeMic implements AppMic {
  result: MicStartResult = 'granted';
  private onEstimate: ((e: PitchEstimate, t: number) => void) | null = null;
  private onStopped: MicStartOptions['onStopped'];
  private active = false;

  get isActive(): boolean {
    return this.active;
  }

  start = vi.fn(async (onEstimate: (e: PitchEstimate, t: number) => void, options: MicStartOptions = {}) => {
    this.onEstimate = onEstimate;
    this.onStopped = options.onStopped;
    this.active = this.result === 'granted';
    return this.result;
  });

  stop = vi.fn(() => {
    const was = this.active;
    this.active = false;
    this.onEstimate = null;
    const cb = this.onStopped;
    this.onStopped = undefined;
    if (was) cb?.('manual');
  });

  /** Push a frame estimate (only delivered while active). */
  emit(estimate: PitchEstimate, timeMs: number): void {
    if (this.active) this.onEstimate?.(estimate, timeMs);
  }

  /** Simulate the adapter stopping itself (page hidden / track ended). */
  endExternally(reason: 'hidden' | 'track-ended' = 'track-ended'): void {
    const was = this.active;
    this.active = false;
    this.onEstimate = null;
    const cb = this.onStopped;
    this.onStopped = undefined;
    if (was) cb?.(reason);
  }
}

export interface TestServices extends AppServices {
  audio: FakeAudioEngine;
  createMic: Mock<() => FakeMic>;
  /** Creates the scripted listener (at most once per app, from startListening). */
  createListener: Mock<NonNullable<AppServices['createListener']>>;
  /** Listeners created so far (normally one). */
  listeners: ScriptedListener[];
  /** The last created listener (throws when none was created). */
  listener(): ScriptedListener;
  /** Mics created so far. */
  mics: FakeMic[];
  /** Advance the fake clock by ms. */
  tick(ms?: number): void;
}

/**
 * Deterministic services: fake audio, in-memory repositories (shareable across providers to
 * simulate reloads), fake microphone factory, a manual clock and sequential ids.
 */
export function createTestServices(
  opts: {
    repositories?: Repositories;
    audio?: FakeAudioEngine;
    micResult?: MicStartResult;
    start?: string;
    /** What the scripted listener's start() reports (default 'granted'). */
    listenResult?: CaptureStartResult;
  } = {},
): TestServices {
  let time = Date.parse(opts.start ?? '2026-01-01T00:00:00.000Z');
  let counter = 0;
  const mics: FakeMic[] = [];
  const listeners: ScriptedListener[] = [];
  return {
    createListener: vi.fn(({ onEvent }) => {
      const l = new ScriptedListener(onEvent, opts.listenResult ?? 'granted');
      listeners.push(l);
      return l;
    }),
    listeners,
    listener() {
      const l = listeners[listeners.length - 1];
      if (!l) throw new Error('no listener was created');
      return l;
    },
    audio: opts.audio ?? new FakeAudioEngine(),
    repositories: opts.repositories ?? createMemoryRepositories(),
    createMic: vi.fn(() => {
      const m = new FakeMic();
      if (opts.micResult) m.result = opts.micResult;
      mics.push(m);
      return m;
    }),
    mics,
    now: () => new Date(time).toISOString(),
    newId: () => `id-${++counter}`,
    tick(ms = 1000) {
      time += ms;
    },
  };
}
