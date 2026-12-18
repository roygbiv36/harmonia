import { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { getAudioEngine } from '../../audio';
import { createListener, type ListenerOptions } from '../../audio/listen';
import type { CaptureStartResult } from '../../audio/listen/capture';
import { judgeCalibrationStrum } from '../../audio/listen/personal/collect';
import { personalModelLabel, setActivePersonalModel } from '../../audio/listen/personal';
import { trainInBackground } from '../../audio/listen/personal/trainHost';
import type { LabeledExample, TrainResult } from '../../audio/listen/personal/train';
import type { ListenEvent } from '../../audio/listen/types';
import {
  buildPersonalRoot,
  floatToPcm16,
  noteName,
  NoteRecorder,
  PERSONAL_VOICE_PLAN,
  PERSONAL_VOICE_VERSION,
  PersonalVoiceBank,
  rejectionMessage,
  setPersonalVoiceBank,
  type PersonalVoiceRoot,
  type RecordOptions,
  type Recording,
} from '../../audio/voice/personal';
import type { Voicing } from '../../domain/types';
import { createGestureDetector, type Gesture } from '../../game/gestures';
import { getPersonalStore, PERSONAL_META_KEYS, type CalibrationProgress, type PersonalStore } from '../../persistence/personal';
import { FretboardDiagram, LiveRegion, Sheet, cx } from '../components';
import { BRASS_BUTTON, GLASS_PANEL, QUIET_BUTTON } from '../world/classes';
import { OVERLAY_CHOICE_INPUT, OVERLAY_CHOICE_ROW, OVERLAY_HEADING, OVERLAY_MUTED, OVERLAY_SECTION, CALM_SLIP, NEUTRAL_SLIP } from '../world/overlays/classes';
import { calibrationReducer, chordProgress, currentStep, initialCalibration, rejectionText } from './session';
import { formatBytes, setVoiceEnabled, usePersonalSnapshot } from './personalService';

/** The listener surface calibration needs (createListener satisfies it; tests pass a fake). */
export interface CalibrationListener {
  start(): Promise<CaptureStartResult>;
  stop(): void;
  setExpectation(v: Voicing | null): void;
  muteFor(seconds: number): void;
}

export interface VoiceRecorderLike {
  start(): Promise<CaptureStartResult>;
  stop(): void;
  record(opts?: RecordOptions): Promise<Recording | null>;
}

export interface CalibrationDeps {
  getStore: () => Promise<PersonalStore>;
  createListener: (opts: ListenerOptions) => CalibrationListener;
  /** Play a shape; returns how long it sounds (s), so the listener can ignore it. */
  play: (v: Voicing) => number;
  /** Unlock app audio (inside the start tap). */
  unlockAudio: () => void;
  train: (examples: LabeledExample[], onProgress: (epoch: number, epochs: number) => void) => Promise<TrainResult>;
  createRecorder: () => VoiceRecorderLike;
  build: typeof buildPersonalRoot;
}

export const DEFAULT_CALIBRATION_DEPS: CalibrationDeps = {
  getStore: getPersonalStore,
  createListener: (o) => createListener(o),
  play: (v) => {
    void getAudioEngine().playVoicing(v);
    return 2;
  },
  unlockAudio: () => void getAudioEngine().unlock(),
  train: (examples, onProgress) => trainInBackground(examples, { onProgress }),
  createRecorder: () => new NoteRecorder(),
  build: buildPersonalRoot,
};

export interface CalibrationOverlayProps {
  open: boolean;
  onClose: () => void;
  /** Called before calibration takes the microphone (pause the app's own listening). */
  onMicStart?: () => void;
  /** Called when calibration has released the microphone. */
  onMicEnd?: () => void;
  /** Open straight on a part (default: the overview). */
  initialMode?: Mode;
  deps?: Partial<CalibrationDeps>;
}

type Mode = 'overview' | 'chords' | 'voice';

/** Plain privacy statement shown before anything starts (ADR 0019). */
export const PERSONAL_PRIVACY =
  'Everything stays on this device. For the chords, Harmonia keeps a few numbers describing each strum, never the sound. ' +
  'For your guitar’s voice, it keeps a short recording of each note so it can play it back. Nothing is uploaded, and you ' +
  'can delete it all in Settings.';

const GESTURE_HELP = 'With the guitar: pluck the low E twice to hear the shape, the high E twice for help, the B string twice to undo the last strum, the G string twice to skip.';

/** Decorative arch with six strings: "Lumen tunes the arch to your guitar". Static (no motion). */
function ArchCue({ lit = 0 }: { lit?: number }): ReactElement {
  return (
    <svg viewBox="0 0 120 70" className="mx-auto block h-20 w-auto" aria-hidden="true">
      <path d="M14 66 C14 18 106 18 106 66" className="fill-none stroke-brass" strokeWidth={3} />
      <path d="M22 66 C22 26 98 26 98 66" className="fill-none stroke-brass/40" strokeWidth={1} />
      {[0, 1, 2, 3, 4, 5].map((s) => (
        <line key={s} x1={35 + s * 10} x2={35 + s * 10} y1={30 - Math.abs(2.5 - s) * 2} y2={66} strokeWidth={s < 3 ? 1.4 : 1} className={s < lit ? 'stroke-amber-bright' : 'stroke-ivory/50'} />
      ))}
      <circle cx={60} cy={14} r={4} className="fill-amber-bright" />
    </svg>
  );
}

function Dots({ n, of }: { n: number; of: number }): ReactElement {
  return (
    <div className="flex flex-wrap gap-1.5" aria-hidden="true">
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={cx('size-3 rounded-full border border-brass/70', i < n ? 'bg-amber-bright' : 'bg-transparent')} />
      ))}
    </div>
  );
}

function micFailure(r: CaptureStartResult): string {
  if (r === 'denied') return 'Harmonia was not allowed to use the microphone. You can allow it in the browser settings and try again.';
  if (r === 'insecure-context') return 'The microphone only works on a secure (https) page.';
  return 'No microphone was available.';
}

// ------------------------------------------------------------------------------------------------ chords

function ChordCalibration({ deps, onMicStart, onMicEnd, onVoice, onBack }: { deps: CalibrationDeps; onMicStart?: () => void; onMicEnd?: () => void; onVoice: () => void; onBack: () => void }): ReactElement {
  const [s, dispatch] = useReducer(calibrationReducer, undefined, () => initialCalibration());
  const [resume, setResume] = useState<CalibrationProgress | null>(null);
  const [all, setAll] = useState(false);
  const [per, setPer] = useState(8);
  const stateRef = useRef(s);
  stateRef.current = s;
  const listener = useRef<CalibrationListener | null>(null);
  const store = useRef<PersonalStore | null>(null);
  const micOwned = useRef(false);
  const gestures = useMemo(createGestureDetector, []);
  const allId = useId();
  const step = currentStep(s);
  const stepName = step ? (step.kind === 'muted' ? 'muted strings' : step.voicing!.displayName) : '';

  useEffect(() => {
    let live = true;
    void deps.getStore().then(async (st) => {
      store.current = st;
      const p = (await st.getMeta(PERSONAL_META_KEYS.calibration)) as CalibrationProgress | undefined;
      if (live && p && typeof p.step === 'number') setResume(p);
    });
    return () => {
      live = false;
    };
  }, [deps]);

  // Latest hand-off callback in a ref, so a parent re-render never stops a running session.
  const micEnd = useRef(onMicEnd);
  micEnd.current = onMicEnd;
  const releaseMic = useCallback(() => {
    listener.current?.stop();
    listener.current = null;
    if (micOwned.current) {
      micOwned.current = false;
      micEnd.current?.();
    }
  }, []);
  useEffect(() => releaseMic, [releaseMic]);

  const play = useCallback(
    (v: Voicing | null | undefined) => {
      if (!v) return;
      const sec = deps.play(v);
      listener.current?.muteFor(sec + 0.3);
    },
    [deps],
  );

  const undo = useCallback(() => {
    const id = stateRef.current.keptIds.at(-1);
    if (id === undefined) return;
    dispatch({ type: 'undo' });
    void store.current?.deleteExample(id);
  }, []);

  const onGesture = useCallback(
    (g: Gesture) => {
      const cur = currentStep(stateRef.current);
      if (g.kind === 'hear') play(cur?.voicing);
      else if (g.kind === 'help') {
        dispatch({ type: 'help' });
        play(cur?.voicing);
      } else if (g.string === 4) undo();
      else if (g.string === 3) dispatch({ type: 'skip' });
    },
    [play, undo],
  );

  const onEvent = useCallback(
    (e: ListenEvent) => {
      if (e.type === 'onset' && e.kind === 'strum') gestures.strum(e.time);
      else if (e.type === 'note') {
        const g = gestures.note(e.midi, e.time);
        if (g) onGesture(g);
      } else if (e.type === 'chord') {
        const st = stateRef.current;
        const cur = currentStep(st);
        if (st.phase !== 'listening' || !cur) return;
        const j = judgeCalibrationStrum(e, cur);
        if (!j.keep) {
          if (j.reason !== 'pluck') dispatch({ type: 'rejected', reason: j.reason });
          return;
        }
        const stepIndex = st.step;
        void store.current
          ?.addExample({ label: cur.label, features: e.features!, kind: cur.kind, createdAt: new Date().toISOString() })
          .then((id) => {
            if (stateRef.current.step === stepIndex) dispatch({ type: 'kept', id });
          });
      }
    },
    [gestures, onGesture],
  );

  // Follow the step: expectation, and resumable progress.
  useEffect(() => {
    if (s.phase !== 'listening') return;
    listener.current?.setExpectation(step?.kind === 'muted' ? null : (step?.voicing ?? null));
    gestures.reset();
    const p: CalibrationProgress = { all: s.all, strumsPerChord: s.strumsPerChord, step: s.step, updatedAt: new Date().toISOString() };
    void store.current?.setMeta(PERSONAL_META_KEYS.calibration, { ...p, kept: s.kept, totalKept: s.totalKept });
  }, [s.phase, s.step, s.kept, s.all, s.strumsPerChord, s.totalKept, step, gestures]);

  // Every step done: release the microphone and train.
  useEffect(() => {
    if (s.phase !== 'training' || s.result) return;
    releaseMic();
    let live = true;
    void (async () => {
      try {
        const st = store.current ?? (await deps.getStore());
        const examples = (await st.listExamples()).map((x) => ({ features: x.features, label: x.label }));
        const result = await deps.train(examples, (epoch, epochs) => live && dispatch({ type: 'train-progress', epoch, epochs }));
        await st.saveModel(result.model);
        await st.setMeta(PERSONAL_META_KEYS.calibration, undefined);
        setActivePersonalModel(result.model);
        if (live) dispatch({ type: 'trained', result });
      } catch (err) {
        if (live) dispatch({ type: 'failed', message: err instanceof Error && /not enough/.test(err.message) ? 'There were not enough strums to learn from. Calibrate again with a few more.' : 'Training did not finish. Your strums are kept; try again.' });
      }
    })();
    return () => {
      live = false;
    };
  }, [s.phase, s.result, deps, releaseMic]);

  const start = async (fromResume: boolean): Promise<void> => {
    deps.unlockAudio();
    const r = fromResume && resume ? resume : null;
    const extra = r as (CalibrationProgress & { kept?: number; totalKept?: number }) | null;
    dispatch({
      type: 'configure',
      all: r ? r.all : all,
      strumsPerChord: r ? r.strumsPerChord : per,
      ...(r ? { resume: { step: r.step, kept: extra?.kept ?? 0, totalKept: extra?.totalKept ?? 0 } } : {}),
    });
    dispatch({ type: 'starting' });
    const st = store.current ?? (await deps.getStore());
    store.current = st;
    if (!r) await st.clearExamples();
    onMicStart?.();
    micOwned.current = true;
    const l = deps.createListener({ onEvent, config: { emitFeatures: true, personal: null, identify: 'off' } });
    listener.current = l;
    const res = await l.start();
    if (res !== 'granted') {
      releaseMic();
      dispatch({ type: 'failed', message: micFailure(res) });
      return;
    }
    dispatch({ type: 'started' });
  };

  if (s.phase === 'intro') {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-base text-ivory">
          Harmonia asks for each chord in turn. Strum it {per} times, mixing down and up strums, and it learns how that chord sounds on
          your guitar, with this microphone, in this room. About 10 minutes.
        </p>
        {resume ? (
          <div className={NEUTRAL_SLIP}>
            <p>You stopped part-way. Your strums so far are kept.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={BRASS_BUTTON} onClick={() => void start(true)}>
                Continue where I left off
              </button>
            </div>
          </div>
        ) : null}
        <label className={OVERLAY_CHOICE_ROW} htmlFor={allId}>
          <input id={allId} type="checkbox" className={OVERLAY_CHOICE_INPUT} checked={all} onChange={(e) => setAll(e.currentTarget.checked)} />
          <span>All 21 chords, not just the islands’ 11 (about 18 minutes)</span>
        </label>
        <fieldset className="flex flex-col">
          <legend className="mb-1 text-sm font-semibold text-ivory">Strums per chord</legend>
          <div className="flex flex-wrap gap-1">
            {[6, 8, 12].map((n) => (
              <label key={n} className={OVERLAY_CHOICE_ROW}>
                <input type="radio" name={`${allId}-per`} className={OVERLAY_CHOICE_INPUT} checked={per === n} onChange={() => setPer(n)} />
                <span>{n}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className={OVERLAY_MUTED}>{GESTURE_HELP}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BRASS_BUTTON} onClick={() => void start(false)}>
            {resume ? 'Start over' : 'Start listening'}
          </button>
          <button type="button" className={QUIET_BUTTON} onClick={onBack}>
            Back
          </button>
        </div>
      </div>
    );
  }

  if (s.phase === 'starting') return <p className="text-base text-ivory" role="status">Asking for the microphone…</p>;

  if (s.phase === 'listening' && step) {
    const prog = chordProgress(s);
    const status = `${step.kind === 'chord' ? `Chord ${prog.done + 1} of ${prog.total}: ` : ''}${stepName}, ${s.kept} of ${step.count} strums kept`;
    return (
      <div className="flex flex-col gap-3" data-testid="calibration-step">
        <LiveRegion message={status} />
        <div className={cx(GLASS_PANEL, 'flex flex-col gap-2 p-3')}>
          <p className="font-display text-2xl text-ivory">
            {step.kind === 'chord' ? `Strum ${stepName}` : step.kind === 'muted' ? 'Brush the muted strings' : `Play this shape on purpose: ${stepName}`}
          </p>
          <p className="text-sm text-ivory-dim">
            {step.kind === 'chord'
              ? `${step.count} times, mixing down and up strums. Let each one ring a moment.`
              : step.kind === 'muted'
                ? `Rest your fretting hand lightly across all six strings and strum ${step.count} times. This teaches Harmonia what “no chord” sounds like.`
                : `One finger is moved by a fret. Strum it ${step.count} times; it teaches Harmonia what “not quite” sounds like on your guitar.`}
          </p>
          {step.voicing ? (
            <div className="mx-auto w-40">
              <FretboardDiagram voicing={step.voicing} size="large" title={`${stepName} shape`} />
            </div>
          ) : (
            <ArchCue lit={0} />
          )}
          <Dots n={s.kept} of={step.count} />
          <p className="text-sm text-ivory" aria-hidden="true">
            {status}
          </p>
        </div>
        {s.rejected ? <p className={NEUTRAL_SLIP}>{rejectionText(s.rejected, stepName)}</p> : null}
        {s.help > 0 && step.voicing ? (
          <p className={CALM_SLIP}>
            {s.help === 1
              ? 'Listen to the shape, then strum it. Press each finger just behind the fret.'
              : 'If a string buzzes or is silent, press a little harder or arch the finger so it doesn’t touch the next string. You can also skip this chord.'}
          </p>
        ) : null}
        <p className={OVERLAY_MUTED}>{GESTURE_HELP}</p>
        <div className="flex flex-wrap gap-2">
          {step.voicing ? (
            <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/40')} onClick={() => play(step.voicing)}>
              Hear the shape
            </button>
          ) : null}
          <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/40')} disabled={s.kept === 0} onClick={undo}>
            Undo last strum
          </button>
          <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/40')} onClick={() => dispatch({ type: 'skip' })}>
            Skip this {step.kind === 'chord' ? 'chord' : 'step'}
          </button>
          <button
            type="button"
            className={QUIET_BUTTON}
            onClick={() => {
              releaseMic();
              onBack();
            }}
          >
            Pause (progress is kept)
          </button>
        </div>
      </div>
    );
  }

  if (s.phase === 'training') {
    const t = s.training;
    const pct = t && t.epochs > 1 ? Math.round((100 * t.epoch) / t.epochs) : 0;
    return (
      <div className="flex flex-col gap-3">
        <ArchCue lit={Math.round((pct / 100) * 6)} />
        <p className="text-base text-ivory" role="status">
          Lumen is tuning the arch to your guitar… {pct}%
        </p>
        <progress className="h-3 w-full accent-amber" max={100} value={pct} aria-label="Training progress" />
        <p className={OVERLAY_MUTED}>This takes a few seconds and happens on this device. The microphone is off.</p>
      </div>
    );
  }

  if (s.phase === 'results' && s.result) {
    const m = s.result.metrics;
    const chords = m.perClass.filter((c) => c.label !== 'other' && c.n > 0);
    return (
      <div className="flex flex-col gap-3" data-testid="calibration-results">
        <ArchCue lit={6} />
        <p className={CALM_SLIP} role="status">
          {personalModelLabel(s.result.model)}
        </p>
        <p className="text-sm text-ivory">
          Measured on strums Harmonia did not learn from. When this model is sure, it can settle a “didn’t catch that”; it never
          overrules a wrong note the listening engine heard clearly. Other guitars, microphones or rooms may score differently, so
          calibrate again if you change them.
        </p>
        <details className="rounded-xl border border-brass/25 px-3">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-ivory">Per chord</summary>
          <ul className="flex flex-col gap-1 pb-3 text-sm text-ivory-dim">
            {chords.map((c) => (
              <li key={c.label}>
                {c.label}: {c.correct} of {c.n} held-out strums right
              </li>
            ))}
            <li>
              Wrongly accepted as a chord: {Math.round(m.falseAcceptRate * 100)}% of {m.heldOut} held-out strums (
              {Math.round(m.otherFalseAcceptRate * 100)}% of {m.heldOutOther} “not a chord” strums)
            </li>
          </ul>
        </details>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BRASS_BUTTON} onClick={onVoice}>
            Record my guitar’s voice
          </button>
          <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/40')} onClick={() => dispatch({ type: 'reset' })}>
            Calibrate again
          </button>
          <button type="button" className={QUIET_BUTTON} onClick={onBack}>
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className={NEUTRAL_SLIP} role="status">
        {s.error ?? 'Something went wrong.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BRASS_BUTTON} onClick={() => dispatch({ type: 'reset' })}>
          Try again
        </button>
        <button type="button" className={QUIET_BUTTON} onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ voice

type VoicePhase = 'intro' | 'starting' | 'recording' | 'done' | 'error';

function VoiceRecording({ deps, onMicStart, onMicEnd, onBack }: { deps: CalibrationDeps; onMicStart?: () => void; onMicEnd?: () => void; onBack: () => void }): ReactElement {
  const [phase, setPhase] = useState<VoicePhase>('intro');
  const [recorded, setRecorded] = useState<number[]>([]);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<VoiceRecorderLike | null>(null);
  const cancelled = useRef(false);
  const skip = useRef(false);
  const snapshot = usePersonalSnapshot();

  useEffect(() => {
    let live = true;
    void deps.getStore().then(async (st) => {
      const roots = (await st.listVoiceRoots()) as { midi: number }[];
      if (live) setRecorded(roots.map((r) => r.midi));
    });
    return () => {
      live = false;
      cancelled.current = true;
      recorder.current?.stop();
    };
  }, [deps]);

  const finish = async (st: PersonalStore): Promise<void> => {
    recorder.current?.stop();
    recorder.current = null;
    onMicEnd?.();
    const roots = (await st.listVoiceRoots()) as PersonalVoiceRoot[];
    setPersonalVoiceBank(roots.length ? new PersonalVoiceBank(roots) : null);
    setPhase('done');
  };

  const start = async (): Promise<void> => {
    cancelled.current = false;
    setPhase('starting');
    const st = await deps.getStore();
    onMicStart?.();
    const rec = deps.createRecorder();
    recorder.current = rec;
    const r = await rec.start();
    if (r !== 'granted') {
      rec.stop();
      onMicEnd?.();
      setError(micFailure(r));
      setPhase('error');
      return;
    }
    setPhase('recording');
    const have = new Set(recorded);
    for (let i = 0; i < PERSONAL_VOICE_PLAN.length && !cancelled.current; i++) {
      const note = PERSONAL_VOICE_PLAN[i]!;
      if (have.has(note.midi)) continue;
      setIndex(i);
      setMessage(null);
      skip.current = false;
      for (;;) {
        if (cancelled.current || skip.current) break;
        setStatus(`Listening for ${note.name}`);
        const take = await rec.record({ onPluck: () => setStatus(`Recording ${note.name}… let it ring`) });
        if (cancelled.current || skip.current) break;
        if (!take) {
          setMessage(`Still listening for ${note.name}: ${note.instruction}.`);
          continue;
        }
        setStatus(`Checking ${note.name}…`);
        await new Promise((res) => setTimeout(res, 0)); // paint first
        const built = deps.build(take.samples, take.sampleRate, note.midi);
        if (!built.ok) {
          setMessage(rejectionMessage(built, note.name, noteName));
          continue;
        }
        const root: PersonalVoiceRoot = {
          midi: note.midi,
          sampleRate: built.root.sampleRate,
          pcm: floatToPcm16(built.root.samples),
          tuneCents: built.root.tuneCents,
          gain: built.root.gain,
          durationSec: built.root.durationSec,
          worstCents: built.root.pitchCheck.reduce((w, p) => Math.max(w, Math.abs(p.cents)), 0),
          recordedAt: new Date().toISOString(),
          version: PERSONAL_VOICE_VERSION,
        };
        await st.putVoiceRoot(root as unknown as { midi: number } & Record<string, unknown>);
        have.add(note.midi);
        setRecorded([...have]);
        setMessage(`${note.name} kept (tuned to within ${root.worstCents.toFixed(1)} cents).`);
        break;
      }
    }
    if (!cancelled.current) await finish(st);
  };

  const stop = (): void => {
    cancelled.current = true;
    recorder.current?.stop();
    recorder.current = null;
    onMicEnd?.();
    onBack();
  };

  const note = PERSONAL_VOICE_PLAN[index]!;
  if (phase === 'intro' || phase === 'starting') {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-base text-ivory">
          Pluck {PERSONAL_VOICE_PLAN.length} single notes, one at a time, and let each ring for about three seconds. Harmonia tunes
          each one, makes it ring on, and from then on can play with your guitar’s own sound. About 3 minutes.
        </p>
        <p className={OVERLAY_MUTED}>
          {recorded.length ? `${recorded.length} of ${PERSONAL_VOICE_PLAN.length} notes already recorded; only the rest are asked for. ` : ''}
          Tune your guitar first for the best result. A quiet room helps.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BRASS_BUTTON} disabled={phase === 'starting'} onClick={() => void start()}>
            {phase === 'starting' ? 'Asking for the microphone…' : 'Start recording'}
          </button>
          <button type="button" className={QUIET_BUTTON} onClick={onBack}>
            Back
          </button>
        </div>
      </div>
    );
  }
  if (phase === 'recording') {
    return (
      <div className="flex flex-col gap-3" data-testid="voice-step">
        <LiveRegion message={`${status}. ${recorded.length} of ${PERSONAL_VOICE_PLAN.length} notes recorded.`} />
        <div className={cx(GLASS_PANEL, 'flex flex-col gap-1 p-3')}>
          <p className="font-display text-2xl text-ivory">
            Pluck {note.name}: {note.instruction}
          </p>
          <p className="text-sm text-ivory-dim">Once, then let it ring without touching the string.</p>
          <p className="text-sm text-ivory" aria-hidden="true">
            {status}
          </p>
          <Dots n={recorded.length} of={PERSONAL_VOICE_PLAN.length} />
        </div>
        {message ? <p className={NEUTRAL_SLIP}>{message}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={cx(QUIET_BUTTON, 'border border-brass/40')}
            onClick={() => {
              skip.current = true;
            }}
          >
            Skip this note
          </button>
          <button type="button" className={QUIET_BUTTON} onClick={stop}>
            Stop (kept notes stay)
          </button>
        </div>
      </div>
    );
  }
  if (phase === 'done') {
    return (
      <div className="flex flex-col gap-3" data-testid="voice-done">
        <p className={CALM_SLIP} role="status">
          {recorded.length} of {PERSONAL_VOICE_PLAN.length} notes recorded and tuned. Notes without one of yours nearby play the
          recorded Martin guitar.
        </p>
        <label className={OVERLAY_CHOICE_ROW}>
          <input type="checkbox" className={OVERLAY_CHOICE_INPUT} checked={snapshot.voiceEnabled} disabled={recorded.length === 0} onChange={(e) => {
              const on = e.currentTarget.checked;
              void deps.getStore().then((st) => setVoiceEnabled(on, st));
            }} />
          <span>Play with my guitar’s sound</span>
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={QUIET_BUTTON} onClick={onBack}>
            Done
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className={NEUTRAL_SLIP} role="status">
        {error}
      </p>
      <button type="button" className={QUIET_BUTTON} onClick={onBack}>
        Back
      </button>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ overlay

function Part({ title, children }: { title: string; children: ReactNode }): ReactElement {
  const id = useId();
  return (
    <section aria-labelledby={id} className={OVERLAY_SECTION}>
      <h3 id={id} className={OVERLAY_HEADING}>
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * "Teach Harmonia your guitar" (ADR 0019): a self-contained overlay with two parts. The chord calibration trains a
 * personal model on the learner's strums (guitar-drivable after the start tap); the voice recording builds an
 * own-guitar sampled voice. Both are opt-in, local and deletable; the microphone starts only from a tap.
 */
export function CalibrationOverlay({ open, onClose, onMicStart, onMicEnd, initialMode = 'overview', deps: partial }: CalibrationOverlayProps): ReactElement | null {
  const deps = useMemo<CalibrationDeps>(() => ({ ...DEFAULT_CALIBRATION_DEPS, ...partial }), [partial]);
  const [mode, setMode] = useState<Mode>(initialMode);
  const snapshot = usePersonalSnapshot();
  const introRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (open) setMode(initialMode);
  }, [open, initialMode]);

  return (
    <Sheet open={open} title="Teach Harmonia your guitar" onClose={onClose} tone="glass" initialFocusRef={introRef}>
      <p ref={introRef} tabIndex={-1} className="font-display text-xl italic text-ivory focus:outline-none">
        Lumen tunes the arch to your guitar.
      </p>
      {mode === 'overview' ? (
        <div className="flex flex-col gap-4">
          <ArchCue lit={snapshot.model ? 6 : 0} />
          <p className={OVERLAY_MUTED}>{PERSONAL_PRIVACY}</p>
          <Part title="Your chords">
            <p className="text-sm text-ivory" data-testid="personal-model-label">
              {personalModelLabel(snapshot.model)}
            </p>
            <p className={OVERLAY_MUTED}>Strum each chord a few times so listening learns your guitar, microphone and room. About 10 minutes.</p>
            <div>
              <button type="button" className={BRASS_BUTTON} onClick={() => setMode('chords')}>
                {snapshot.model ? 'Calibrate again' : 'Teach my chords'}
              </button>
            </div>
          </Part>
          <Part title="Your guitar’s voice">
            <p className="text-sm text-ivory">
              {snapshot.voiceRoots ? `${snapshot.voiceRoots} of ${PERSONAL_VOICE_PLAN.length} notes recorded${snapshot.usage ? ` (${formatBytes(snapshot.usage.voiceBytes)})` : ''}.` : 'Not recorded yet: Harmonia plays a recorded Martin guitar.'}
            </p>
            <p className={OVERLAY_MUTED}>Record single notes so Harmonia plays with your guitar’s sound. About 3 minutes.</p>
            <div>
              <button type="button" className={BRASS_BUTTON} onClick={() => setMode('voice')}>
                {snapshot.voiceRoots ? 'Record the missing notes' : 'Record my guitar’s voice'}
              </button>
            </div>
          </Part>
        </div>
      ) : mode === 'chords' ? (
        <ChordCalibration deps={deps} onMicStart={onMicStart} onMicEnd={onMicEnd} onVoice={() => setMode('voice')} onBack={() => setMode('overview')} />
      ) : (
        <VoiceRecording deps={deps} onMicStart={onMicStart} onMicEnd={onMicEnd} onBack={() => setMode('overview')} />
      )}
    </Sheet>
  );
}
