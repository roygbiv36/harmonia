import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ListenerOptions } from '../../audio/listen';
import { FEATURE_SIZE, getActivePersonalModel, setActivePersonalModel, trainPersonalModel } from '../../audio/listen/personal';
import type { ChordEvent, ListenEvent } from '../../audio/listen/types';
import { getActivePersonalVoice, PERSONAL_VOICE_PLAN, setPersonalVoiceBank, setPersonalVoiceEnabled } from '../../audio/voice/personal';
import type { BuildResult } from '../../audio/voice/personal/build';
import { createMemoryPersonalStore, PERSONAL_META_KEYS, type PersonalStore } from '../../persistence/personal';
import { CalibrationOverlay, type CalibrationDeps } from './CalibrationOverlay';

const LABELS = ['em-open', 'em7-open', 'dsus2-open', 'd-open', 'dsus4-open', 'am-open', 'am7-open', 'a-open', 'g-open', 'cmaj7-open', 'c-open'];

function features(label: string | null, n: number): number[] {
  const x = new Array<number>(FEATURE_SIZE).fill(0.02);
  const c = label === null ? 40 : LABELS.indexOf(label);
  x[(c * 4) % 49] = 1;
  x[(c * 4 + 7) % 49] = 0.7;
  x[49 + (n % 12)] = 0.3;
  x[73] = 0.6;
  return x;
}

class FakeListener {
  expectation: string | null = null;
  started = false;
  stopped = false;
  mutes: number[] = [];
  constructor(readonly opts: ListenerOptions) {}
  async start() {
    this.started = true;
    return 'granted' as const;
  }
  stop() {
    this.stopped = true;
  }
  setExpectation(v: { id: string } | null) {
    this.expectation = v?.id ?? null;
  }
  muteFor(s: number) {
    this.mutes.push(s);
  }
  emit(e: ListenEvent) {
    this.opts.onEvent(e);
  }
}

let t = 10;
function chord(listener: FakeListener, over: Partial<ChordEvent> = {}): ChordEvent {
  t += 2;
  const label = listener.expectation;
  return {
    type: 'chord',
    time: t,
    kind: 'strum',
    verdict: label ? 'match' : null,
    perString: label ? [0, 1, 2, 3, 4, 5].map((s) => ({ string: s, expectedMidi: 40 + s, status: 'present' as const, confidence: 1 })) : [],
    tuningCents: 0,
    analysisEnd: t + 0.2,
    computeMs: 1,
    expectedId: label,
    features: features(label?.includes('~') ? null : label, Math.round(t)),
    ...over,
  };
}

function setup(store: PersonalStore = createMemoryPersonalStore()) {
  const listeners: FakeListener[] = [];
  const play = vi.fn(() => 1.5);
  const deps: Partial<CalibrationDeps> = {
    getStore: async () => store,
    createListener: (o) => {
      const l = new FakeListener(o);
      listeners.push(l);
      return l as never;
    },
    play: play as never,
    unlockAudio: () => undefined,
    train: async (examples, onProgress) => {
      onProgress(1, 2);
      return trainPersonalModel(examples, { epochs: 15, now: () => 0 });
    },
  };
  const onMicStart = vi.fn();
  const onMicEnd = vi.fn();
  const utils = render(<CalibrationOverlay open onClose={() => undefined} deps={deps} onMicStart={onMicStart} onMicEnd={onMicEnd} />);
  return { ...utils, store, listeners, play, onMicStart, onMicEnd, deps };
}

afterEach(() => {
  setActivePersonalModel(null);
  setPersonalVoiceEnabled(false);
  setPersonalVoiceBank(null);
});

const flush = () => act(async () => new Promise((r) => setTimeout(r, 0)));

describe('CalibrationOverlay — chords (fake listener)', () => {
  it('explains privacy, starts the mic only on the tap, and is drivable by guitar to a measured result', async () => {
    const user = userEvent.setup();
    const { listeners, play, store, onMicStart, onMicEnd } = setup();
    expect(screen.getByRole('dialog', { name: 'Teach Harmonia your guitar' })).toBeInTheDocument();
    expect(screen.getByText(/Nothing is uploaded/)).toBeInTheDocument();
    expect(screen.getByTestId('personal-model-label')).toHaveTextContent('Personal model: not trained yet');
    await user.click(screen.getByRole('button', { name: 'Teach my chords' }));
    expect(listeners).toHaveLength(0); // nothing listens before the tap
    await user.click(screen.getByRole('radio', { name: '6' }));
    await user.click(screen.getByRole('button', { name: 'Start listening' }));
    await flush();
    const l = listeners[0]!;
    expect(l.started).toBe(true);
    expect(onMicStart).toHaveBeenCalledTimes(1);
    expect(l.opts.config).toMatchObject({ emitFeatures: true, personal: null });
    expect(l.expectation).toBe('em-open');
    expect(screen.getByRole('status')).toHaveTextContent('Chord 1 of 11: Em, 0 of 6 strums kept');

    // A strum is kept; a clear outlier is rejected calmly; plucks are ignored.
    await act(async () => l.emit(chord(l)));
    await flush();
    expect(screen.getByRole('status')).toHaveTextContent('Em, 1 of 6 strums kept');
    await act(async () =>
      l.emit(chord(l, { verdict: 'not-yet', perString: [{ string: 3, expectedMidi: 52, status: 'wrong-note', heardMidi: 53, confidence: 0.9 }] })),
    );
    await flush();
    expect(screen.getByText(/didn’t sound like Em/)).toBeInTheDocument();
    await act(async () => l.emit(chord(l, { kind: 'pluck' })));
    await flush();
    expect(screen.getByRole('status')).toHaveTextContent('Em, 1 of 6 strums kept');

    // Guitar gestures: low E twice → hear the shape (listener muted while it plays); B twice → undo.
    await act(async () => {
      l.emit({ type: 'note', time: 30, midi: 40, cents: 0, frequency: 82, confidence: 0.95 });
      l.emit({ type: 'note', time: 30.5, midi: 40, cents: 0, frequency: 82, confidence: 0.95 });
    });
    expect(play).toHaveBeenCalledTimes(1);
    expect(l.mutes.at(-1)).toBeCloseTo(1.8);
    await act(async () => {
      l.emit({ type: 'note', time: 32, midi: 59, cents: 0, frequency: 247, confidence: 0.95 });
      l.emit({ type: 'note', time: 32.5, midi: 59, cents: 0, frequency: 247, confidence: 0.95 });
    });
    await flush();
    expect(screen.getByRole('status')).toHaveTextContent('Em, 0 of 6 strums kept');
    expect(await store.listExamples()).toHaveLength(0);
    // High E twice → help.
    await act(async () => {
      l.emit({ type: 'note', time: 34, midi: 64, cents: 0, frequency: 330, confidence: 0.95 });
      l.emit({ type: 'note', time: 34.5, midi: 64, cents: 0, frequency: 330, confidence: 0.95 });
    });
    expect(screen.getByText(/Press each finger just behind the fret/)).toBeInTheDocument();

    // Progress is saved for resuming.
    await act(async () => l.emit(chord(l)));
    await flush();
    expect(await store.getMeta(PERSONAL_META_KEYS.calibration)).toMatchObject({ step: 0, kept: 1, strumsPerChord: 6 });

    // Strum through every step (chords, muted brushes, deliberate wrong shapes) by guitar only.
    for (let guard = 0; guard < 200 && screen.queryByTestId('calibration-step'); guard++) {
      await act(async () => l.emit(chord(l)));
      await flush();
    }
    await flush();
    await flush();
    expect(l.stopped).toBe(true);
    expect(onMicEnd).toHaveBeenCalled();
    const results = await screen.findByTestId('calibration-results');
    expect(within(results).getByRole('status').textContent).toMatch(/^Personal model: measured \d+% on \d+ of your held-out strums \(your guitar, this mic\)$/);
    expect(getActivePersonalModel()).not.toBeNull();
    expect(await store.loadModel()).toBeTruthy();
    expect(await store.getMeta(PERSONAL_META_KEYS.calibration)).toBeUndefined();
    const ex = await store.listExamples();
    expect(ex.filter((e) => e.label === 'em-open')).toHaveLength(6);
    expect(ex.some((e) => e.label === 'other' && e.kind === 'muted')).toBe(true);
    expect(ex.some((e) => e.label === 'other' && e.kind === 'wrong')).toBe(true);
  }, 30000);

  it('G twice skips a chord, and a paused session offers to continue', async () => {
    const user = userEvent.setup();
    const store = createMemoryPersonalStore();
    const first = setup(store);
    await user.click(screen.getByRole('button', { name: 'Teach my chords' }));
    await user.click(screen.getByRole('button', { name: 'Start listening' }));
    await flush();
    const l = first.listeners[0]!;
    await act(async () => {
      l.emit({ type: 'note', time: 50, midi: 55, cents: 0, frequency: 196, confidence: 0.95 });
      l.emit({ type: 'note', time: 50.6, midi: 55, cents: 0, frequency: 196, confidence: 0.95 });
    });
    await flush();
    expect(l.expectation).toBe('em7-open');
    await act(async () => l.emit(chord(l)));
    await flush();
    await user.click(screen.getByRole('button', { name: 'Pause (progress is kept)' }));
    expect(l.stopped).toBe(true);
    first.unmount();
    setup(store);
    await user.click(screen.getByRole('button', { name: 'Teach my chords' }));
    await user.click(await screen.findByRole('button', { name: 'Continue where I left off' }));
    await flush();
    expect(screen.getByRole('status')).toHaveTextContent('Chord 2 of 11: Em7, 1 of 8 strums kept');
  });

  it('a denied microphone returns calmly with a way back', async () => {
    const user = userEvent.setup();
    const deps: Partial<CalibrationDeps> = {
      getStore: async () => createMemoryPersonalStore(),
      createListener: () => ({ start: async () => 'denied' as const, stop: () => undefined, setExpectation: () => undefined, muteFor: () => undefined }),
      unlockAudio: () => undefined,
    };
    render(<CalibrationOverlay open onClose={() => undefined} deps={deps} initialMode="chords" />);
    await user.click(screen.getByRole('button', { name: 'Start listening' }));
    expect(await screen.findByText(/not allowed to use the microphone/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  });
});

describe('CalibrationOverlay — own-guitar voice (fake recorder)', () => {
  it('records each note after one tap, asks calmly for a redo, and builds the bank', async () => {
    const user = userEvent.setup();
    const store = createMemoryPersonalStore();
    let takes = 0;
    const build = vi.fn((_x: Float32Array, sr: number, midi: number): BuildResult => {
      if (midi === 43 && build.mock.calls.filter((c) => c[2] === 43).length === 1) return { ok: false, reason: 'wrong-note', heardMidi: 45, cents: 0 };
      return {
        ok: true,
        root: { midi, sampleRate: sr, samples: new Float32Array(sr), tuneCents: -4, gain: 1, durationSec: 1, loopStart: 0, loopEnd: 10, decayDbPerSec: -6, recordedSec: 3, pitchCheck: [{ midi, cents: 0.4 }] },
      };
    });
    const deps: Partial<CalibrationDeps> = {
      getStore: async () => store,
      unlockAudio: () => undefined,
      createRecorder: () => ({
        start: async () => 'granted' as const,
        stop: () => undefined,
        record: async (o) => {
          takes++;
          o?.onPluck?.();
          return { samples: new Float32Array(48000), sampleRate: 48000 };
        },
      }),
      build: build as never,
    };
    render(<CalibrationOverlay open onClose={() => undefined} deps={deps} initialMode="voice" />);
    expect(screen.getByText(/Pluck 14 single notes/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    const done = await screen.findByTestId('voice-done', {}, { timeout: 3000 });
    expect(takes).toBe(PERSONAL_VOICE_PLAN.length + 1); // one redo for G2
    expect(within(done).getByRole('status')).toHaveTextContent('14 of 14 notes recorded');
    expect(await store.listVoiceRoots()).toHaveLength(14);
    expect(getActivePersonalVoice()).toBeNull(); // built, but off until the player turns it on
    await user.click(screen.getByRole('checkbox', { name: 'Play with my guitar’s sound' }));
    await flush();
    expect(getActivePersonalVoice()).not.toBeNull();
  });
});
