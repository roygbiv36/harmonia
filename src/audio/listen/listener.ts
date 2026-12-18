/**
 * createListener: the public listening API (capture + ListenerCore).
 *
 *   const listener = createListener({ onEvent });
 *   button.onclick = async () => {
 *     const r = await listener.start();          // permission prompt happens HERE, never earlier
 *     if (r !== 'granted') showManualPath(r);    // denied / unavailable / insecure-context
 *   };
 *   listener.setExpectation(requireVoicing('em-open'));
 *   listener.muteFor(1.2);                      // before the app plays its own example
 *   listener.stop();
 *
 * Results are SYNTHETIC-tested only (docs/testing/LISTENING_SYNTHETIC_RESULTS.md). The UI must label
 * listening "Listening — tested on synthetic audio; real-guitar accuracy not yet measured" and must
 * keep the manual practice path available (ADR 0015).
 */
import { getVoicing } from '../../catalog';
import type { Voicing } from '../../domain/types';
import { AudioCapture, type CaptureDeps, type CaptureStartResult } from './capture';
import { ListenerCore, type CoreConfig } from './core';
import type { CoreCommand, CoreReply } from './coreProtocol';
import type { ListenEvent } from './types';
import type { PersonalModel } from './personal/model';
import { getActivePersonalModel, onActivePersonalModel } from './personal/registry';

export interface ListenerOptions {
  onEvent: (e: ListenEvent) => void;
  config?: Partial<CoreConfig>;
  /** Test seams for capture (getUserMedia, AudioContext, timers). */
  deps?: CaptureDeps;
  /**
   * Run ListenerCore in a dedicated Worker (default: true when Worker exists and no capture deps are injected).
   * A factory may be passed; if the worker cannot be created or fails, the core runs on the main thread.
   */
  worker?: boolean | (() => Worker);
}

/** The analysis core seen by the listener: in-thread ListenerCore or a Worker proxy. */
interface CoreHost {
  push(block: Float32Array, t: number): void;
  setExpectation(v: Voicing | null): void;
  setCandidates(ids: readonly string[] | null): void;
  muteDuring(from: number, to: number): void;
  setMuted(m: boolean): void;
  setTunerMode(on: boolean): void;
  setPersonalModel(m: PersonalModel | null): void;
  readonly tuningCents: number | null;
  dispose(): void;
}

function inThreadCore(sampleRate: number, emit: (e: ListenEvent) => void, config?: Partial<CoreConfig>): CoreHost {
  const core = new ListenerCore({ sampleRate, onEvent: emit, config });
  return {
    push: (b, t) => core.push(b, t),
    setExpectation: (v) => core.setExpectation(v),
    setCandidates: (ids) => core.setCandidates(ids),
    muteDuring: (a, b) => core.muteDuring(a, b),
    setMuted: (m) => core.setMuted(m),
    setTunerMode: (on) => core.setTunerMode(on),
    setPersonalModel: (m) => core.setPersonalModel(m),
    get tuningCents() {
      return core.tuningCents;
    },
    dispose: () => undefined,
  };
}

function defaultWorker(): Worker {
  return new Worker(new URL('./coreWorker.ts', import.meta.url), { type: 'module', name: 'harmonia-listen' });
}

/** Worker-hosted core; on a worker error the remaining analysis falls back to the main thread. */
function workerCore(
  make: () => Worker,
  sampleRate: number,
  emit: (e: ListenEvent) => void,
  config: Partial<CoreConfig> | undefined,
  replay: (host: CoreHost) => void,
): CoreHost | null {
  let worker: Worker;
  try {
    worker = make();
  } catch {
    return null;
  }
  let tuning: number | null = null;
  let fallback: CoreHost | null = null;
  const send = (m: CoreCommand): void => {
    if (fallback) return;
    try {
      worker.postMessage(m);
    } catch {
      fail();
    }
  };
  const fail = (): void => {
    if (fallback) return;
    worker.terminate();
    fallback = inThreadCore(sampleRate, emit, config);
    replay(fallback);
  };
  worker.onmessage = (e: MessageEvent<CoreReply>) => {
    if (e.data.type !== 'event') return;
    tuning = e.data.tuningCents;
    emit(e.data.event);
  };
  worker.onerror = (ev) => {
    ev.preventDefault?.();
    fail();
  };
  worker.onmessageerror = () => fail();
  send({ type: 'init', sampleRate, config });
  const host: CoreHost = {
    push: (block, t) => (fallback ? fallback.push(block, t) : send({ type: 'push', block, t })),
    setExpectation: (voicing) => (fallback ? fallback.setExpectation(voicing) : send({ type: 'expectation', voicing })),
    setCandidates: (ids) => (fallback ? fallback.setCandidates(ids) : send({ type: 'candidates', ids: ids ? [...ids] : null })),
    muteDuring: (from, to) => (fallback ? fallback.muteDuring(from, to) : send({ type: 'mute-during', from, to })),
    setMuted: (muted) => (fallback ? fallback.setMuted(muted) : send({ type: 'muted', muted })),
    setTunerMode: (on) => (fallback ? fallback.setTunerMode(on) : send({ type: 'tuner', on })),
    setPersonalModel: (model) => (fallback ? fallback.setPersonalModel(model) : send({ type: 'personal', model })),
    get tuningCents() {
      return fallback ? fallback.tuningCents : tuning;
    },
    dispose: () => {
      if (!fallback) worker.terminate();
    },
  };
  return host;
}

export interface Listener {
  /** Ask for the microphone (call from a user gesture) and start listening. */
  start(): Promise<CaptureStartResult>;
  /** Stop listening and release the microphone. */
  stop(): void;
  readonly active: boolean;
  /** Voicing (or catalog id) the learner should play; null = identify only. */
  setExpectation(v: Voicing | string | null): void;
  /** Restrict identification to these voicing ids; null = expectation + neighbours, or the catalog. */
  setCandidates(ids: readonly string[] | null): void;
  /** Ignore input between two times on the listener clock (see now()). */
  muteDuring(fromTime: number, toTime: number): void;
  /** Ignore input from now for `seconds` (convenient before the app plays audio). */
  muteFor(seconds: number): void;
  /** Ignore input while true (e.g. for the whole duration of app playback). */
  setMuted(muted: boolean): void;
  /** Tuner mode: continuous 'note' events carrying a TunerReading (string, cents, stable). */
  setTunerMode(on: boolean): void;
  /**
   * Use a personal chord model (ADR 0019), or null for DSP only. Without an explicit `config.personal`, the listener
   * follows the active personal model (personal/registry.ts) on its own.
   */
  setPersonalModel(m: PersonalModel | null): void;
  /** Listener clock (capture AudioContext seconds); null when not running. */
  now(): number | null;
  /** Map a listener-clock time to performance.now() ms; null when unknown. */
  toPerformanceTime(t: number): number | null;
  /** Session tuning offset estimate in cents, or null. */
  readonly tuningCents: number | null;
  /** 'worklet' | 'analyser' | null. */
  readonly capturePath: 'worklet' | 'analyser' | null;
}

export function createListener(opts: ListenerOptions): Listener {
  const capture = new AudioCapture(opts.deps);
  const useWorker = opts.worker ?? (typeof Worker !== 'undefined' && !opts.deps);
  const makeWorker = typeof opts.worker === 'function' ? opts.worker : defaultWorker;
  let core: CoreHost | null = null;
  let expectation: Voicing | null = null;
  let candidates: readonly string[] | null = null;
  let muted = false;
  let tunerMode = opts.config?.continuousNotes ?? false;
  // Personal model: explicit config wins; otherwise follow the session's active model.
  const followRegistry = !(opts.config && 'personal' in opts.config);
  let personal: PersonalModel | null = followRegistry ? null : (opts.config?.personal ?? null);
  let unfollow: (() => void) | null = null;
  const pendingMutes: Array<[number, number]> = [];
  const emit = (e: ListenEvent): void => {
    try {
      opts.onEvent(e);
    } catch {
      // A throwing UI handler must not stop listening.
    }
  };

  const listener: Listener = {
    async start() {
      if (followRegistry) {
        personal = getActivePersonalModel();
        unfollow ??= onActivePersonalModel((m) => listener.setPersonalModel(m));
      }
      const result = await capture.start(
        (block, t) => {
          if (!core) {
            const sr = capture.sampleRate;
            if (!sr) return;
            const mutes = pendingMutes.splice(0);
            const replay = (c: CoreHost): void => {
              c.setExpectation(expectation);
              c.setCandidates(candidates);
              c.setMuted(muted);
              c.setTunerMode(tunerMode);
              c.setPersonalModel(personal);
              for (const [a, b] of mutes) c.muteDuring(a, b);
            };
            core = (useWorker ? workerCore(makeWorker, sr, emit, opts.config, replay) : null) ?? inThreadCore(sr, emit, opts.config);
            replay(core);
          }
          core.push(block, t);
        },
        {
          onStopped: (reason) => {
            core?.dispose();
            core = null;
            if (reason !== 'manual') emit({ type: 'error', reason });
          },
        },
      );
      if (result !== 'granted') emit({ type: 'error', reason: result });
      return result;
    },
    stop() {
      capture.stop();
      core?.dispose();
      core = null;
      unfollow?.();
      unfollow = null;
    },
    get active() {
      return capture.isActive;
    },
    setExpectation(v) {
      expectation = typeof v === 'string' ? (getVoicing(v) ?? null) : v;
      core?.setExpectation(expectation);
    },
    setCandidates(ids) {
      candidates = ids ? [...ids] : null;
      core?.setCandidates(candidates);
    },
    muteDuring(from, to) {
      if (core) core.muteDuring(from, to);
      else pendingMutes.push([from, to]);
    },
    muteFor(seconds) {
      const t = capture.currentTime();
      if (t !== null) listener.muteDuring(t - 0.05, t + seconds);
    },
    setMuted(m) {
      muted = m;
      core?.setMuted(m);
    },
    setTunerMode(on) {
      tunerMode = on;
      core?.setTunerMode(on);
    },
    setPersonalModel(m) {
      personal = m;
      core?.setPersonalModel(m);
    },
    now() {
      return capture.currentTime();
    },
    toPerformanceTime(t) {
      return capture.toPerformanceTime(t);
    },
    get tuningCents() {
      return core?.tuningCents ?? null;
    },
    get capturePath() {
      return capture.path;
    },
  };
  return listener;
}
