/**
 * Side-effecting application actions. Every interaction with audio, the microphone and storage
 * lives here; the reducer (src/app/reducer.ts) stays pure.
 *
 * Invariants:
 * - Startup (attach) only reads storage and subscribes to the engine snapshot. It never unlocks
 *   or plays audio, never changes engine settings and never creates a microphone adapter.
 * - Persisted volume / mute are pushed to the engine immediately on change, and lazily (before
 *   any sound) after startup, so a muted learner is never surprised.
 * - The microphone is only requested by requestMic() with settings.experimentalMic on and an
 *   open single-note practice. It is released on closePractice, on visibility hidden, when the
 *   setting is turned off, and on dispose.
 * - Self-report and detected evidence are recorded separately.
 * - Explicit sound buttons (Play, Hear, Compare, strings, Play all) unlock audio from their own
 *   gesture; unlock() is the first await so it stays inside the gesture. Tile auditions never unlock.
 * - Interruptions pause a progression in place (state.playing.kind stays 'progression' and
 *   state.audio.paused is true); resumePlayback() continues it from a gesture.
 * - App updates are applied only via applyUpdate() (ADR 0010); nothing reloads on its own.
 */
import { CATALOG_VERSION, EXERCISES, VOICINGS, VOICING_IDS, getExercise, getVoicing } from '../catalog';
import type { DiscoveryMarkerId } from '../catalog/lessonTypes';
import { centsBetween, NoteStabilityGate } from '../audio/mic/stability';
import { planStrum, planString } from '../audio/strum';
import type { MicStartResult } from '../audio/mic/micAdapter';
import { easierAlternatives } from '../domain/neighbors';
import { preferredRootName } from '../domain/notes';
import { STANDARD_TUNING, pitchClassOf, soundingNotes } from '../domain/pitch';
import {
  addEntry,
  clampTempo,
  createSequence,
  moveEntry,
  removeEntry,
  renameSequence as renameSequenceDomain,
  setEntryBeats as setEntryBeatsDomain,
  setTempo as setSequenceTempo,
  validateSequence,
} from '../domain/sequence';
import { analyzeTransition } from '../domain/transitions';
import type { Sequence, Voicing } from '../domain/types';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../persistence/defaults';
import { exportSequencesJson, parseSequencesJson } from '../persistence/transfer';
import type { Settings } from '../persistence/types';
import { canSelfReport } from '../practice/machine';
import { MIN_PHRASE_LENGTH, markersForEvent, migrateExerciseProgress, type ProgressEvent } from '../practice/progress';
import type { ManualOutcome, PitchEstimate, PracticeEvent, PracticeTarget } from '../practice/types';
import { applyServiceWorkerUpdate, reloadPage } from './pwa';
import { createListeningController } from './listening';
import { createWorldController, worldListenFocus } from './world';

/** Actions after which the world's listening expectation may differ. */
const WORLD_FOCUS_ACTIONS = new Set<AppAction['type']>([
  'WORLD',
  'GAME_AIM',
  'SELECT',
  'BACK',
  'NAVIGATE',
  'NAVIGATE_BACK',
  'LESSON_OPEN',
  'LESSON_CLOSE',
  'LOADED',
  'SETTINGS',
]);
import { replayIntro } from '../game/world';
import { OPEN_STRINGS } from '../game/bridges';
import { islandForLesson } from '../game/islands';
import type { IslandId } from '../game/types';

/** G2: islands whose discovery is played in the world (openLesson walks there instead of opening a scene). */
const IN_WORLD_DISCOVERIES: ReadonlySet<IslandId> = new Set<IslandId>(['garden', 'hearths', 'observatory']);
import { songFromRoute } from '../game/islands/loom';
import type { OnboardingEvent, OnboardingStep } from './onboarding';
import { type AppAction, idlePracticeSession } from './reducer';
import { canAudition, selectDraftEntries, sharedPitchClasses } from './selectors';
import type {
  AppActions,
  AppMic,
  AppServices,
  AppState,
  ImportResult,
  PlayingKind,
  PracticeTargetInput,
  SelectOptions,
} from './types';

/** Minimum interval between detected-cents updates pushed to state, ms (feedback changes are immediate). */
export const CENTS_UPDATE_INTERVAL_MS = 100;
/** Duration of the single-note reference, seconds. */
export const NOTE_REFERENCE_SEC = 1.6;
/** Delay before a repeated identical announcement is re-inserted into the live region, ms. */
export const REANNOUNCE_DELAY_MS = 50;
/** Debounce before a tempo change restarts a playing progression, ms. */
export const TEMPO_RESTART_DEBOUNCE_MS = 300;

/** Announced when the device (not the learner) paused or suspended sound mid-playback. */
export const INTERRUPTED_MESSAGE = 'Sound was paused by your device. Choose Resume sound to continue.';
/** Announced when a progression was paused because Harmonia went to the background. */
export const BACKGROUND_PAUSED_MESSAGE = 'Paused while Harmonia was in the background. Choose Resume sound to continue.';

export interface AppControllerDeps {
  getState(): AppState;
  dispatch(action: AppAction): void;
}

export interface AppController {
  readonly actions: AppActions;
  /** Load persisted state with these services. Never touches audio output or the microphone. */
  attach(services: AppServices): Promise<void>;
  /** Visibility hidden: pause a progression (stop one-shots) and release the microphone. */
  handleVisibilityHidden(): void;
  /** Unmount: detach from the engine, stop sound, release the microphone. */
  dispose(): void;
}

/** "E2"-style name for a MIDI note. */
export function midiNoteName(midi: number): string {
  return `${preferredRootName(pitchClassOf(midi))}${Math.floor(midi / 12) - 1}`;
}

/** Default phrase name from its chord symbols, e.g. "Em – G – D". */
export function defaultPhraseName(entries: readonly { voicingId: string }[]): string {
  const names = entries.map((e) => getVoicing(e.voicingId)?.displayName ?? '?');
  const shown = names.slice(0, 4).join(' – ');
  return names.length > 4 ? `${shown} …` : shown || 'Untitled phrase';
}

function sameSequenceContent(a: Sequence, b: Sequence): boolean {
  return (
    a.name === b.name &&
    a.tempo === b.tempo &&
    a.entries.length === b.entries.length &&
    a.entries.every((e, i) => {
      const o = b.entries[i]!;
      return e.key === o.key && e.voicingId === o.voicingId && e.beats === o.beats;
    })
  );
}

async function orFallback<T>(p: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await p();
  } catch {
    return fallback;
  }
}

function practiceLabel(target: PracticeTarget): string {
  if (target.noteMidi !== undefined) return `the note ${midiNoteName(target.noteMidi)}`;
  const to = target.voicingId ? getVoicing(target.voicingId)?.displayName : undefined;
  const from = target.fromVoicingId ? getVoicing(target.fromVoicingId)?.displayName : undefined;
  return from ? `${from} to ${to ?? ''}` : (to ?? '');
}

/**
 * Creates the application controller: the {@link AppActions} plus lifecycle hooks used by
 * AppProvider. Actions are no-ops until attach() has been called.
 */
export function createAppController(deps: AppControllerDeps): AppController {
  const { getState } = deps;
  // Every change to what the app itself is playing re-evaluates the listener's self-mute (sequential listen/play).
  const dispatch = (action: AppAction): void => {
    deps.dispatch(action);
    if (action.type === 'PLAYING' || action.type === 'PLAYING_DONE' || action.type === 'AUDIO_SNAPSHOT') listening.syncSelfMute();
    // Lumen's stone is the current chord: a chord chosen outside the world (Library, a phrase, an easier shape) moves it.
    if ((action.type === 'SELECT' || action.type === 'BACK') && !world.busy) world.follow();
    if (WORLD_FOCUS_ACTIONS.has(action.type)) listening.refreshFocus();
  };

  let services: AppServices | null = null;
  let unsubscribeAudio: (() => void) | null = null;
  /** Incremented by every playback start/stop so stale completions are ignored. */
  let playToken = 0;
  /** Incremented when a practice session opens or closes (discards stale async results). */
  let practiceToken = 0;
  let mic: AppMic | null = null;
  let gate: NoteStabilityGate | null = null;
  /** True while a practice reference sounds: mic frames are ignored (sequential listen/play). */
  let referencePlaying = false;
  let lastCentsAt = Number.NEGATIVE_INFINITY;
  let settingsToken = 0;
  /** Markers already awarded or being awarded (guards against double awards from quick taps). */
  const awarded = new Set<DiscoveryMarkerId>();
  /** Pending re-insertion of a repeated announcement. */
  let announceTimer: ReturnType<typeof setTimeout> | null = null;
  /** Pending tempo-change restart of a playing progression. */
  let tempoTimer: ReturnType<typeof setTimeout> | null = null;
  /** A tempo change arrived while the progression was paused: resume restarts at the new tempo. */
  let tempoRestartPending = false;
  /** True while the app itself pauses the engine (so it is not reported as a device interruption). */
  let selfPausing = false;
  /** Persistent storage was already requested this session. */
  let persistRequested = false;
  /** Sequence number of sound pulses (audio-synchronised visuals). */
  let pulseSeq = 0;

  /**
   * Polite live-region message. A message identical to the current one is cleared first and
   * re-inserted on the next macrotask, so screen readers announce it again.
   */
  const announce = (message: string): void => {
    if (announceTimer !== null) {
      clearTimeout(announceTimer);
      announceTimer = null;
    }
    if (message !== '' && message === getState().announcement) {
      dispatch({ type: 'ANNOUNCE', message: '' });
      announceTimer = setTimeout(() => {
        announceTimer = null;
        dispatch({ type: 'ANNOUNCE', message });
      }, REANNOUNCE_DELAY_MS);
      return;
    }
    dispatch({ type: 'ANNOUNCE', message });
  };
  const practiceEvent = (event: PracticeEvent): void => dispatch({ type: 'PRACTICE_EVENT', event });

  // Listening (ADR 0016): one listener for the app. Created lazily by startListening() inside a tap.
  const listening = createListeningController({
    getState,
    dispatch,
    services: () => services,
    announce: (m) => announce(m),
    updateSettings: async (patch) => {
      if (services) await updateSettingsInternal(services, patch);
    },
    onboard: (e) => onboard(e),
    selectQuietly: (id) => selectInternal(id, { audition: false }),
    commitPreview: () => actions.commitPreview(),
    practiceEvent,
    referencePlaying: () => referencePlaying,
    recordShapeHeard: async (voicingId) => {
      const s = services;
      if (!s) return;
      try {
        dispatch({ type: 'PROGRESS_SHAPE', record: await s.repositories.progress.recordShapeHeard(voicingId, s.now()) });
      } catch {
        // progress is best effort
      }
    },
    releaseNoteMic: () => releaseMicForSession(),
    nextPulseSeq: () => ++pulseSeq,
    onWorldChord: (h) => world.heard(h),
    onWorldNote: (midi, time) => world.heardNote(midi, time),
    worldFocus: () => worldListenFocus(getState()),
  });

  // The game world (ADR 0017): Lumen's stone is the current chord; inputs become game commands.
  /** The world's last chord on screen, resolving when it has rung out (a creature answers after it). */
  let worldRing: Promise<void> = Promise.resolve();
  const world = createWorldController({
    getState,
    dispatch,
    services: () => services,
    announce: (m) => announce(m),
    selectQuietly: (id) => selectInternal(id, { audition: false }),
    strum: async (v, message) => {
      const s = services;
      if (!s) return;
      const started = startVoicing(s, v, true, message);
      worldRing = started.then(() => undefined);
      await started;
    },
    settle: () => Promise.race([worldRing, new Promise<void>((r) => setTimeout(r, 900))]),
    pluck: async (stringIndex, voicingId) => {
      // One string of the shape on screen (the open strings on a chordless landing). Starts and returns: the world
      // answers (a rune lights) with the sound, not after its ring-out.
      const s = services;
      const v = voicingId === null ? OPEN_STRINGS : getVoicing(voicingId);
      if (!s || !v || v.frets[stringIndex] === null || v.frets[stringIndex] === undefined) return;
      if (!(await prepareAudio(s, { unlock: true }))) return; // first await: stays inside the gesture
      if (isMuted()) {
        announce('Sound is muted.');
        return;
      }
      void track('string', () => s.audio.playString(v, stringIndex));
      emitPulse(s, v.id, 'string', planString(v, stringIndex, 0).map((n) => ({ string: n.string, offset: n.startTime })));
    },
    updateSettings: async (patch) => {
      if (services) await updateSettingsInternal(services, patch);
    },
    openDiscovery: async (lessonId) => {
      if (!services) return;
      if (getState().route !== 'journey') actions.navigate('journey');
      await actions.openLesson(lessonId);
    },
    // G2: an island solved in the world completes its discovery (detected evidence only when heard on the guitar).
    completeLesson: async (lessonId, evidence) => {
      if (services) await completeLessonInternal(services, lessonId, evidence);
    },
    // G3: the Loom keeps a woven route as a song (a saved sequence with the same voicing ids). The id comes from the route,
    // so keeping the same route again is a no-op; the songbook shows it like any saved phrase.
    keepSong: async (route) => {
      const s = services;
      if (!s || route.length === 0) return null;
      const seq = songFromRoute(route, { now: s.now(), tempo: getState().settings.tempo, catalogVersion: CATALOG_VERSION });
      const existing = getState().savedSequences.find((x) => x.id === seq.id);
      if (existing) return { id: existing.id, name: existing.name, created: false };
      try {
        await s.repositories.sequences.save(seq);
      } catch {
        announce('The song could not be kept. Please try again.');
        return null;
      }
      requestPersistenceOnce(s);
      await refreshSaved(s);
      dispatch({ type: 'BLOOM' });
      await award({ type: 'phrase-saved', length: seq.entries.length });
      return { id: seq.id, name: seq.name, created: true };
    },
  });

  // ----------------------------------------------------------------------------- audio helpers

  /** Push settings.volume / muted to the engine when they differ. */
  function syncEngineSettings(s: AppServices, settings: Settings = getState().settings): void {
    const snap = s.audio.getSnapshot();
    if (snap.volume !== settings.volume) s.audio.setVolume(settings.volume);
    if (snap.muted !== settings.muted) s.audio.setMuted(settings.muted);
  }

  /**
   * Gets the engine ready to sound. Locked audio is only unlocked when `unlock` is set (a
   * gesture that explicitly asks for sound); a suspended context is woken with unlock(), which
   * resumes the context without restarting a paused progression. Callers must not await
   * anything before calling this, so unlock() runs inside the gesture.
   */
  async function prepareAudio(s: AppServices, opts: { unlock?: boolean; quiet?: boolean } = {}): Promise<boolean> {
    syncEngineSettings(s);
    let status = s.audio.getSnapshot().status;
    if (status === 'unsupported') {
      if (!opts.quiet) announce('Sound is not available in this browser. Everything else still works.');
      return false;
    }
    if (status === 'locked') {
      if (!opts.unlock) {
        if (!opts.quiet) announce('Sound is off. Choose Enable sound first.');
        return false;
      }
      status = await s.audio.unlock();
      syncEngineSettings(s);
      if (status !== 'ready' && status !== 'playing') {
        if (!opts.quiet) announce('Sound could not be started. You can keep going without it.');
        return false;
      }
    }
    if (status === 'suspended') {
      await s.audio.unlock();
      syncEngineSettings(s);
      status = s.audio.getSnapshot().status;
      if (status !== 'ready' && status !== 'playing') {
        if (!opts.quiet) announce('Sound is paused by the device. Choose Resume sound to continue.');
        return false;
      }
    }
    return true;
  }

  function isMuted(): boolean {
    return getState().settings.muted;
  }

  /** Runs a playback, keeping `state.playing` accurate. Resolves when that playback ends. */
  async function track(kind: PlayingKind, start: (token: number) => Promise<void>): Promise<void> {
    const token = ++playToken;
    dispatch({ type: 'PLAYING', kind });
    try {
      await start(token);
    } catch {
      // Audio failures are never fatal for the UI.
    }
    if (token === playToken) dispatch({ type: 'PLAYING_DONE' });
  }

  function clearTempoRestart(): void {
    if (tempoTimer !== null) clearTimeout(tempoTimer);
    tempoTimer = null;
    tempoRestartPending = false;
  }

  function stopAudio(s: AppServices | null = services): void {
    if (!s) return;
    playToken++;
    referencePlaying = false;
    clearTempoRestart();
    s.audio.stop();
    dispatch({ type: 'PLAYING_DONE' });
  }

  /** Pause the engine on the app's behalf (not reported as a device interruption). */
  function pauseEngine(s: AppServices): void {
    selfPausing = true;
    try {
      s.audio.pause();
    } finally {
      selfPausing = false;
    }
  }

  function isAnythingPlaying(s: AppServices): boolean {
    return getState().playing.kind !== 'none' || s.audio.getSnapshot().playing;
  }

  /** Lights for a plan just handed to the engine: they follow its scheduled audio time (start delay + latency). */
  function emitPulse(s: AppServices, voicingId: string, kind: 'string' | 'strum', strings: { string: number; offset: number }[]): void {
    if (strings.length === 0) return;
    pulseSeq += 1;
    const lead = s.audio.audibleLead();
    const at = typeof performance !== 'undefined' ? performance.now() : 0;
    dispatch({ type: 'PULSE', pulse: { seq: pulseSeq, voicingId, kind, strings, at, lead: Number.isFinite(lead) ? lead : 0 } });
  }

  // ----------------------------------------------------------------------------- onboarding

  /**
   * Advances the first-run storyboard. Returns the new step when it changed (null otherwise). Reaching 'done' is
   * persisted once, so returning learners start in free exploration.
   */
  function onboard(event: OnboardingEvent): OnboardingStep | null {
    const before = getState().onboarding.step;
    if (before === 'done') return null;
    dispatch({ type: 'ONBOARDING', event });
    const after = getState().onboarding.step;
    if (after === before) return null;
    const s = services;
    if (after === 'done' && s && !getState().settings.onboardingDone) void updateSettingsInternal(s, { onboardingDone: true });
    return after;
  }

  // ----------------------------------------------------------------------------- markers

  async function award(event: ProgressEvent): Promise<void> {
    const s = services;
    if (!s) return;
    const already = new Set<DiscoveryMarkerId>([...getState().progress.markers.map((m) => m.id), ...awarded]);
    for (const id of markersForEvent(event, already)) {
      awarded.add(id);
      try {
        const at = s.now();
        if (await s.repositories.progress.awardMarker(id, at)) {
          dispatch({ type: 'MARKER_AWARDED', marker: { id, awardedAt: at } });
        }
      } catch {
        awarded.delete(id); // allow a later retry
      }
    }
  }

  // ----------------------------------------------------------------------------- playback

  /**
   * Starts strumming a voicing. Resolves once playback has started (or was skipped) with a
   * promise for its end, so callers can choose whether to wait for the ring-out.
   */
  async function startVoicing(s: AppServices, v: Voicing, loud: boolean, message?: string): Promise<Promise<void>> {
    // loud = an explicit Play gesture (unlocks); quiet = a tile audition (never unlocks).
    if (!(await prepareAudio(s, { quiet: !loud, unlock: loud }))) return Promise.resolve();
    if (isMuted()) {
      if (loud) announce('Sound is muted.');
      return Promise.resolve();
    }
    announce(message ?? `Playing ${v.displayName}`);
    const ended = track('voicing', () => s.audio.playVoicing(v));
    // Same plan (and default stagger) the engine schedules, so the lights follow the audio clock.
    emitPulse(s, v.id, 'strum', planStrum(v, 0).map((n) => ({ string: n.string, offset: n.startTime })));
    await award({ type: 'audition', voicingId: v.id });
    return ended;
  }

  async function selectInternal(id: string, opts: SelectOptions & { entryKey?: string | null }): Promise<void> {
    const s = services;
    const to = getVoicing(id);
    if (!s || !to) return;
    const fromId = getState().currentId;
    dispatch({ type: 'SELECT', id, entryKey: opts.entryKey ?? null });
    const from = getVoicing(fromId);
    const auditioning = opts.audition !== false && canAudition(getState());
    if (auditioning) await startVoicing(s, to, false); // started; do not wait for the ring-out
    else if (fromId !== id) announce(`${to.displayName} selected`);
    if (from && fromId !== id) {
      await award({
        type: 'transition',
        fromId,
        toId: id,
        sharedPitchClasses: sharedPitchClasses(from, to).length,
        movementCount: analyzeTransition(from, to).movementCount,
      });
    }
  }

  /**
   * Plays the draft from `startIndex` at the draft tempo. Beat entry indices are reported
   * relative to the whole draft. Resolves when that playback ends.
   */
  function startProgression(s: AppServices, startIndex: number, restart = false): Promise<void> {
    const all = selectDraftEntries(getState());
    const from = startIndex > 0 && startIndex < all.length ? startIndex : 0;
    const entries = all.slice(from);
    const tempo = getState().draft.tempo;
    clearTempoRestart();
    return track('progression', (token) => {
      // A restart keeps the current entry highlighted instead of flashing "no entry".
      if (restart) dispatch({ type: 'PLAY_BEAT', entryIndex: from, beat: 0 });
      return s.audio.playProgression(
        entries.map((e) => e.voicing),
        { tempo, beatsPerEntry: entries.map((e) => e.beats) },
        {
          onBeat: (b) => {
            if (token === playToken) dispatch({ type: 'PLAY_BEAT', entryIndex: b.entryIndex + from, beat: b.beat });
          },
        },
      );
    });
  }

  /** Restart the playing progression from its current entry (tempo change). */
  function restartProgressionFromCurrent(s: AppServices): void {
    void startProgression(s, getState().playing.entryIndex ?? 0, true);
  }

  /** Best effort, once per session, never blocking: ask the browser to keep our storage. */
  function requestPersistenceOnce(s: AppServices): void {
    if (persistRequested || !s.requestPersistentStorage) return;
    persistRequested = true;
    try {
      void s.requestPersistentStorage().catch(() => false);
    } catch {
      // unsupported: nothing to do
    }
  }

  // ----------------------------------------------------------------------------- draft & library

  function setDraft(draft: Sequence, extra: { editingSequenceId?: string | null; selectedEntryKey?: string | null } = {}): void {
    dispatch({ type: 'SET_DRAFT', draft, ...extra });
  }

  function stopProgressionIfPlaying(): void {
    if (getState().playing.kind === 'progression') stopAudio();
  }

  async function refreshSaved(s: AppServices): Promise<void> {
    try {
      dispatch({ type: 'SET_SAVED', sequences: await s.repositories.sequences.list() });
    } catch {
      // keep the current list
    }
  }

  // ----------------------------------------------------------------------------- microphone

  function stopMic(): void {
    const current = mic;
    mic = null;
    gate = null;
    lastCentsAt = Number.NEGATIVE_INFINITY;
    current?.stop();
  }

  /** Release the mic and reflect it in the practice state (manual path stays available). */
  function releaseMicForSession(message?: string): void {
    const wasLive = mic !== null;
    stopMic();
    const p = getState().practice;
    // Only single-note practice uses this microphone; chord practice is judged by the listener (ADR 0016).
    if (p && p.noteMidi !== null && (p.state.mic === 'granted' || p.state.mic === 'requesting')) {
      practiceEvent({ type: 'MIC_UNAVAILABLE' });
      if (message) announce(message);
    } else if (wasLive && message) {
      announce(message);
    }
  }

  async function recordNoteMatch(s: AppServices, midi: number): Promise<void> {
    try {
      dispatch({ type: 'PROGRESS_NOTE', record: await s.repositories.progress.recordNoteMatch(midi, s.now()) });
    } catch {
      // progress is best effort
    }
  }

  function onEstimate(s: AppServices, token: number, est: PitchEstimate, timeMs: number): void {
    const g = gate;
    if (token !== practiceToken || !g || referencePlaying) return;
    const before = getState().practice;
    if (!before || before.noteMidi === null) return;
    const feedback = g.push(est, timeMs);
    const cents =
      est.kind === 'pitched' && est.frequency !== null ? Math.round(centsBetween(est.frequency, g.targetMidi)) : null;
    const feedbackChanged = feedback !== before.micFeedback;
    if (feedbackChanged) practiceEvent({ type: 'MIC_FEEDBACK', feedback });
    if (feedbackChanged || timeMs - lastCentsAt >= CENTS_UPDATE_INTERVAL_MS) {
      lastCentsAt = timeMs;
      dispatch({ type: 'PRACTICE_CENTS', cents: Number.isFinite(cents) ? cents : null });
    }
    const after = getState().practice;
    if (before.state.phase !== 'complete' && after?.state.phase === 'complete' && after.state.evidence === 'detected') {
      announce(`Matched ${midiNoteName(g.targetMidi)}.`);
      void recordNoteMatch(s, g.targetMidi);
    } else if (feedbackChanged && feedback === 'retry') {
      announce('Not quite yet — try again when ready.');
    }
  }

  // ----------------------------------------------------------------------------- shapes & lessons

  async function recordShape(s: AppServices, voicingId: string, outcome: ManualOutcome): Promise<void> {
    try {
      dispatch({
        type: 'PROGRESS_SHAPE',
        record: await s.repositories.progress.recordShapeOutcome(voicingId, outcome, s.now()),
      });
    } catch {
      // progress is best effort
    }
  }

  function hasSavedPhrase(state: AppState): boolean {
    return state.savedSequences.some((seq) => seq.entries.length >= MIN_PHRASE_LENGTH);
  }

  async function completeLessonInternal(
    s: AppServices,
    exerciseId: string,
    evidence: 'self-report' | 'detected' = 'self-report',
  ): Promise<void> {
    const exercise = getExercise(exerciseId);
    if (!exercise) return;
    try {
      const record = await s.repositories.progress.completeExercise(exercise.id, exercise.version, evidence, s.now());
      dispatch({ type: 'PROGRESS_EXERCISE', record });
    } catch {
      announce('Progress could not be saved this time.');
      return;
    }
    world.lessonDone(exercise.id);
    await award({ type: 'exercise-complete', exerciseId: exercise.id });
    announce(`Discovery complete: ${exercise.title}`);
  }

  // ----------------------------------------------------------------------------- settings

  async function updateSettingsInternal(s: AppServices, patch: Partial<Settings>): Promise<void> {
    const prev = getState().settings;
    const next = sanitizeSettings(patch, prev);
    const token = ++settingsToken;
    dispatch({ type: 'SETTINGS', settings: next });
    if (next.volume !== prev.volume || next.muted !== prev.muted) syncEngineSettings(s, next);
    world.refresh(); // the neighbor filters shape the hub
    if (!next.experimentalMic && prev.experimentalMic) {
      releaseMicForSession('Microphone turned off. The buttons still work.');
    }
    try {
      const saved = await s.repositories.settings.update(patch);
      if (token === settingsToken) dispatch({ type: 'SETTINGS', settings: saved });
    } catch {
      announce('Settings could not be saved; they apply until you close the app.');
    }
  }

  // ----------------------------------------------------------------------------- catalog version

  /**
   * Compares the catalog version this device last saw with CATALOG_VERSION and records the
   * current one. Best effort: storage failures never block startup.
   */
  async function checkCatalogVersion(s: AppServices): Promise<void> {
    const meta = s.repositories.meta;
    if (!meta) return;
    try {
      const seen = await meta.getCatalogVersionSeen();
      if (services !== s || seen === CATALOG_VERSION) return;
      // TODO(ADR 0006 open question): run catalog migrations here when CATALOG_VERSION changes
      // (e.g. renamed or retired voicing ids in saved sequences and progress), using `seen` as
      // the previous version (null = first run on this device).
      await meta.setCatalogVersionSeen(CATALOG_VERSION);
    } catch {
      // best effort
    }
  }

  // ----------------------------------------------------------------------------- actions

  const actions: AppActions = {
    navigate(route) {
      if (!services || route === getState().route) return;
      if (isAnythingPlaying(services)) stopAudio();
      dispatch({ type: 'NAVIGATE', route });
    },

    navigateBack() {
      const s = services;
      if (!s) return;
      const state = getState();
      if ((state.route === 'world' || state.route === 'explore') && state.routeHistory.length === 0) return;
      if (isAnythingPlaying(s)) stopAudio(); // sound stops promptly when a scene is left
      dispatch({ type: 'NAVIGATE_BACK' });
    },

    async enableSound(opts = {}) {
      const s = services;
      if (!s) return;
      syncEngineSettings(s);
      const status = await s.audio.unlock();
      syncEngineSettings(s);
      if (opts.announce === false) return; // the play action that follows in this gesture speaks for itself
      if (status === 'ready' || status === 'playing') announce('Sound is on.');
      else if (status === 'unsupported') announce('Sound is not available in this browser. Everything else still works.');
      else announce('Sound could not be started yet. Try again.');
    },

    async selectVoicing(id, opts = {}) {
      await selectInternal(id, opts);
    },

    back() {
      const state = getState();
      const restored = state.history[state.history.length - 1];
      if (!services || restored === undefined) return;
      dispatch({ type: 'BACK' });
      const v = getVoicing(restored);
      if (v) announce(`Back to ${v.displayName}`);
    },

    async playCurrent() {
      onboard({ type: 'sound' });
      const s = services;
      const v = getVoicing(getState().currentId);
      if (!s || !v) return;
      await (await startVoicing(s, v, true));
    },

    async playVoicing(id) {
      const s = services;
      const v = getVoicing(id);
      if (!s || !v) return;
      await (await startVoicing(s, v, true));
    },

    async playString(stringIndex, voicingId) {
      const s = services;
      const v = getVoicing(voicingId ?? getState().currentId);
      if (!s || !v || !Number.isInteger(stringIndex) || stringIndex < 0 || stringIndex > 5) return;
      if (voicingId === undefined) onboard({ type: 'sound' });
      const fret = v.frets[stringIndex];
      if (fret === null || fret === undefined) {
        announce(`String ${6 - stringIndex} is muted, not played.`);
        return;
      }
      const ready = await prepareAudio(s, { unlock: true }); // first await: stays inside the gesture
      if (!ready || isMuted()) {
        if (ready) announce('Sound is muted.');
        return;
      }
      const note = soundingNotes(v).find((n) => n.string === stringIndex);
      announce(
        note ? `Playing string ${6 - stringIndex}, ${midiNoteName(note.midi)}` : `Playing string ${6 - stringIndex}`,
      );
      const playing = track('string', () => s.audio.playString(v, stringIndex));
      emitPulse(s, v.id, 'string', planString(v, stringIndex, 0).map((n) => ({ string: n.string, offset: n.startTime })));
      await award({ type: 'audition', voicingId: v.id });
      await playing;
    },

    async playOpenString(stringIndex) {
      const s = services;
      const midi = STANDARD_TUNING.openMidi[stringIndex];
      if (!s || midi === undefined || !Number.isInteger(stringIndex)) return;
      if (!(await prepareAudio(s, { unlock: true }))) return;
      if (isMuted()) {
        announce('Sound is muted.');
        return;
      }
      announce(`Playing open string ${6 - stringIndex}, ${midiNoteName(midi)}`);
      await track('string', () => s.audio.playNote(midi));
    },

    async compare(aId, bId) {
      const s = services;
      const a = getVoicing(aId);
      const b = getVoicing(bId);
      if (!s || !a || !b) return;
      if (!(await prepareAudio(s, { unlock: true }))) return;
      if (isMuted()) {
        announce('Sound is muted.');
        return;
      }
      announce(`Comparing ${a.displayName} and ${b.displayName}`);
      const playing = track('compare', () => s.audio.compare(a, b));
      await award({ type: 'compare', aId, bId });
      await playing;
    },

    stop() {
      if (!services) return;
      stopAudio();
      announce('Stopped');
    },

    pausePlayback() {
      const s = services;
      if (!s || getState().playing.kind !== 'progression' || s.audio.getSnapshot().paused) return;
      pauseEngine(s);
      announce('Paused');
    },

    async resumePlayback() {
      const s = services;
      if (!s) return;
      syncEngineSettings(s);
      let status = s.audio.getSnapshot().status;
      if (status === 'unsupported') {
        announce('Sound is not available in this browser. Everything else still works.');
        return;
      }
      if (status === 'locked' || status === 'suspended') {
        status = await s.audio.unlock(); // first await: stays inside the gesture
        syncEngineSettings(s);
      }
      if (status !== 'ready' && status !== 'playing') {
        announce('Sound could not be resumed yet. Try again in a moment.');
        return;
      }
      if (!s.audio.getSnapshot().paused) {
        announce('Sound is on.');
        return;
      }
      if (getState().playing.kind !== 'progression') {
        // A paused engine without a tracked progression: nothing to continue.
        stopAudio(s);
        announce('Sound is on.');
        return;
      }
      if (tempoRestartPending) {
        announce(`Resumed at ${getState().draft.tempo} BPM`);
        restartProgressionFromCurrent(s);
        return;
      }
      try {
        await s.audio.resume();
      } catch {
        // reported below
      }
      if (s.audio.getSnapshot().paused) announce('Sound could not be resumed yet. Try again in a moment.');
      else announce('Resumed');
    },

    addToDraft(voicingId) {
      const s = services;
      const state = getState();
      const id = voicingId ?? state.currentId;
      const v = getVoicing(id);
      if (!s || !v) return;
      setDraft(addEntry(state.draft, { key: s.newId(), voicingId: id }, s.now()));
      announce(`Added ${v.displayName} to your sequence`);
    },

    removeFromDraft(key) {
      const s = services;
      const state = getState();
      const entry = state.draft.entries.find((e) => e.key === key);
      if (!s || !entry) return;
      stopProgressionIfPlaying();
      setDraft(removeEntry(getState().draft, key, s.now()));
      announce(`Removed ${getVoicing(entry.voicingId)?.displayName ?? 'chord'} from your sequence`);
    },

    moveInDraft(key, toIndex) {
      const s = services;
      const state = getState();
      const entry = state.draft.entries.find((e) => e.key === key);
      if (!s || !entry) return;
      const next = moveEntry(state.draft, key, toIndex, s.now());
      if (next === state.draft) return;
      stopProgressionIfPlaying();
      setDraft(next);
      const position = next.entries.findIndex((e) => e.key === key) + 1;
      announce(`Moved ${getVoicing(entry.voicingId)?.displayName ?? 'chord'} to position ${position}`);
    },

    setEntryBeats(key, beats) {
      const s = services;
      const state = getState();
      const entry = state.draft.entries.find((e) => e.key === key);
      if (!s || !entry) return;
      const next = setEntryBeatsDomain(state.draft, key, beats, s.now());
      if (next === state.draft) return;
      stopProgressionIfPlaying();
      setDraft(next);
      const value = next.entries.find((e) => e.key === key)?.beats ?? entry.beats;
      announce(`${getVoicing(entry.voicingId)?.displayName ?? 'Chord'}: ${value} beat${value === 1 ? '' : 's'}`);
    },

    async inspectEntry(key) {
      const entry = getState().draft.entries.find((e) => e.key === key);
      if (!entry) return;
      await selectInternal(entry.voicingId, { audition: false, entryKey: key });
    },

    async setTempo(bpm) {
      const s = services;
      if (!s) return;
      const tempo = clampTempo(bpm);
      const draft = getState().draft;
      const next = setSequenceTempo(draft, tempo, s.now());
      if (next !== draft) {
        setDraft(next);
        if (getState().playing.kind === 'progression') {
          // Debounced: restart from the current entry at the new tempo once the control settles.
          if (tempoTimer !== null) clearTimeout(tempoTimer);
          const token = playToken;
          tempoTimer = setTimeout(() => {
            tempoTimer = null;
            if (services !== s || token !== playToken || getState().playing.kind !== 'progression') return;
            if (s.audio.getSnapshot().paused) tempoRestartPending = true;
            else restartProgressionFromCurrent(s);
          }, TEMPO_RESTART_DEBOUNCE_MS);
        }
      }
      if (getState().settings.tempo !== tempo) await updateSettingsInternal(s, { tempo });
    },

    async playDraft() {
      const s = services;
      if (!s) return;
      const entries = selectDraftEntries(getState());
      if (entries.length === 0) {
        announce('Your sequence is empty — add the current chord to start a phrase.');
        return;
      }
      if (!(await prepareAudio(s, { unlock: true }))) return;
      announce(`Playing your sequence at ${getState().draft.tempo} BPM`);
      await startProgression(s, 0);
    },

    async saveDraft(name) {
      const s = services;
      if (!s) return;
      const state = getState();
      const draft = state.draft;
      if (draft.entries.length === 0) {
        announce('Add a chord before saving.');
        return;
      }
      const existing =
        state.editingSequenceId !== null ? state.savedSequences.find((x) => x.id === state.editingSequenceId) : undefined;
      const finalName = name?.trim() || existing?.name || draft.name.trim() || defaultPhraseName(draft.entries);
      const id = state.editingSequenceId ?? draft.id;
      const seq: Sequence = {
        ...draft,
        id,
        name: finalName,
        entries: draft.entries.map((e) => ({ ...e })),
        createdAt: existing?.createdAt ?? draft.createdAt,
        updatedAt: s.now(),
        catalogVersion: CATALOG_VERSION,
      };
      try {
        await s.repositories.sequences.save(seq);
      } catch {
        announce('Your phrase could not be saved. Please try again.');
        return;
      }
      setDraft(seq, { editingSequenceId: id });
      requestPersistenceOnce(s);
      await refreshSaved(s);
      dispatch({ type: 'BLOOM' });
      announce(`Saved “${finalName}”`);
      await award({ type: 'phrase-saved', length: seq.entries.length });
      const lesson = getState().lesson;
      if (lesson && seq.entries.length >= MIN_PHRASE_LENGTH && getExercise(lesson.id)?.successMode === 'phrase-saved') {
        await completeLessonInternal(s, lesson.id);
      }
    },

    newDraft() {
      const s = services;
      if (!s) return;
      stopProgressionIfPlaying();
      const draft = createSequence({
        id: s.newId(),
        name: '',
        now: s.now(),
        catalogVersion: CATALOG_VERSION,
        tempo: getState().settings.tempo,
      });
      setDraft(draft, { editingSequenceId: null, selectedEntryKey: null });
      announce('Started a new, empty sequence');
    },

    async loadSequence(id, opts = {}) {
      const s = services;
      if (!s) return;
      const seq =
        getState().savedSequences.find((x) => x.id === id) ??
        (await orFallback(() => s.repositories.sequences.get(id), null));
      if (!seq) {
        announce('That sequence could not be found.');
        return;
      }
      if (isAnythingPlaying(s)) stopAudio();
      const entries = seq.entries.filter((e) => VOICING_IDS.has(e.voicingId)).map((e) => ({ ...e }));
      setDraft({ ...seq, entries }, { editingSequenceId: seq.id, selectedEntryKey: null });
      const route = opts.route === undefined ? 'world' : opts.route;
      if (route !== null) dispatch({ type: 'NAVIGATE', route });
      const dropped = seq.entries.length - entries.length;
      announce(
        dropped > 0
          ? `Loaded “${seq.name}”. ${dropped} shape${dropped === 1 ? ' is' : 's are'} no longer in the catalog and were left out.`
          : `Loaded “${seq.name}”`,
      );
    },

    async deleteSequence(id) {
      const s = services;
      if (!s) return;
      const seq = getState().savedSequences.find((x) => x.id === id);
      try {
        await s.repositories.sequences.remove(id);
      } catch {
        announce('That sequence could not be deleted. Please try again.');
        return;
      }
      await refreshSaved(s);
      const state = getState();
      if (state.editingSequenceId === id || state.draft.id === id) {
        // The draft keeps its chords but becomes a new, unsaved phrase.
        setDraft({ ...state.draft, id: s.newId() }, { editingSequenceId: null });
      }
      announce(seq ? `Deleted “${seq.name}”` : 'Deleted');
    },

    async renameSequence(id, name) {
      const s = services;
      if (!s) return;
      const seq = getState().savedSequences.find((x) => x.id === id);
      if (!seq) return;
      const renamed = renameSequenceDomain(seq, name, s.now());
      if (renamed === seq) return;
      try {
        await s.repositories.sequences.save(renamed);
      } catch {
        announce('The new name could not be saved. Please try again.');
        return;
      }
      await refreshSaved(s);
      const state = getState();
      if (state.editingSequenceId === id) setDraft({ ...state.draft, name: renamed.name });
      announce(`Renamed to “${renamed.name}”`);
    },

    exportSequences() {
      return exportSequencesJson(getState().savedSequences, CATALOG_VERSION);
    },

    async importSequences(json): Promise<ImportResult> {
      const s = services;
      if (!s) return { imported: 0, errors: ['Harmonia is still loading. Try again in a moment.'] };
      const parsed = parseSequencesJson(json);
      const errors = [...parsed.errors];
      const existing = new Map(getState().savedSequences.map((x) => [x.id, x]));
      let imported = 0;
      for (const raw of parsed.sequences) {
        const result = validateSequence(raw, VOICING_IDS);
        if (!result.ok) {
          errors.push(`“${raw.name || raw.id}” was skipped: ${result.issues.map((i) => i.message).join('; ')}.`);
          continue;
        }
        let value = result.value;
        const clash = existing.get(value.id);
        if (clash) {
          if (sameSequenceContent(clash, value)) {
            errors.push(`“${value.name}” is already in your library and was skipped.`);
            continue;
          }
          value = { ...value, id: s.newId() }; // never overwrite an existing sequence
        }
        try {
          await s.repositories.sequences.save(value);
          existing.set(value.id, value);
          imported++;
        } catch {
          errors.push(`“${value.name}” could not be saved.`);
        }
      }
      if (imported > 0) requestPersistenceOnce(s);
      await refreshSaved(s);
      announce(`Imported ${imported} sequence${imported === 1 ? '' : 's'}`);
      return { imported, errors };
    },

    async updateSettings(patch) {
      const s = services;
      if (!s) return;
      await updateSettingsInternal(s, patch);
    },

    dismissStorageWarning() {
      dispatch({ type: 'DISMISS_STORAGE_WARNING' });
    },

    dismissMarker() {
      dispatch({ type: 'DISMISS_MARKER' });
    },

    openPractice(target: PracticeTargetInput) {
      const s = services;
      if (!s) return;
      let practiceTarget: PracticeTarget;
      if ('noteMidi' in target) {
        if (!Number.isFinite(target.noteMidi)) return;
        practiceTarget = { noteMidi: target.noteMidi };
      } else {
        if (!getVoicing(target.voicingId)) return;
        const from = target.fromVoicingId ?? null;
        practiceTarget =
          from !== null && from !== target.voicingId && getVoicing(from)
            ? { voicingId: target.voicingId, fromVoicingId: from }
            : { voicingId: target.voicingId };
      }
      if (isAnythingPlaying(s)) stopAudio();
      stopMic();
      practiceToken++;
      dispatch({ type: 'PRACTICE_OPEN', session: idlePracticeSession() });
      practiceEvent({ type: 'START', target: practiceTarget, playReference: true });
      listening.syncPractice();
      announce(`Practice ${practiceLabel(practiceTarget)}`);
    },

    async practicePlayReference() {
      const s = services;
      const p = getState().practice;
      if (!s || !p) return;
      const token = practiceToken;
      const done = (): void => {
        if (token === practiceToken && getState().practice?.state.phase === 'reference') {
          practiceEvent({ type: 'REFERENCE_DONE' });
        }
      };
      const ok = await prepareAudio(s, { unlock: true });
      if (!ok || isMuted()) {
        if (ok) announce('Sound is muted. Continue when you are ready.');
        done();
        return;
      }
      let play: () => Promise<void>;
      if (p.noteMidi !== null) {
        const midi = p.noteMidi;
        play = () => s.audio.playNote(midi, NOTE_REFERENCE_SEC);
      } else {
        const to = getVoicing(p.voicingId);
        const from = p.fromVoicingId !== null ? getVoicing(p.fromVoicingId) : undefined;
        if (!to) return;
        play = from ? () => s.audio.compare(from, to) : () => s.audio.playVoicing(to);
      }
      announce('Playing the reference');
      referencePlaying = true;
      const playing = track(p.fromVoicingId !== null ? 'compare' : p.noteMidi !== null ? 'string' : 'voicing', play);
      if (p.noteMidi === null) await award({ type: 'audition', voicingId: p.voicingId });
      await playing;
      if (token === practiceToken) {
        referencePlaying = false;
        gate?.reset(); // the reference must never count towards the learner's note
      }
      done();
    },

    practiceSkipReference() {
      const s = services;
      if (!s || getState().practice?.state.phase !== 'reference') return;
      if (isAnythingPlaying(s)) stopAudio();
      practiceEvent({ type: 'SKIP_REFERENCE' });
    },

    practiceBeginAttempt() {
      const s = services;
      if (!s || getState().practice?.state.phase !== 'ready') return;
      if (isAnythingPlaying(s)) stopAudio();
      gate?.reset();
      lastCentsAt = Number.NEGATIVE_INFINITY;
      practiceEvent({ type: 'BEGIN_ATTEMPT' });
      announce('Your turn. Play when you are ready.');
    },

    async practiceManual(outcome) {
      const s = services;
      const p = getState().practice;
      if (!s || !p || !canSelfReport(p.state)) return;
      if (outcome === 'easier-shape') {
        const v = p.noteMidi === null ? getVoicing(p.voicingId) : undefined;
        const alt = v ? easierAlternatives(v, VOICINGS)[0] : undefined;
        if (!v || !alt) {
          announce(
            v
              ? `There is no easier shape for ${v.displayName} yet. You can keep practicing this one.`
              : 'There is no easier version of a single note.',
          );
          return;
        }
        if (isAnythingPlaying(s)) stopAudio();
        practiceEvent({ type: 'MANUAL', outcome: 'easier-shape' });
        gate?.reset();
        practiceEvent({
          type: 'START',
          target: p.fromVoicingId !== null ? { voicingId: alt.id, fromVoicingId: p.fromVoicingId } : { voicingId: alt.id },
          playReference: true,
        });
        listening.syncPractice();
        announce(`Switched to an easier shape: ${alt.displayName}`);
        await recordShape(s, v.id, 'easier-shape');
        return;
      }
      practiceEvent({ type: 'MANUAL', outcome });
      announce(outcome === 'got-it' ? 'Marked as got it.' : 'No problem. Take your time and try again.');
      if (p.noteMidi === null) await recordShape(s, p.voicingId, outcome);
    },

    practiceRepeat() {
      const p = getState().practice;
      if (!services || !p) return;
      gate?.reset();
      lastCentsAt = Number.NEGATIVE_INFINITY;
      practiceEvent({ type: 'REPEAT' });
    },

    closePractice() {
      const s = services;
      if (!s) return;
      stopAudio(s);
      stopMic();
      practiceToken++;
      if (getState().practice) {
        practiceEvent({ type: 'EXIT' });
        listening.syncPractice();
        announce('Practice closed');
      }
    },

    async requestMic() {
      const s = services;
      const state = getState();
      const p = state.practice;
      if (!s || !p || !state.settings.experimentalMic || p.noteMidi === null) return;
      if (p.state.mic === 'requesting' || p.state.mic === 'granted') return;
      listening.yieldToNoteMic(); // one microphone at a time
      const token = practiceToken;
      practiceEvent({ type: 'MIC_REQUESTED' });
      announce('Asking for the microphone…');
      const adapter = mic ?? s.createMic();
      mic = adapter;
      gate = new NoteStabilityGate({ targetMidi: p.noteMidi });
      lastCentsAt = Number.NEGATIVE_INFINITY;
      let result: MicStartResult;
      try {
        result = await adapter.start((est, t) => onEstimate(s, token, est, t), {
          onStopped: (reason) => {
            if (reason === 'manual' || token !== practiceToken || mic !== adapter) return;
            mic = null;
            gate = null;
            practiceEvent({ type: 'MIC_UNAVAILABLE' });
            announce('The microphone stopped. You can carry on with the buttons, or turn it on again.');
          },
        });
      } catch {
        result = 'unavailable';
      }
      if (token !== practiceToken || mic !== adapter || !getState().practice) {
        adapter.stop();
        return;
      }
      if (result === 'granted') {
        practiceEvent({ type: 'MIC_GRANTED' });
        announce('Listening. Play the note when you are ready.');
        return;
      }
      mic = null;
      gate = null;
      adapter.stop();
      if (result === 'denied') {
        practiceEvent({ type: 'MIC_DENIED' });
        announce('The microphone is not allowed. That is fine — use the buttons to continue.');
      } else {
        practiceEvent({ type: 'MIC_UNAVAILABLE' });
        announce('No microphone is available. You can continue with the buttons.');
      }
    },

    async openLesson(id) {
      const s = services;
      const exercise = getExercise(id);
      if (!s || !exercise) return;
      // G2: discoveries 3–5 are places in the world now (the Color Garden, Twin Hearths, the Observatory): opening one
      // walks Lumen there instead of opening the old scene.
      const place = islandForLesson(id);
      if (place && IN_WORLD_DISCOVERIES.has(place)) {
        if (getState().route !== 'world') actions.navigate('world');
        await world.visit(place);
        return;
      }
      dispatch({ type: 'LESSON_OPEN', id });
      announce(`Discovery: ${exercise.title}`);
      try {
        const record = await s.repositories.progress.recordExerciseSeen(exercise.id, exercise.version, s.now());
        dispatch({ type: 'PROGRESS_EXERCISE', record });
      } catch {
        // progress is best effort
      }
      // Opening a discovery starts one attempt (a session of it). Sequential with "seen" above,
      // since both update the same record.
      try {
        const record = await s.repositories.progress.incrementExerciseAttempt(exercise.id, exercise.version);
        dispatch({ type: 'PROGRESS_EXERCISE', record });
      } catch {
        // progress is best effort
      }
    },

    lessonGoTo(stepIndex) {
      if (!services) return;
      dispatch({ type: 'LESSON_STEP', stepIndex });
    },

    lessonChoose(choice) {
      if (!services) return;
      dispatch({ type: 'LESSON_CHOICE', choice });
    },

    async completeLesson(opts = {}) {
      const s = services;
      const state = getState();
      const lesson = state.lesson;
      const exercise = lesson ? getExercise(lesson.id) : undefined;
      if (!s || !lesson || !exercise) return;
      if (exercise.successMode === 'phrase-saved' && !hasSavedPhrase(state)) {
        announce(`Save a phrase of at least ${MIN_PHRASE_LENGTH} shapes to finish this discovery.`);
        return;
      }
      if (exercise.successMode === 'choice' && lesson.choice === null) {
        announce('Make your choice first. Any answer is fine.');
        return;
      }
      await completeLessonInternal(s, exercise.id, opts.evidence ?? 'self-report');
    },

    closeLesson() {
      const s = services;
      if (!s || !getState().lesson) return;
      if (isAnythingPlaying(s)) stopAudio();
      dispatch({ type: 'LESSON_CLOSE' });
    },

    applyUpdate() {
      const update = getState().update;
      if (update === 'none') return;
      if (services) stopAudio(services);
      releaseMicForSession();
      if (update === 'reload-needed') {
        reloadPage();
        return;
      }
      void applyServiceWorkerUpdate().catch(() => {
        announce('The update could not be applied. Try again later.');
      });
    },

    dismissUpdate() {
      dispatch({ type: 'UPDATE_DISMISS' });
    },

    async previewVoicing(id) {
      const s = services;
      const state = getState();
      const to = getVoicing(id);
      const from = getVoicing(state.currentId);
      if (!s || !to || !from || id === state.currentId) return;
      dispatch({ type: 'PREVIEW', id });
      onboard({ type: 'preview', id });
      const moves = analyzeTransition(from, to).movementCount;
      const shared = sharedPitchClasses(from, to).length;
      const message =
        `Previewing ${to.displayName}: ${moves === 0 ? 'no fingers move' : moves === 1 ? '1 finger moves' : `${moves} fingers move`}, ` +
        `${shared} shared note${shared === 1 ? '' : 's'}. Choose Move here to keep it, or cancel the preview.`;
      if (canAudition(getState())) await startVoicing(s, to, false, message); // started; never waits for the ring-out
      else announce(message);
    },

    async commitPreview() {
      const s = services;
      const id = getState().previewId;
      const to = id !== null ? getVoicing(id) : undefined;
      if (!s || id === null || !to) return;
      await selectInternal(id, { audition: false });
      onboard({ type: 'commit', id });
      announce(`Moved to ${to.displayName}`);
    },

    cancelPreview() {
      if (!services || getState().previewId === null) return;
      dispatch({ type: 'PREVIEW', id: null });
      onboard({ type: 'cancel-preview' });
      announce('Preview cancelled');
    },

    async skipOnboarding() {
      if (!services) return;
      if (onboard({ type: 'skip' }) === 'done') announce('Free exploration. Every chord nearby is open.');
    },

    async keepOnboardingPath() {
      const s = services;
      if (!s || getState().onboarding.step !== 'phrase') return;
      if (getState().draft.entries.length === 0) {
        for (const id of getState().onboarding.path) {
          if (getVoicing(id)) setDraft(addEntry(getState().draft, { key: s.newId(), voicingId: id }, s.now()));
        }
      }
      await actions.saveDraft();
      onboard({ type: 'keep-path' });
    },

    async declineOnboardingPath() {
      if (!services || getState().onboarding.step !== 'phrase') return;
      onboard({ type: 'decline-path' });
      announce('Not now. Your path is still yours to explore.');
    },

    async startListening() {
      await listening.start();
    },

    stopListening() {
      if (!services) return;
      listening.stop();
    },

    setListenFocus(focus) {
      listening.setFocus(focus);
    },

    setTunerOpen(open) {
      listening.setTunerOpen(open);
    },

    subscribeListen(handler) {
      return listening.subscribe(handler);
    },

    undoHeardMove() {
      if (!services) return;
      listening.undoMove();
    },

    dismissListenNotice(which = 'notice') {
      if (which === 'tip') dispatch({ type: 'LISTEN_TIP', on: false });
      else if (which === 'tuner') dispatch({ type: 'LISTEN_TUNER_OFFER', on: false });
      else dispatch({ type: 'LISTEN_NOTICE', notice: null });
    },

    async worldCommand(command) {
      if (!services) return;
      await world.command(command);
    },

    async worldGesture(gesture) {
      if (!services) return;
      await world.gesture(gesture);
    },

    async worldAsk(target) {
      if (!services) return;
      await world.ask(target);
    },

    async worldHint(target) {
      if (!services) return;
      await world.hint(target);
    },

    async worldTravel(exitId) {
      if (!services) return;
      await world.travel(exitId);
    },

    async worldVisit(islandId) {
      if (!services) return;
      await world.visit(islandId);
    },

    async worldSkipIntro() {
      if (!services) return;
      await world.skipIntro();
    },

    async replayIntroduction() {
      const s = services;
      if (!s) return;
      if (isAnythingPlaying(s)) stopAudio(s);
      dispatch({ type: 'REPLAY_INTRODUCTION' });
      world.replay(replayIntro(getState().world));
      announce('The introduction starts again at the Listening Arch. Strum your guitar, or touch a string.');
      if (getState().settings.onboardingDone) await updateSettingsInternal(s, { onboardingDone: false });
    },
  };

  return {
    actions,

    async attach(s) {
      services = s;
      unsubscribeAudio?.();
      let lastSnapshot = s.audio.getSnapshot();
      unsubscribeAudio = s.audio.subscribe((snapshot) => {
        if (services !== s) return;
        const prev = lastSnapshot;
        lastSnapshot = snapshot;
        dispatch({ type: 'AUDIO_SNAPSHOT', snapshot });
        const interrupted =
          !selfPausing &&
          prev.playing &&
          !snapshot.playing &&
          (snapshot.paused || (snapshot.status === 'suspended' && prev.status !== 'suspended'));
        if (interrupted) announce(INTERRUPTED_MESSAGE);
      });
      const repo = s.repositories;
      const [settings, savedSequences, exercises, shapes, markers, notes] = await Promise.all([
        orFallback(() => repo.settings.get(), { ...DEFAULT_SETTINGS }),
        orFallback(() => repo.sequences.list(), []),
        orFallback(() => repo.progress.listExercises(), []),
        orFallback(() => repo.progress.listShapes(), []),
        orFallback(() => repo.progress.listMarkers(), []),
        orFallback(() => repo.progress.listNoteExercises(), []),
      ]);
      if (services !== s) return; // disposed or replaced while loading
      const loadedWorld = await world.load(
        s,
        { exercises, onboardingDone: settings.onboardingDone },
        settings,
      );
      if (services !== s) return;
      for (const m of markers) awarded.add(m.id);
      const draft = createSequence({
        id: s.newId(),
        name: '',
        now: s.now(),
        catalogVersion: CATALOG_VERSION,
        tempo: settings.tempo,
      });
      dispatch({
        type: 'LOADED',
        settings,
        storageMode: repo.mode,
        savedSequences,
        progress: { exercises: migrateExerciseProgress(exercises, EXERCISES), shapes, markers, notes },
        draft,
        audio: s.audio.getSnapshot(),
        world: loadedWorld,
      });
      await checkCatalogVersion(s);
    },

    handleVisibilityHidden() {
      const s = services;
      if (!s) return;
      if (getState().playing.kind === 'progression') {
        // Keep the position: the learner resumes with "Resume sound" when back.
        // An already paused progression (by the learner or the device) stays as it is.
        if (!s.audio.getSnapshot().paused) {
          pauseEngine(s);
          announce(BACKGROUND_PAUSED_MESSAGE);
        }
      } else if (isAnythingPlaying(s)) {
        stopAudio(s);
      }
      if (mic !== null || (getState().practice?.noteMidi !== null && (getState().practice?.state.mic === 'granted' || getState().practice?.state.mic === 'requesting'))) {
        releaseMicForSession('The microphone was turned off while Harmonia was in the background.');
      }
      listening.handleHidden();
    },

    dispose() {
      const s = services;
      services = null;
      unsubscribeAudio?.();
      unsubscribeAudio = null;
      if (announceTimer !== null) clearTimeout(announceTimer);
      announceTimer = null;
      clearTempoRestart();
      stopMic();
      listening.dispose();
      practiceToken++;
      playToken++;
      s?.audio.stop();
    },
  };
}
