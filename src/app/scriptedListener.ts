/**
 * A scripted listener for tests (ADR 0016 testing seam). It satisfies {@link AppListener} without a microphone:
 * tests (vitest, and Playwright through the `__HARMONIA_LISTEN_HOOK__` window hook) emit onset, chord, note, level,
 * tuning and error events deterministically. It never touches getUserMedia or audio.
 */
import type { ListenEvent, StringVerdict, OverallVerdict } from '../audio/listen';
import type { CaptureStartResult } from '../audio/listen';
import { getVoicing } from '../catalog';
import { STANDARD_TUNING } from '../domain/pitch';
import type { Voicing } from '../domain/types';
import type { AppListener } from './types';

export interface HeardOptions {
  verdict?: OverallVerdict | null;
  perString?: StringVerdict[];
  /** Identified voicing id (null = unknown). */
  identified?: string | null;
  margin?: number;
  kind?: 'strum' | 'pluck';
  /** Override the expected id (default: the listener's current expectation). */
  expectedId?: string | null;
  computeMs?: number;
}

/** Per-string verdicts for a voicing with every played string present (muted strings 'muted'). */
export function allPresent(v: Voicing | string): StringVerdict[] {
  const voicing = typeof v === 'string' ? getVoicing(v) : v;
  if (!voicing) return [];
  return voicing.frets.map((f, s) =>
    f === null
      ? { string: s, expectedMidi: null, status: 'muted', confidence: 1 }
      : { string: s, expectedMidi: STANDARD_TUNING.openMidi[s]! + f, status: 'present', confidence: 1 },
  );
}

/** Same as allPresent with some strings replaced (e.g. a wrong note on the D string). */
export function withStrings(v: Voicing | string, changes: Partial<StringVerdict>[]): StringVerdict[] {
  const base = allPresent(v);
  for (const c of changes) {
    if (c.string === undefined) continue;
    base[c.string] = { ...base[c.string]!, ...c } as StringVerdict;
  }
  return base;
}

export class ScriptedListener implements AppListener {
  result: CaptureStartResult;
  active = false;
  muted = false;
  tunerMode = false;
  expectation: string | null = null;
  candidates: readonly string[] | null = null;
  /** Seconds on the fake listener clock. */
  clock = 1;
  readonly log: string[] = [];
  readonly muteForCalls: number[] = [];
  startCalls = 0;
  stopCalls = 0;
  private readonly onEvent: (e: ListenEvent) => void;

  constructor(onEvent: (e: ListenEvent) => void, result: CaptureStartResult = 'granted') {
    this.onEvent = onEvent;
    this.result = result;
  }

  async start(): Promise<CaptureStartResult> {
    this.startCalls++;
    this.log.push('start');
    this.active = this.result === 'granted';
    if (this.result !== 'granted') this.onEvent({ type: 'error', reason: this.result });
    return this.result;
  }

  stop(): void {
    this.stopCalls++;
    this.log.push('stop');
    this.active = false;
  }

  setExpectation(v: Voicing | string | null): void {
    this.expectation = typeof v === 'string' ? v : (v?.id ?? null);
  }

  setCandidates(ids: readonly string[] | null): void {
    this.candidates = ids ? [...ids] : null;
  }

  muteFor(seconds: number): void {
    this.muteForCalls.push(seconds);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.log.push(m ? 'mute' : 'unmute');
  }

  setTunerMode(on: boolean): void {
    this.tunerMode = on;
  }

  now(): number | null {
    return this.active ? this.clock : null;
  }

  toPerformanceTime(t: number): number | null {
    return typeof performance !== 'undefined' ? performance.now() - (this.clock - t) * 1000 : null;
  }

  /** Deliver one event (input events are dropped while muted or stopped, as the real core does). */
  emit(e: ListenEvent): void {
    if (e.type !== 'error' && (!this.active || this.muted)) return;
    this.onEvent(e);
  }

  /** A strum: an onset, then the chord verdict against the current expectation. */
  heard(o: HeardOptions = {}): void {
    this.clock += 1;
    const kind = o.kind ?? 'strum';
    const expectedId = o.expectedId === undefined ? this.expectation : o.expectedId;
    const verdict = o.verdict === undefined ? (expectedId ? 'match' : null) : o.verdict;
    const perString = o.perString ?? (expectedId && verdict === 'match' ? allPresent(expectedId) : []);
    const identified = o.identified === undefined ? null : o.identified;
    this.emit({ type: 'onset', time: this.clock, kind, attacks: kind === 'strum' ? 5 : 1 });
    this.emit({
      type: 'chord',
      time: this.clock,
      kind,
      verdict,
      perString,
      identified: {
        best: identified ?? 'unknown',
        margin: o.margin ?? (identified ? 0.5 : 0),
        top: [{ id: identified ?? 'unknown', score: 1 }],
        tuningCents: 0,
      },
      tuningCents: 0,
      analysisEnd: this.clock + 0.3,
      computeMs: o.computeMs ?? 5,
      expectedId,
    });
  }

  /** A plucked single note. */
  pluck(midi: number, cents = 0): void {
    this.clock += 1;
    this.emit({ type: 'onset', time: this.clock, kind: 'pluck', attacks: 1 });
    this.emit({ type: 'note', time: this.clock, midi, cents, frequency: 440 * 2 ** ((midi - 69 + cents / 100) / 12), confidence: 0.95 });
  }
}

/** Shape of the e2e window hook (set by a Playwright init script before the app loads). */
export interface ListenHook {
  /** Result start() reports (default 'granted'). */
  result?: CaptureStartResult;
  /** The listener the app created (set by the app). */
  listener?: ScriptedListener;
  /** Helpers so the page context can build verdicts. */
  allPresent?: typeof allPresent;
  withStrings?: typeof withStrings;
}
