import { useId } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { LISTENING_LABEL, UNCERTAIN_TEXT, problemTexts, useApp } from '../../../app';
import type { PracticeSession } from '../../../app';
import { ListeningBeta } from '../listen/ListenControls';
import { getVoicing, VOICINGS } from '../../../catalog';
import { analyzeTransition, easierAlternatives } from '../../../domain';
import type { Voicing } from '../../../domain';
import { cx, FretboardDiagram, movementText, Sheet } from '../../components';
import { ART_BASE, BRASS_BUTTON, QUIET_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import { keepsPhrase, sameStringsPhrase } from '../model/harmony';
import { CALM_SLIP, NEUTRAL_SLIP, OVERLAY_MUTED } from './classes';
import { OverlayOrnament } from './OverlayOrnament';
import { PracticeSteps } from './PracticeSteps';
import { usePhaseFocus } from './usePhaseFocus';

/** Overlay title for a chord or transition practice. */
export function practiceTitle(to: Voicing, from: Voicing | null): string {
  return from ? `Practice ${from.displayName} to ${to.displayName}` : `Practice ${to.displayName}`;
}

/** Shown under the disabled "Easier shape" button when the catalog has no easier shape. */
export function noEasierShapeText(to: Voicing): string {
  return `There is no easier shape for ${to.displayName} yet — keep going with this one at your own pace.`;
}

/** Self-report wording: the learner's own report, never presented as something Harmonia heard. */
export const SELF_REPORT_TEXT = 'You marked this as got it. This is your own report, not something Harmonia heard.';

/** Detected wording (listening, ADR 0016): "sounds like", never "correct", with the beta caveat. */
export function detectedText(to: Voicing, from: Voicing | null, cycles: number | null): string {
  return from
    ? `Heard by Harmonia: ${cycles ?? 0} clean changes from ${from.displayName} to ${to.displayName}. Listening is in beta, so trust your ears too.`
    : `Heard by Harmonia: it sounds like ${to.displayName}. Listening is in beta, so trust your ears too.`;
}

/** A secondary action on glass: quiet with a fine brass rim. */
export const RIMMED_BUTTON = cx(QUIET_BUTTON, 'border border-brass/45 px-4');

/**
 * What listening says during an attempt (ADR 0016): listening / didn't catch that / per-string feedback / the clean
 * change count. Polite, never red: a miss is "not quite yet", with the string and the finger to move.
 */
function ListeningFeedback({ session, to, from }: { session: PracticeSession; to: Voicing; from: Voicing | null }): ReactElement {
  const { state } = useApp();
  const heard = state.listening.lastHeard;
  const cycle = session.cycle ?? null;
  const fb = session.micFeedback;
  const expecting = from && cycle?.expecting === 'from' ? from : to;
  const lines =
    fb === 'retry' && heard && (heard.expectedId === to.id || heard.expectedId === from?.id)
      ? problemTexts(heard.perString, heard.expectedId === to.id ? to : from!, heard.expectedId === to.id ? from : null)
      : [];
  const lead =
    fb === 'uncertain'
      ? UNCERTAIN_TEXT
      : fb === 'retry'
        ? lines.length
          ? 'Not quite yet:'
          : UNCERTAIN_TEXT
        : from
          ? cycle?.expecting === 'to'
            ? `Now change to ${to.displayName} and strum.`
            : `Strum ${from.displayName}, then change to ${to.displayName}.`
          : `Listening — strum ${to.displayName} when you are ready.`;
  return (
    <div className={cx(NEUTRAL_SLIP, 'flex flex-col gap-1.5')} data-testid="practice-listening" data-feedback={fb ?? 'none'}>
      <p className="flex items-center gap-2">
        <Glyph name="listen" className="size-5 shrink-0 text-amber" />
        <span>{lead}</span>
      </p>
      {lines.length ? (
        <ul className="flex flex-col gap-1 pl-7 text-[15px]" data-testid="practice-strings">
          {lines.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      ) : null}
      {from && cycle ? (
        <p className="pl-7 text-sm text-ivory-dim" data-testid="practice-cycles">
          Clean changes heard: {cycle.clean} of {cycle.target}
          {cycle.expecting === 'to' ? ` · listening for ${expecting.displayName}` : ''}
        </p>
      ) : null}
      <p className="flex items-center gap-1 pl-7 text-[12px] text-ivory-dim">
        <span>{LISTENING_LABEL}</span>
        <ListeningBeta align="left" />
      </p>
    </div>
  );
}

/** In-overlay Stop (the overlay is modal, so the scene's own Stop is out of reach while it is open). */
export function OverlayStop({ onStop }: { onStop: () => void }): ReactElement {
  return (
    <div>
      <button type="button" className={cx(RIMMED_BUTTON, 'pl-3 text-amber-bright')} onClick={onStop}>
        <Glyph name="stop" className="size-5" />
        Stop
      </button>
    </div>
  );
}

/** The shape on a small rosewood plaque (the same wood as the instrument), so practice looks like the world. */
export function WoodPlaque({
  children,
  caption,
  className,
  compact = false,
}: {
  children: ReactNode;
  caption?: string;
  className?: string;
  /** Narrow padding, for two plaques side by side on a phone. */
  compact?: boolean;
}): ReactElement {
  return (
    <figure className={cx('flex flex-col items-center', compact ? 'gap-1' : 'gap-1.5', className)}>
      {caption ? <figcaption className="font-display text-lg leading-tight font-semibold text-ivory">{caption}</figcaption> : null}
      <div
        className={cx(
          'relative w-full overflow-hidden rounded-2xl border border-brass/40 shadow-[inset_0_2px_10px_rgb(0_0_0/0.55),0_6px_20px_rgb(4_8_16/0.5)]',
          compact ? 'px-1 pt-1 pb-0.5' : 'px-3 pt-2 pb-1',
        )}
        style={{
          backgroundColor: '#3b2416',
          backgroundImage: `linear-gradient(180deg, rgb(11 20 36 / 0.25), rgb(11 20 36 / 0.45)), url(${ART_BASE}fretboard-wood.svg)`,
          backgroundSize: '100% 100%',
        }}
      >
        {children}
      </div>
    </figure>
  );
}

/**
 * Larger text inside a diagram drawn narrow (two side by side): string labels, pitch names, finger numbers
 * and fret numbers, in diagram units. At 390 px wide a diagram renders at about 0.65×, so labels come out near 14 px
 * and finger numbers near 13 px (≥ 11 px at 320 px). The geometry and the cues are FretboardDiagram's own.
 */
const COMPACT_DIAGRAM =
  '[&_[data-lane=label]]:text-[22px] [&_[data-lane=number]]:text-[18px] [&_[data-lane=pitch]]:text-[19px] ' +
  '[&_[data-dot]_text]:text-[20px] [&_[data-barre]_text]:text-[20px] [&_[data-lifted]_text]:text-[19px] ' +
  '[&_[data-fret-number]]:text-[18px] [&_[data-fret-number].font-semibold]:text-[14px]';

/** "1 finger moves · keeps E, G, B · 5 strings stay the same", with the color key in words. */
export function transitionSummaryText(from: Voicing, to: Voicing): string {
  return `${movementText(analyzeTransition(from, to).movementCount)} · ${keepsPhrase(from, to)} · ${sameStringsPhrase(from, to)}`;
}

function TransitionSummary({ from, to }: { from: Voicing; to: Voicing }): ReactElement {
  return (
    <div className="flex flex-col items-center gap-0.5 text-center">
      <p className="text-sm font-semibold text-ivory">{transitionSummaryText(from, to)}</p>
      <p className="text-sm text-ivory-dim">
        <span className="text-amber-bright">Amber fingers</span> stay put; <span className="text-rose-light">rose diamonds</span> mark what
        changes.
      </p>
    </div>
  );
}

/**
 * Chord / transition practice as a quiet overlay. Steps: optional reference (Play reference / Skip) → Ready →
 * attempt (Got it / Try again / Easier shape) → complete. Feedback is never red and the wording is self-report.
 * Closing (Escape, Close, backdrop, Done) stops sound.
 */
export function PracticeOverlay(): ReactElement | null {
  const { state, actions } = useApp();
  const session = state.practice;
  const to = session && session.noteMidi === null ? getVoicing(session.voicingId) : undefined;
  const from = session && to && session.fromVoicingId !== null ? (getVoicing(session.fromVoicingId) ?? null) : null;
  const open = session !== null && to !== undefined;
  return (
    <Sheet
      open={open}
      title={to ? practiceTitle(to, from) : 'Practice'}
      onClose={actions.closePractice}
      wide={state.orientation === 'landscape' || from !== null}
      tone="glass"
      ornament={<OverlayOrnament />}
    >
      {session && to ? <PracticeBody session={session} to={to} from={from} /> : null}
    </Sheet>
  );
}

function PracticeBody({ session, to, from }: { session: PracticeSession; to: Voicing; from: Voicing | null }): ReactElement {
  const { state, actions } = useApp();
  const { settings } = state;
  const reasonId = useId();
  const phase = session.state.phase;
  const phaseRef = usePhaseFocus<HTMLDivElement>(`${phase}:${to.id}:${from?.id ?? ''}`);
  const easier = easierAlternatives(to, VOICINGS);
  const playing = state.playing.kind !== 'none';
  const sounding = playing || state.audio.playing;
  const unsupported = state.audio.status === 'unsupported';
  const landscape = state.orientation === 'landscape';
  const listening = state.listening.status === 'live' && session.state.mic === 'granted';
  const canListen = !listening && state.listening.status !== 'starting';
  const evidence = session.state.evidence;
  const diagramProps = {
    orientation: state.orientation,
    handedness: settings.handedness,
    showPitchNames: settings.showPitchNames,
    showStringLabels: settings.showStringLabels,
  } as const;

  return (
    // Landscape: the shapes on the left, the steps beside them, so a phone held sideways needs no scrolling.
    <div
      className={
        landscape
          ? from
            ? // Tall landscape windows (desktops) have room to set the pair larger above the steps.
              'grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start gap-5 [@media(min-height:720px)]:grid-cols-1 [@media(min-height:720px)]:gap-4'
            : 'grid grid-cols-2 items-start gap-5'
          : cx('flex flex-col', from ? 'gap-3' : 'gap-4')
      }
    >
      {from ? (
        <div className="flex flex-col gap-2">
          {/* Both diagrams reserve the cue lane so they share one viewBox and scale identically. They always sit side by
              side, so From and To are seen together; the plaques are narrow, so the diagrams' labels and finger numbers
              are drawn larger (COMPACT_DIAGRAM) to stay ≥ 11 px. */}
          <div className={cx('grid grid-cols-2 items-start', landscape ? 'gap-2 sm:gap-4' : 'gap-2', COMPACT_DIAGRAM)}>
            <WoodPlaque caption={`From ${from.displayName}`} compact={!landscape}>
              <FretboardDiagram
                voicing={from}
                title={`From: ${from.displayName} chord diagram`}
                listLabel={`From ${from.displayName}, string by string, low E first`}
                reserveCueLane
                {...diagramProps}
              />
            </WoodPlaque>
            <WoodPlaque caption={`To ${to.displayName}`} compact={!landscape}>
              <FretboardDiagram voicing={to} previous={from} title={`To: ${to.displayName} chord diagram`} reserveCueLane {...diagramProps} />
            </WoodPlaque>
          </div>
          <TransitionSummary from={from} to={to} />
        </div>
      ) : (
        <WoodPlaque className={landscape ? 'mx-auto w-full max-w-[16rem]' : 'mx-auto w-full max-w-[17rem]'}>
          <FretboardDiagram
            voicing={to}
            {...diagramProps}
            svgClassName={landscape ? 'block h-[clamp(11rem,calc(100dvh-10rem),19rem)] w-auto max-w-full mx-auto' : undefined}
          />
        </WoodPlaque>
      )}

      <div ref={phaseRef} className="flex flex-col gap-4">
        <PracticeSteps phase={phase} />

        {sounding ? <OverlayStop onStop={actions.stop} /> : null}

        {canListen && (phase === 'ready' || phase === 'attempt' || phase === 'feedback') ? (
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/40 pl-2.5 text-sm text-amber-bright')} onClick={() => void actions.startListening()}>
              <Glyph name="listen" className="size-5" />
              {state.listening.status === 'paused' ? 'Resume listening' : 'Let Harmonia listen'}
            </button>
            <ListeningBeta align="left" />
          </div>
        ) : null}

        {phase === 'reference' ? (
          <div className="flex flex-col gap-3">
            <p className="text-base text-ivory">
              {from ? `Listen to ${from.displayName} then ${to.displayName} first, if you like.` : `Listen to ${to.displayName} first, if you like.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" data-primary className={BRASS_BUTTON} disabled={playing || unsupported} onClick={() => void actions.practicePlayReference()}>
                <Glyph name="play" className="size-5" />
                Play reference
              </button>
              <button type="button" className={RIMMED_BUTTON} onClick={actions.practiceSkipReference}>
                Skip
              </button>
            </div>
          </div>
        ) : null}

        {listening && phase !== 'complete' ? <ListeningFeedback session={session} to={to} from={from} /> : null}

        {phase === 'ready' ? (
          <div className="flex flex-col gap-3">
            <p className="text-base text-ivory">
              {from
                ? `Start on ${from.displayName}. When you are ready, change to ${to.displayName}.`
                : `Place your fingers for ${to.displayName}. Take your time.`}
              {listening ? ' Your strum starts the attempt.' : ''}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" data-primary={listening ? undefined : true} className={listening ? RIMMED_BUTTON : BRASS_BUTTON} onClick={actions.practiceBeginAttempt}>
                I’m ready
              </button>
              <button type="button" className={RIMMED_BUTTON} disabled={playing || unsupported} onClick={() => void actions.practicePlayReference()}>
                Hear it again
              </button>
            </div>
          </div>
        ) : null}

        {phase === 'attempt' || phase === 'feedback' ? (
          <div className="flex flex-col gap-3">
            {phase === 'attempt' ? (
              <p className="text-base text-ivory">
                {listening
                  ? 'Or say how it went yourself:'
                  : `${from ? `Make the change and strum ${to.displayName}.` : `Strum ${to.displayName}.`} Then say how it went.`}
              </p>
            ) : (
              <p className={NEUTRAL_SLIP}>That’s fine — each try helps your hand learn the shape. Go again whenever you are ready.</p>
            )}
            <div role="group" aria-label="How did it go?" className="flex flex-wrap gap-2">
              <button
                type="button"
                data-primary={listening ? undefined : true}
                className={listening ? RIMMED_BUTTON : BRASS_BUTTON}
                onClick={() => void actions.practiceManual('got-it')}
              >
                Got it
              </button>
              <button type="button" className={RIMMED_BUTTON} onClick={() => void actions.practiceManual('try-again')}>
                Try again
              </button>
              <button
                type="button"
                className={RIMMED_BUTTON}
                disabled={easier.length === 0}
                aria-describedby={easier.length === 0 ? reasonId : undefined}
                onClick={() => void actions.practiceManual('easier-shape')}
              >
                Easier shape
              </button>
            </div>
            {easier.length === 0 ? (
              <p id={reasonId} className={OVERLAY_MUTED}>
                {noEasierShapeText(to)}
              </p>
            ) : (
              <p className={OVERLAY_MUTED}>Easier shape switches to {easier[0]!.displayName} and starts again.</p>
            )}
            <div>
              <button
                type="button"
                className={cx(QUIET_BUTTON, 'pl-2.5 text-amber-bright')}
                disabled={playing || unsupported}
                onClick={() => void actions.practicePlayReference()}
              >
                <Glyph name="sound-on" className="size-5" />
                Hear it again
              </button>
            </div>
          </div>
        ) : null}

        {phase === 'complete' ? (
          <div className="flex flex-col gap-3">
            <p className={cx(CALM_SLIP, 'flex items-start gap-2')} data-testid="practice-evidence" data-evidence={evidence ?? 'none'}>
              <Glyph name={evidence === 'detected' ? 'listen' : 'bloom'} className="mt-0.5 size-5 text-[#9fd3b0]" />
              <span>{evidence === 'detected' ? detectedText(to, from, session.cycle?.clean ?? null) : SELF_REPORT_TEXT}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" data-primary className={BRASS_BUTTON} onClick={actions.practiceRepeat}>
                Practice again
              </button>
              <button type="button" className={RIMMED_BUTTON} onClick={actions.closePractice}>
                Done
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
