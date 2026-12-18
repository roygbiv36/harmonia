/**
 * Listening in the app layer (ADR 0016): one listener for the whole app, its status in AppState, and what a heard
 * strum does in each place. Explore moves to a heard neighbor (with Undo) or commits a previewed chord; practice is
 * judged by listening (detected evidence, kept apart from self-report); discoveries, the phrase play-along and the
 * tuner subscribe to the raw events. The microphone opens only from start(), which the UI calls from a tap.
 *
 * Invariants:
 * - Every failure (denied, unavailable, insecure page, a lost microphone, the page hidden) drops back to touch with a
 *   calm one-line notice. Nothing ever blocks the touch path.
 * - The listener is muted whenever the app itself sounds (sequential listen/play), with a short tail after.
 * - `uncertain` is never called an error; a match is "sounds like", never "correct".
 */
import type { ListenEvent } from '../audio/listen';
import { getVoicing } from '../catalog';
import type { Settings } from '../persistence/types';
import type { PracticeEvent } from '../practice/types';
import { STANDARD_TUNING } from '../domain/pitch';
import { UNCERTAIN_TEXT, heardMoveText, looksOutOfTune, verdictText } from './listenFeedback';
import type { OnboardingEvent, OnboardingStep } from './onboarding';
import type { AppAction } from './reducer';
import type { AppListener, AppServices, AppState, HeardChord, ListenCycle, ListenFocus, ListeningStatus } from './types';

/** Identification must beat the runner-up by at least this score gap before Explore moves on its own. */
export const HEARD_MOVE_MIN_MARGIN = 0.15;
/** Clean change cycles a transition practice asks for. */
export const TRANSITION_CYCLES = 3;
/** Global tuning offset that triggers the tuner suggestion, cents. */
export const TUNER_OFFER_CENTS = 30;
/** Ignore input this long after the app's own sound stops (its ring-out tail), s. */
export const SELF_MUTE_TAIL_SEC = 0.3;

export const LISTEN_MESSAGES = {
  starting: 'Asking for the microphone…',
  live: 'Listening. Strum your guitar.',
  off: 'Listening is off. You can play on screen any time.',
  denied:
    'Harmonia can’t use the microphone, and that’s fine. Play on screen, or allow the microphone in your browser and try again.',
  unavailable: 'No microphone could be opened. You can keep playing on screen.',
  'insecure-context': 'Listening needs a secure (https) page. You can keep playing on screen.',
  hidden: 'Listening paused while Harmonia was in the background. Choose Resume listening to carry on.',
  'track-ended': 'The microphone stopped. Choose Resume listening when it is back, or play on screen.',
  interrupted: 'Your device interrupted listening. Choose Resume listening to carry on.',
  noteMic: 'Listening paused for note practice. Choose Resume listening afterwards.',
} as const;

export interface ListeningDeps {
  getState(): AppState;
  dispatch(action: AppAction): void;
  services(): AppServices | null;
  announce(message: string): void;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  onboard(event: OnboardingEvent): OnboardingStep | null;
  /** Select without audition (a heard move must not play over the learner's guitar). */
  selectQuietly(id: string): Promise<void>;
  commitPreview(): Promise<void>;
  practiceEvent(event: PracticeEvent): void;
  /** A practice reference is sounding (its sound is never the learner's attempt). */
  referencePlaying(): boolean;
  recordShapeHeard(voicingId: string): Promise<void>;
  /** Release the experimental single-note microphone (one microphone at a time). */
  releaseNoteMic(): void;
  /** Next sound-pulse sequence number (shared with the app's own pulses). */
  nextPulseSeq(): number;
  /** The game world hears a strum (ADR 0017): it decides what Lumen does. Optional for older harnesses. */
  onWorldChord?(heard: HeardChord): void;
  /** The game world hears a plucked note (runes listen for open strings). */
  onWorldNote?(midi: number, time: number): void;
  /** What the world expects to hear (the aimed stone, Lumen's chord, and the reachable stones). */
  worldFocus?(): ListenFocus | null;
}

export interface ListeningController {
  start(): Promise<void>;
  stop(): void;
  setFocus(focus: ListenFocus | null): void;
  setTunerOpen(open: boolean): void;
  subscribe(handler: (e: ListenEvent) => void): () => void;
  undoMove(): void;
  /** Re-evaluate the app's own sound (call after PLAYING / PLAYING_DONE / AUDIO_SNAPSHOT). */
  syncSelfMute(): void;
  /** Practice opened, restarted or closed: sync its listening state and the expectation. */
  syncPractice(): void;
  /** The scene's expectation may have changed (the world moved or aimed): re-apply it. */
  refreshFocus(): void;
  /** The experimental note practice wants its own microphone: pause listening first. */
  yieldToNoteMic(): void;
  handleHidden(): void;
  dispose(): void;
  readonly live: boolean;
}

/** Coarse 0…1 level from an RMS value (−60 dBFS → 0, −10 dBFS → 1), in quarter steps. */
export function levelStep(rms: number): number {
  if (!(rms > 0)) return 0;
  const db = 20 * Math.log10(rms);
  const x = Math.max(0, Math.min(1, (db + 60) / 50));
  return Math.round(x * 4) / 4;
}

export function createListeningController(deps: ListeningDeps): ListeningController {
  const { getState, dispatch, announce } = deps;
  let listener: AppListener | null = null;
  let live = false;
  let startToken = 0;
  let sceneFocus: ListenFocus | null = null;
  let tunerOpen = false;
  let appliedKey = '';
  let tunerApplied = false;
  let selfMuted = false;
  let seq = 0;
  let noteSeq = 0;
  let moveSeq = 0;
  let tunerOffered = false;
  const recent: HeardChord[] = [];
  const subscribers = new Set<(e: ListenEvent) => void>();

  const status = (): ListeningStatus => getState().listening.status;
  const setStatus = (s: ListeningStatus, notice?: string | null): void => dispatch({ type: 'LISTEN_STATUS', status: s, notice });

  // ------------------------------------------------------------------ expectation

  /** What the listener should expect now: the tuner, an open chord practice, else the scene's focus. */
  function target(): { expectation: string | null; candidates: string[] | null } {
    const st = getState();
    const p = st.practice;
    if (p && p.noteMidi === null && p.voicingId) {
      if (p.fromVoicingId) {
        const cycle = p.cycle ?? null;
        return {
          expectation: cycle?.expecting === 'to' ? p.voicingId : p.fromVoicingId,
          candidates: [p.fromVoicingId, p.voicingId],
        };
      }
      return { expectation: p.voicingId, candidates: null };
    }
    if (sceneFocus) return { expectation: sceneFocus.expectation, candidates: sceneFocus.candidates };
    if (st.route === 'world' && !st.lesson) {
      const f = deps.worldFocus?.();
      if (f) return { expectation: f.expectation, candidates: f.candidates };
    }
    // Never the whole catalog (too heavy per strum): the current chord and its near neighbours.
    return { expectation: st.currentId, candidates: null };
  }

  function apply(force = false): void {
    if (!listener) return;
    if (tunerOpen !== tunerApplied || force) {
      tunerApplied = tunerOpen;
      try {
        listener.setTunerMode(tunerOpen);
      } catch {
        // a broken listener never blocks the UI
      }
    }
    const t = target();
    const key = JSON.stringify(t);
    if (key === appliedKey && !force) return;
    appliedKey = key;
    try {
      listener.setExpectation(t.expectation);
      listener.setCandidates(t.candidates);
    } catch {
      // ignore
    }
  }

  // ------------------------------------------------------------------ self-playback

  function appSounding(st: AppState): boolean {
    return (st.playing.kind !== 'none' && !st.audio.paused) || st.audio.playing;
  }

  function syncSelfMute(): void {
    const sounding = appSounding(getState());
    if (sounding === selfMuted) return;
    selfMuted = sounding;
    if (listener && live) {
      try {
        listener.setMuted(sounding);
        if (!sounding) listener.muteFor(SELF_MUTE_TAIL_SEC);
      } catch {
        // ignore
      }
    }
    if (getState().listening.selfMuted !== sounding) dispatch({ type: 'LISTEN_SELF_MUTED', muted: live && sounding });
  }

  // ------------------------------------------------------------------ practice

  function syncPractice(): void {
    const p = getState().practice;
    if (p && p.noteMidi === null) {
      if (live && p.state.mic !== 'granted') {
        if (p.state.mic !== 'requesting') deps.practiceEvent({ type: 'MIC_REQUESTED' });
        deps.practiceEvent({ type: 'MIC_GRANTED' });
      } else if (!live && (p.state.mic === 'granted' || p.state.mic === 'requesting')) {
        deps.practiceEvent({ type: 'MIC_UNAVAILABLE' });
      }
      if (live && p.fromVoicingId && !p.cycle) {
        dispatch({ type: 'PRACTICE_CYCLE', cycle: { expecting: 'from', clean: 0, target: TRANSITION_CYCLES } });
      }
    }
    apply();
  }

  /** Make sure the practice is in its attempt phase: with listening the strum itself is the attempt. */
  function ensureAttempt(): boolean {
    const phase = getState().practice?.state.phase;
    if (phase === 'complete' || phase === 'idle' || phase === undefined) return false;
    if (phase === 'reference') deps.practiceEvent({ type: 'SKIP_REFERENCE' });
    if (phase === 'feedback') deps.practiceEvent({ type: 'REPEAT' });
    if (getState().practice?.state.phase === 'ready') deps.practiceEvent({ type: 'BEGIN_ATTEMPT' });
    return getState().practice?.state.phase === 'attempt';
  }

  function onPracticeChord(h: HeardChord): void {
    const p = getState().practice;
    if (!p || p.noteMidi !== null || deps.referencePlaying()) return;
    const to = getVoicing(p.voicingId);
    if (!to || p.state.mic !== 'granted') return;
    const from = p.fromVoicingId ? (getVoicing(p.fromVoicingId) ?? null) : null;
    if (!from) {
      if (h.expectedId !== to.id) return; // a stale expectation
      if (!ensureAttempt()) return;
      if (h.verdict === 'match') {
        deps.practiceEvent({ type: 'MIC_FEEDBACK', feedback: 'matched' });
        announce(`Sounds like ${to.displayName}. Heard by Harmonia.`);
        void deps.recordShapeHeard(to.id);
      } else if (h.verdict === 'close' || h.verdict === 'not-yet') {
        deps.practiceEvent({ type: 'MIC_FEEDBACK', feedback: 'retry' });
        announce(verdictText(h.verdict, h.perString, h.expectedId, null));
      } else {
        deps.practiceEvent({ type: 'MIC_FEEDBACK', feedback: 'uncertain' });
        announce(UNCERTAIN_TEXT);
      }
      return;
    }
    // Transition: count clean cycles (a heard match of `from`, then of `to`).
    const cycle: ListenCycle = p.cycle ?? { expecting: 'from', clean: 0, target: TRANSITION_CYCLES };
    const want = cycle.expecting === 'from' ? from : to;
    if (h.expectedId !== want.id) return;
    if (!ensureAttempt()) return;
    const setCycle = (c: ListenCycle): void => {
      dispatch({ type: 'PRACTICE_CYCLE', cycle: c });
      apply();
    };
    if (h.verdict === 'match') {
      if (cycle.expecting === 'from') {
        deps.practiceEvent({ type: 'MIC_FEEDBACK', feedback: 'listening' });
        setCycle({ ...cycle, expecting: 'to' });
        announce(`Heard ${from.displayName}. Now change to ${to.displayName}.`);
        return;
      }
      const clean = cycle.clean + 1;
      if (clean >= cycle.target) {
        setCycle({ ...cycle, clean, expecting: 'from' });
        deps.practiceEvent({ type: 'MIC_FEEDBACK', feedback: 'matched' });
        announce(`${clean} clean changes heard, ${from.displayName} to ${to.displayName}. Heard by Harmonia.`);
        void deps.recordShapeHeard(to.id);
        return;
      }
      deps.practiceEvent({ type: 'MIC_FEEDBACK', feedback: 'listening' });
      setCycle({ ...cycle, clean, expecting: 'from' });
      announce(`Clean change ${clean} of ${cycle.target}. Back to ${from.displayName}.`);
      return;
    }
    if (h.verdict === 'close' || h.verdict === 'not-yet') {
      if (cycle.expecting === 'from' && h.identifiedId === to.id) {
        announce(`That sounds like ${to.displayName}. Start each change from ${from.displayName}.`);
        return;
      }
      deps.practiceEvent({ type: 'MIC_FEEDBACK', feedback: 'retry' });
      const words = verdictText(h.verdict, h.perString, h.expectedId, cycle.expecting === 'to' ? from : null);
      if (cycle.expecting === 'to') {
        setCycle({ ...cycle, expecting: 'from' });
        announce(`${words} Start again from ${from.displayName}.`);
      } else {
        announce(words);
      }
      return;
    }
    deps.practiceEvent({ type: 'MIC_FEEDBACK', feedback: 'uncertain' });
    announce(UNCERTAIN_TEXT);
  }

  // ------------------------------------------------------------------ world / explore

  /**
   * The game world is in front and nothing else (practice, a lesson, the tuner, or an in-world overlay that set its own
   * scene focus, such as the songbook or the archipelago map) is listening.
   */
  function worldListening(st: AppState): boolean {
    return st.route === 'world' && !st.practice && !st.lesson && !tunerOpen && !sceneFocus;
  }

  async function onExploreChord(h: HeardChord): Promise<void> {
    const st = getState();
    if (st.route !== 'explore' || st.practice || st.lesson || tunerOpen) return;
    const current = getVoicing(st.currentId);
    if (!current) return;
    // A strum that verifies the previewed chord commits it.
    if (st.previewId && h.verdict === 'match' && h.expectedId === st.previewId) {
      const toId = st.previewId;
      await deps.commitPreview();
      dispatch({ type: 'LISTEN_MOVE', move: { seq: ++moveSeq, fromId: current.id, toId } });
      announce(`${heardMoveText(toId)}.`);
      return;
    }
    // A neighbor identified with a clear margin: move there (the learner can undo).
    const id = h.identifiedId;
    const candidates = sceneFocus?.candidates ?? [];
    if (id && id !== current.id && candidates.includes(id) && h.margin >= HEARD_MOVE_MIN_MARGIN) {
      await deps.selectQuietly(id);
      deps.onboard({ type: 'commit', id });
      dispatch({ type: 'LISTEN_MOVE', move: { seq: ++moveSeq, fromId: current.id, toId: id } });
      announce(`${heardMoveText(id)}. Undo is available.`);
      return;
    }
    if (h.verdict === 'match' && h.expectedId === current.id) {
      announce(`Sounds like ${current.displayName}.`);
      return;
    }
    const from = st.previewId && h.expectedId === st.previewId ? current : null;
    announce(verdictText(h.verdict, h.perString, h.expectedId, from));
  }

  /** A string a semitone off on an open string, twice in the last three strums, suggests tuning. */
  function maybeOfferTuner(h: HeardChord): void {
    recent.push(h);
    if (recent.length > 3) recent.shift();
    if (tunerOffered) return;
    const counts = new Map<number, number>();
    for (const r of recent) {
      const v = r.expectedId ? getVoicing(r.expectedId) : undefined;
      if (!v) continue;
      for (const sv of r.perString) if (looksOutOfTune(sv, v)) counts.set(sv.string, (counts.get(sv.string) ?? 0) + 1);
    }
    if ([...counts.values()].some((n) => n >= 2)) offerTuner();
  }

  function offerTuner(): void {
    if (tunerOffered) return;
    tunerOffered = true;
    dispatch({ type: 'LISTEN_TUNER_OFFER', on: true });
  }

  // ------------------------------------------------------------------ events

  function now(): number {
    return typeof performance !== 'undefined' ? performance.now() : 0;
  }

  function perfTime(t: number): number | null {
    try {
      return listener?.toPerformanceTime(t) ?? null;
    } catch {
      return null;
    }
  }

  function onEvent(e: ListenEvent): void {
    if (!live && e.type !== 'error') return;
    switch (e.type) {
      case 'level': {
        const level = levelStep(e.rms);
        if (level !== getState().listening.level) dispatch({ type: 'LISTEN_LEVEL', level });
        break;
      }
      case 'onset': {
        if (e.kind !== 'strum') break;
        const st = getState();
        const v = getVoicing(st.currentId);
        if (v) {
          // The strings vibrate in time with the heard strum (listener clock → performance clock).
          const strings = v.frets.flatMap((f, s) => (f === null ? [] : [s])).map((s, i) => ({ string: s, offset: i * 0.008 }));
          const at = perfTime(e.time) ?? now();
          dispatch({ type: 'PULSE', pulse: { seq: deps.nextPulseSeq(), voicingId: v.id, kind: 'strum', strings, at, lead: 0, heard: true } });
        }
        if (st.route === 'explore' && !st.practice && !tunerOpen) deps.onboard({ type: 'sound' });
        break;
      }
      case 'chord': {
        if (e.kind !== 'strum') break; // plucks are judged as notes, never as chords
        const identified = e.identified && e.identified.best !== 'unknown' ? e.identified.best : null;
        const heard: HeardChord = {
          seq: ++seq,
          time: e.time,
          at: perfTime(e.time),
          verdict: e.verdict,
          perString: e.perString,
          expectedId: e.expectedId,
          identifiedId: identified,
          margin: e.identified?.margin ?? 0,
          computeMs: e.computeMs,
        };
        dispatch({ type: 'LISTEN_HEARD', heard });
        try {
          performance.mark?.('harmonia:listen-analysis', { detail: { computeMs: e.computeMs } });
        } catch {
          // user timing is optional
        }
        maybeOfferTuner(heard);
        if (getState().practice) onPracticeChord(heard);
        else if (worldListening(getState()) && deps.onWorldChord) deps.onWorldChord(heard);
        else void onExploreChord(heard);
        break;
      }
      case 'note':
        if (!e.tuner) {
          dispatch({ type: 'LISTEN_NOTE', note: { seq: ++noteSeq, midi: e.midi, cents: e.cents, at: perfTime(e.time) } });
          if (worldListening(getState())) deps.onWorldNote?.(e.midi, e.time);
        }
        break;
      case 'tuning':
        dispatch({ type: 'LISTEN_TUNING', cents: e.offsetCents });
        if (Math.abs(e.offsetCents) > TUNER_OFFER_CENTS) offerTuner();
        break;
      case 'error':
        onError(e.reason);
        break;
      default:
        break;
    }
    for (const h of [...subscribers]) {
      try {
        h(e);
      } catch {
        // a throwing subscriber never stops listening
      }
    }
  }

  function onError(reason: keyof typeof LISTEN_MESSAGES): void {
    if (status() === 'starting') return; // start() reports its own result
    if (!live) return;
    live = false;
    const paused = reason === 'hidden' || reason === 'track-ended' || reason === 'interrupted';
    const next: ListeningStatus = paused ? 'paused' : reason === 'denied' ? 'denied' : 'unavailable';
    setStatus(next, LISTEN_MESSAGES[reason]);
    announce(LISTEN_MESSAGES[reason]);
    syncPractice();
  }

  // ------------------------------------------------------------------ lifecycle

  async function start(): Promise<void> {
    const s = deps.services();
    if (!s) return;
    const st = status();
    if (st === 'live' || st === 'starting') return;
    if (!s.createListener) {
      setStatus('unavailable', LISTEN_MESSAGES.unavailable);
      announce(LISTEN_MESSAGES.unavailable);
      return;
    }
    deps.releaseNoteMic();
    const token = ++startToken;
    try {
      listener ??= s.createListener({ onEvent });
    } catch {
      listener = null;
      setStatus('unavailable', LISTEN_MESSAGES.unavailable);
      announce(LISTEN_MESSAGES.unavailable);
      return;
    }
    setStatus('starting', null);
    announce(LISTEN_MESSAGES.starting);
    const l = listener;
    let result: Awaited<ReturnType<AppListener['start']>>;
    try {
      result = await l.start(); // the permission prompt happens here, inside the learner's tap
    } catch {
      result = 'unavailable';
    }
    if (token !== startToken || deps.services() !== s) {
      if (result === 'granted') l.stop();
      return;
    }
    if (result === 'granted') {
      live = true;
      selfMuted = false;
      setStatus('live', null);
      apply(true);
      syncSelfMute();
      announce(LISTEN_MESSAGES.live);
      const settings = getState().settings;
      const patch: Partial<Settings> = {};
      if (!settings.listening) patch.listening = true;
      if (!settings.listeningTipSeen) {
        patch.listeningTipSeen = true;
        dispatch({ type: 'LISTEN_TIP', on: true });
      }
      if (Object.keys(patch).length) void deps.updateSettings(patch);
      syncPractice();
      return;
    }
    const next: ListeningStatus = result === 'denied' ? 'denied' : 'unavailable';
    const message = LISTEN_MESSAGES[result];
    setStatus(next, message);
    announce(message);
    if (getState().settings.listening) void deps.updateSettings({ listening: false });
    syncPractice();
  }

  function release(): void {
    startToken++;
    live = false;
    selfMuted = false;
    appliedKey = '';
    try {
      listener?.stop();
    } catch {
      // ignore
    }
  }

  return {
    start,
    stop() {
      const was = status();
      release();
      if (was !== 'off') setStatus('off', null);
      if (getState().settings.listening) void deps.updateSettings({ listening: false });
      announce(LISTEN_MESSAGES.off);
      syncPractice();
    },
    setFocus(focus) {
      sceneFocus = focus;
      apply();
    },
    setTunerOpen(open) {
      tunerOpen = open;
      if (open) dispatch({ type: 'LISTEN_TUNER_OFFER', on: false });
      apply();
    },
    subscribe(handler) {
      subscribers.add(handler);
      return () => {
        subscribers.delete(handler);
      };
    },
    undoMove() {
      const st = getState();
      const move = st.listening.heardMove;
      if (!move) return;
      dispatch({ type: 'LISTEN_MOVE', move: null });
      if (st.currentId !== move.toId || st.history[st.history.length - 1] !== move.fromId) return;
      dispatch({ type: 'BACK' });
      announce(`Back to ${getVoicing(move.fromId)?.displayName ?? 'the chord before'}`);
    },
    syncSelfMute,
    syncPractice,
    refreshFocus: () => apply(),
    yieldToNoteMic() {
      if (!live && status() !== 'starting') return;
      release();
      setStatus('paused', LISTEN_MESSAGES.noteMic);
    },
    handleHidden() {
      if (!live && status() !== 'starting') return;
      release();
      setStatus('paused', LISTEN_MESSAGES.hidden);
      announce(LISTEN_MESSAGES.hidden);
      syncPractice();
    },
    dispose() {
      release();
      subscribers.clear();
      listener = null;
    },
    get live() {
      return live;
    },
  };
}

/** Open-string MIDI notes (for discoveries that listen for plucked open strings). */
export const OPEN_STRING_MIDI = STANDARD_TUNING.openMidi;
