import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { useApp, useCurrentVoicing, useDraftEntries, useNeighbors, usePreviousVoicing } from '../../app';
import { FIRST_CHANGE_ID, LISTENING_INVITATION, ONBOARDING_INVITATION, TOUCH_INVITATION } from '../../app';
import { getVoicing } from '../../catalog';
import { analyzeTransition } from '../../domain';
import { cx } from '../components';
import { isPlaybackActive } from '../shell/playback';
import { BRASS_BUTTON, GLASS_PANEL, QUIET_BUTTON } from './classes';
import { Constellation } from './Constellation';
import { EmptyDock, LegendButton, SkipIntroButton, StoryboardDock, TransitionDock } from './Dock';
import { SIDEWAYS_QUERY, TABLET_QUERY, WIDE_QUERY, useMediaQuery } from './hooks';
import { Instrument } from './Instrument';
import { alsoHeardAs, changingStrings, regionForVoicing, regionStyle, visibleNeighbors, voiceStates } from './model';
import { firstChangeInvitation } from './model/storyboard';
import { useListenFocus } from './listen/hooks';
import { ListenGlyph, ListeningBeta } from './listen/ListenControls';
import { HeardStrip, heardCaption } from './listen/HeardStrip';
import { Glyph } from './Glyph';
import { BLOCKED_SOUND_TEXT, MomentChip, Notice, SceneNotices } from './overlays/Notices';
import { PreviewCard } from './PreviewCard';
import { ForegroundFronds, PaperGrain, SceneBackdrop } from './SceneBackdrop';
import { PhraseRibbon, SceneControls } from './SceneControls';
import { TopBar } from './TopBar';
import type { MapDestination } from './TopBar';

/** Filter patch offered by "Broaden filters" (UI_BRIEF: allow four fingers, allow stretch). */
export const BROADEN_PATCH = { allowStretch: true, maxFingers: 4 } as const;

/** First-run storyboard: the invited chord (Em7) sits low on the ring, near the invitation and the neck. */
const STORYBOARD_PIN: Readonly<Record<string, number>> = { [FIRST_CHANGE_ID]: 4 };

/** How long a failed unlock may stay "locked" before the scene offers a recovery control, ms. */
const UNLOCK_GRACE_MS = 1500;

export interface ExploreWorldProps {
  destinations: MapDestination[];
  onOpenSettings: () => void;
}

/**
 * Explore as one illustrated scene (R2): the harmonic landscape above, the playable instrument below, the phrase
 * ribbon and five quiet controls at the bottom edge. Nothing plays on mount; the first touch on a string (or Play)
 * turns sound on inside that gesture. A wide phone held sideways puts a horizontal neck beside the landscape.
 */
export function ExploreWorld({ destinations, onOpenSettings }: ExploreWorldProps): ReactElement {
  const { state, actions } = useApp();
  const current = useCurrentVoicing();
  const previous = usePreviousVoicing();
  const neighbors = useNeighbors();
  const entries = useDraftEntries();
  const sideways = useMediaQuery(SIDEWAYS_QUERY);
  const wide = useMediaQuery(WIDE_QUERY) && !sideways;
  const tablet = useMediaQuery(TABLET_QUERY);
  const [focusCenter, setFocusCenter] = useState(0);
  const [unlockTried, setUnlockTried] = useState(false);
  const [recovery, setRecovery] = useState(false);
  /** The learner chose "Play on screen instead" in the first invitation (this session). */
  const [onScreen, setOnScreen] = useState(false);

  const step = state.onboarding.step;
  const preview = state.previewId ? getVoicing(state.previewId) ?? null : null;
  const visible = useMemo(
    () => visibleNeighbors(step, neighbors.suggestions, state.previousId),
    [step, neighbors.suggestions, state.previousId],
  );
  const previewSuggestion = preview ? visible.find((s) => s.voicing.id === preview.id) ?? null : null;
  const region = regionForVoicing(current);
  const transitionFrom = previous && previous.id !== current.id ? previous : null;
  const voices = useMemo(() => voiceStates(current, transitionFrom), [current, transitionFrom]);
  const changing = useMemo(() => (preview ? changingStrings(current, preview) : []), [current, preview]);
  const sounding = state.playing.kind !== 'none' || state.audio.playing;
  // Stop lives in the dock (Play turns into Stop) and Pause / Resume on the phrase ribbon: nothing floats over the
  // instrument while sound plays.
  const playbackActive = isPlaybackActive(state);
  const progressionActive = state.playing.kind === 'progression' || state.audio.paused;
  const audio = state.audio.status;
  const audioReady = audio === 'ready' || audio === 'playing';
  const unsupported = audio === 'unsupported';
  const reducedMotion = state.reducedMotion;
  const handedness = state.settings.handedness;
  const backId = state.history[state.history.length - 1];
  const backTo = backId !== undefined ? getVoicing(backId) : undefined;

  // ------------------------------------------------------------------ listening (ADR 0016)
  const listening = state.listening;
  const live = listening.status === 'live';
  // The listener expects the previewed chord (a strum that verifies it commits it), else the current one, and can name
  // any chord on screen: a small candidate set keeps the main thread light.
  const candidateIds = useMemo(
    () => [current.id, ...visible.map((s) => s.voicing.id).filter((id) => id !== current.id)],
    [current.id, visible],
  );
  useListenFocus({ expectation: state.previewId ?? current.id, candidates: candidateIds });
  const heard = listening.lastHeard;
  const heardHere = heard && (heard.expectedId === current.id || heard.expectedId === state.previewId) ? heard : null;
  const heardGlow = heardHere && heardHere.verdict === 'match' && heardHere.expectedId === current.id ? heardHere.seq : null;
  const heardMoveBloom = listening.heardMove && listening.heardMove.toId === current.id ? `heard-${listening.heardMove.seq}` : null;
  const touchMode = onScreen || listening.status === 'denied' || listening.status === 'unavailable';
  const invitation =
    step === 'touch'
      ? live || !touchMode
        ? ONBOARDING_INVITATION.touch
        : TOUCH_INVITATION
      : live && step === 'emerge'
        ? firstChangeInvitation(current, getVoicing(FIRST_CHANGE_ID))
        : live
          ? LISTENING_INVITATION[step]
          : undefined;
  const listenInvite =
    step !== 'touch' ? null : live ? (
      <div className={cx(GLASS_PANEL, 'flex items-center gap-1 py-0.5 pl-3 pr-1 text-[13px] text-ivory-dim')}>
        <Glyph name="listen" className="size-4 text-amber" /> Listening
        <ListeningBeta align="left" />
      </div>
    ) : touchMode ? null : (
      <div className={cx(GLASS_PANEL, 'flex flex-col items-center gap-1 px-4 pb-1.5 pt-3')} data-testid="listen-invite">
        <button
          type="button"
          className={BRASS_BUTTON}
          disabled={listening.status === 'starting'}
          onClick={() => void actions.startListening()}
        >
          <Glyph name="listen" className="size-5" />
          {listening.status === 'paused' ? 'Resume listening' : 'Listen to my guitar'}
        </button>
        <div className="flex items-center gap-1">
          <button type="button" className={cx(QUIET_BUTTON, 'text-sm')} onClick={() => setOnScreen(true)}>
            Play on screen instead
          </button>
          <ListeningBeta />
        </div>
      </div>
    );

  // A blocked unlock (status still locked shortly after a touch) gets an explicit recovery control.
  useEffect(() => {
    if (!unlockTried || audio !== 'locked') {
      setRecovery(false);
      return undefined;
    }
    const t = setTimeout(() => setRecovery(true), UNLOCK_GRACE_MS);
    return () => clearTimeout(t);
  }, [unlockTried, audio]);

  const unlockFirst = useCallback(
    (unlock: boolean) => {
      if (!unlock) return;
      setUnlockTried(true);
      void actions.enableSound({ announce: false }); // creates and resumes the AudioContext inside this gesture
    },
    [actions],
  );
  const onString = useCallback(
    (stringIndex: number, unlock: boolean) => {
      unlockFirst(unlock);
      void actions.playString(stringIndex);
    },
    [actions, unlockFirst],
  );
  const onStrum = useCallback(
    (unlock: boolean) => {
      unlockFirst(unlock);
      void actions.playCurrent();
    },
    [actions, unlockFirst],
  );
  const playCurrent = (): void => onStrum(!audioReady && audio === 'locked');

  const cancelPreview = useCallback(
    (refocus: boolean) => {
      const id = state.previewId;
      actions.cancelPreview();
      if (refocus && id) {
        requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`button[data-body="${id}"]`)?.focus());
      }
    },
    [actions, state.previewId],
  );

  // Escape cancels a preview (unless a dialog or menu handles it first).
  useEffect(() => {
    if (!state.previewId) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if ((e.target as Element | null)?.closest?.('[role="dialog"]')) return;
      e.preventDefault();
      cancelPreview(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [state.previewId, cancelPreview]);

  const commit = (): void => {
    void actions.commitPreview();
    setFocusCenter((n) => n + 1);
  };

  const dock = (() => {
    if (step !== 'done') {
      return (
        <StoryboardDock
          step={step}
          invitation={invitation}
          listen={listenInvite}
          onKeep={() => void actions.keepOnboardingPath()}
          onDecline={actions.declineOnboardingPath}
        />
      );
    }
    if (neighbors.suggestions.length === 0) {
      const canBroaden = !state.settings.allowStretch || state.settings.maxFingers < 4;
      return (
        <EmptyDock
          current={current}
          easier={neighbors.easier}
          excluded={neighbors.excluded}
          canBroaden={canBroaden}
          handedness={handedness}
          onEasier={(id) => void actions.selectVoicing(id)}
          onBroaden={() => void actions.updateSettings({ ...BROADEN_PATCH })}
        />
      );
    }
    if (transitionFrom) {
      return (
        <TransitionDock
          from={transitionFrom}
          to={current}
          movementCount={analyzeTransition(transitionFrom, current).movementCount}
          onPractice={() => actions.openPractice({ voicingId: current.id, fromVoicingId: transitionFrom.id })}
        />
      );
    }
    return null;
  })();

  const dockWithHeard =
    (listening.heardMove && listening.heardMove.toId === current.id) || heardHere ? (
      <div className="flex w-full flex-col items-center gap-1.5">
        <HeardStrip current={current} preview={preview} heard={heardHere} move={listening.heardMove} onUndo={actions.undoHeardMove} />
        {dock}
      </div>
    ) : (
      dock
    );

  const constellation = (
    <Constellation
      current={current}
      preview={previewSuggestion ? preview : null}
      suggestions={visible}
      voices={voices}
      changing={changing}
      pulse={state.pulse}
      sounding={sounding}
      reducedMotion={reducedMotion}
      handedness={handedness}
      emergingId={step === 'emerge' ? FIRST_CHANGE_ID : null}
      onPreview={(id) => (state.previewId === id ? cancelPreview(false) : void actions.previewVoicing(id))}
      onPlayCurrent={playCurrent}
      focusCenterToken={focusCenter}
      moment={state.newMarker ?? heardMoveBloom}
      heardGlow={heardGlow}
      regionId={region.id}
      pinned={step === 'emerge' || step === 'commit' ? STORYBOARD_PIN : undefined}
      alsoHeardAs={alsoHeardAs(current)}
      corner={
        step === 'done' ? (
          <LegendButton />
        ) : step === 'phrase' ? null : (
          <div className="flex items-center gap-1">
            <SkipIntroButton
              onSkip={() => {
                actions.skipOnboarding();
                setFocusCenter((n) => n + 1); // the button disappears: focus moves to the current chord
              }}
            />
            {step === 'choose' ? <LegendButton /> : null}
          </div>
        )
      }
      dock={wide ? null : dockWithHeard}
      renderPreview={(s) => (
        <PreviewCard
          from={current}
          suggestion={s}
          invitation={
            (live ? heardCaption(heardHere, current, preview) : null) ??
            (step === 'commit' ? (live ? LISTENING_INVITATION.commit : ONBOARDING_INVITATION.commit) : undefined)
          }
          canCompare={!unsupported}
          onCommit={commit}
          onCancel={() => cancelPreview(true)}
          onCompare={() => void actions.compare(current.id, s.voicing.id)}
          onPractice={() => actions.openPractice({ voicingId: s.voicing.id, fromVoicingId: current.id })}
        />
      )}
    />
  );

  const instrument = (
    <section
      aria-label="Instrument"
      className={cx(
        'relative z-20',
        sideways
          ? 'h-full min-w-0 flex-1'
          : wide
            ? 'min-h-0 w-full flex-1'
            : 'mx-auto w-full max-w-[26rem] min-h-[11.5rem] flex-1 px-1 md:max-w-[32rem]',
      )}
    >
      <Instrument
        voicing={current}
        preview={previewSuggestion ? preview : null}
        previous={transitionFrom}
        hint={step === 'emerge' ? getVoicing(FIRST_CHANGE_ID) ?? null : null}
        orientation={sideways ? 'landscape' : 'portrait'}
        handedness={handedness}
        showLabels={state.settings.showStringLabels}
        showNotes={state.settings.showPitchNames}
        pulse={state.pulse}
        sounding={sounding}
        reducedMotion={reducedMotion}
        audioReady={audioReady}
        heard={heardHere ? { seq: heardHere.seq, perString: heardHere.perString } : null}
        onString={onString}
        onStrum={onStrum}
        maxLane={wide ? 56 : tablet ? 68 : undefined}
      />
    </section>
  );

  const ribbon = (
    <PhraseRibbon
      entries={entries}
      savedCount={state.savedSequences.length}
      playingIndex={state.playing.kind === 'progression' ? state.playing.entryIndex : null}
      selectedKey={state.selectedEntryKey}
      bloom={state.bloom}
      onOpen={() => actions.navigate('phrase')}
      progression={progressionActive ? { paused: state.audio.paused, onPause: actions.pausePlayback, onResume: () => void actions.resumePlayback() } : null}
    />
  );

  const controls = (
    <SceneControls
      backLabel={backTo ? `Back to ${backTo.displayName}` : 'Back'}
      canBack={state.history.length > 0}
      onBack={actions.back}
      notesOn={state.settings.showPitchNames}
      onToggleNotes={() => void actions.updateSettings({ showPitchNames: !state.settings.showPitchNames })}
      onPlay={playCurrent}
      playDisabled={unsupported}
      playing={playbackActive}
      onStop={actions.stop}
      onPractice={() => actions.openPractice({ voicingId: current.id })}
      onAdd={() => actions.addToDraft()}
      ribbon={ribbon}
      vertical={sideways}
    />
  );

  // The scene's one h1, inside <main> so every piece of content sits in a landmark.
  const heading = <h1 className="sr-only">Explore</h1>;

  return (
    <div
      className="relative isolate h-full min-h-0 overflow-hidden text-ivory"
      style={regionStyle(region) as CSSProperties}
      data-testid="explore-world"
      data-region={region.id}
    >
      <SceneBackdrop region={region} />
      {/* One column that fits the screen; on very small or zoomed viewports it scrolls vertically (never sideways). */}
      <div className="relative flex h-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain" tabIndex={-1}>
        <TopBar
          title={region.name}
          destinations={destinations}
          onOpenSettings={onOpenSettings}
          onEnableSound={
            audio === 'locked'
              ? () => {
                  setUnlockTried(true);
                  void actions.enableSound();
                }
              : undefined
          }
          moment={<MomentChip />}
          listening={<ListenGlyph />}
          notices={
            // Notices sit in flow under the top bar (inside it on short screens), so they never cover a control.
            <SceneNotices
              extra={
                recovery ? (
                  <Notice
                    glyph="sound-off"
                    tone="warm"
                    action={
                      <button type="button" className={cx(BRASS_BUTTON, 'shrink-0 px-3 text-sm')} onClick={() => void actions.enableSound()}>
                        Try sound again
                      </button>
                    }
                  >
                    {BLOCKED_SOUND_TEXT}
                  </Notice>
                ) : null
              }
            />
          }
        />
        {sideways ? (
          <div className="relative flex min-h-[18rem] flex-1 gap-1 pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
            <main className="flex min-w-0 flex-1 gap-1">
              {heading}
              <div className="flex w-[48%] max-w-[26rem] min-w-0 flex-col">{constellation}</div>
              {instrument}
            </main>
            {controls}
          </div>
        ) : wide ? (
          <main className="relative mx-auto flex min-h-[30rem] w-full max-w-[100rem] flex-1 items-stretch gap-6 px-6 pb-2">
            {heading}
            <div className="flex min-w-0 flex-[1.4] flex-col">{constellation}</div>
            {/* desktop: the invitation and captions sit right beside the strings they talk about */}
            <div className="flex w-[min(25rem,29vw)] shrink-0 flex-col items-center gap-2 pt-2">
              {dockWithHeard && !previewSuggestion ? <div className="relative z-30 flex w-full justify-center">{dockWithHeard}</div> : null}
              {instrument}
            </div>
          </main>
        ) : (
          <main className="relative mx-auto flex min-h-[26rem] w-full max-w-[40rem] flex-1 flex-col md:max-w-[48rem]">
            {heading}
            {constellation}
            {instrument}
          </main>
        )}
        {sideways ? <div className="relative z-30 px-2 pb-[env(safe-area-inset-bottom)]">{ribbon}</div> : <ForegroundFronds />}
        {sideways ? null : controls}
      </div>
      <PaperGrain />
    </div>
  );
}
