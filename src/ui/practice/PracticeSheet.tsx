import { useId } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../../app';
import type { PracticeSession } from '../../app';
import { getVoicing, VOICINGS } from '../../catalog';
import { analyzeTransition, easierAlternatives } from '../../domain';
import type { Voicing } from '../../domain';
import { Button, cx, FretboardDiagram, movementText, Sheet } from '../components';
import { PracticeSteps } from './PracticeSteps';
import { usePhaseFocus } from './usePhaseFocus';

/** Sheet title for a chord or transition practice. */
export function practiceTitle(to: Voicing, from: Voicing | null): string {
  return from ? `Practice ${from.displayName} to ${to.displayName}` : `Practice ${to.displayName}`;
}

/** Shown under the disabled "Easier shape" button when the catalog has no easier shape. */
export function noEasierShapeText(to: Voicing): string {
  return `There is no easier shape for ${to.displayName} yet — keep going with this one at your own pace.`;
}

/** In-sheet Stop (the sheet is modal, so the shell's playback bar is out of reach while it is open). */
export function SheetStop({ onStop }: { onStop: () => void }): ReactElement {
  return (
    <div>
      <Button onClick={onStop}>
        <span aria-hidden="true">■</span>
        Stop
      </Button>
    </div>
  );
}

/** Self-report wording: Harmonia never claims to have heard a chord. */
export const SELF_REPORT_TEXT = 'You marked this as got it. This is your own report — Harmonia does not listen to chords.';

/**
 * Chord / transition practice sheet. Rendered while state.practice is a chord or transition session.
 * Steps: optional reference (Play reference / Skip) → Ready → Got it / Try again / Easier shape →
 * complete. Feedback is never red. Closing (Escape, Close, backdrop, Done) stops audio.
 */
export function PracticeSheet(): ReactElement | null {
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
      wide={state.orientation === 'landscape'}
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
  const diagramProps = {
    orientation: state.orientation,
    handedness: settings.handedness,
    showPitchNames: settings.showPitchNames,
    showStringLabels: settings.showStringLabels,
  } as const;

  const landscape = state.orientation === 'landscape';

  return (
    // Landscape: diagrams on the left, the steps beside them, so a phone held sideways needs no scrolling.
    <div className={landscape ? 'grid grid-cols-2 items-start gap-4' : 'flex flex-col gap-4'}>
      {from ? (
        <div className="flex flex-col gap-2">
          {/* Portrait stacks From over To so each diagram keeps a readable size; both reserve the cue
              lane so they share one viewBox and scale identically. */}
          <div className={landscape ? 'grid grid-cols-2 gap-3' : 'flex flex-col items-center gap-3'}>
            <figure className={cx('flex flex-col items-center gap-1', !landscape && 'w-full max-w-xs')}>
              <figcaption className="text-sm font-semibold text-ink-muted">From {from.displayName}</figcaption>
              <FretboardDiagram
                voicing={from}
                title={`From: ${from.displayName} chord diagram`}
                listLabel={`From ${from.displayName}, string by string, low E first`}
                reserveCueLane
                {...diagramProps}
              />
            </figure>
            <figure className={cx('flex flex-col items-center gap-1', !landscape && 'w-full max-w-xs')}>
              <figcaption className="text-sm font-semibold text-ink-muted">To {to.displayName}</figcaption>
              <FretboardDiagram
                voicing={to}
                previous={from}
                title={`To: ${to.displayName} chord diagram`}
                reserveCueLane
                {...diagramProps}
              />
            </figure>
          </div>
          <p className="text-center text-sm text-ink">
            {movementText(analyzeTransition(from, to).movementCount)}. Changed fingers are teal with a diamond outline.
          </p>
        </div>
      ) : (
        <div className={landscape ? 'flex justify-center' : 'mx-auto w-full max-w-xs'}>
          <FretboardDiagram
            voicing={to}
            {...diagramProps}
            svgClassName={landscape ? 'block h-[clamp(12rem,calc(100dvh-8rem),20rem)] w-auto max-w-full' : undefined}
          />
        </div>
      )}

      <div ref={phaseRef} className="flex flex-col gap-4">
        <PracticeSteps phase={phase} />

        {sounding ? <SheetStop onStop={actions.stop} /> : null}

        {phase === 'reference' ? (
          <div className="flex flex-col gap-2">
            <p className="text-base text-ink">
              {from ? `Listen to ${from.displayName} then ${to.displayName} first, if you like.` : `Listen to ${to.displayName} first, if you like.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button data-primary variant="primary" disabled={playing || unsupported} onClick={() => void actions.practicePlayReference()}>
                <span aria-hidden="true">▶</span>
                Play reference
              </Button>
              <Button onClick={actions.practiceSkipReference}>Skip</Button>
            </div>
          </div>
        ) : null}

        {phase === 'ready' ? (
          <div className="flex flex-col gap-2">
            <p className="text-base text-ink">
              {from
                ? `Start on ${from.displayName}. When you are ready, change to ${to.displayName}.`
                : `Place your fingers for ${to.displayName}. Take your time.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button data-primary variant="primary" onClick={actions.practiceBeginAttempt}>
                I’m ready
              </Button>
              <Button disabled={playing || unsupported} onClick={() => void actions.practicePlayReference()}>
                Hear it again
              </Button>
            </div>
          </div>
        ) : null}

        {phase === 'attempt' || phase === 'feedback' ? (
          <div className="flex flex-col gap-3">
            {phase === 'attempt' ? (
              <p className="text-base text-ink">
                {from ? `Make the change and strum ${to.displayName}.` : `Strum ${to.displayName}.`} Then say how it went.
              </p>
            ) : (
              <p className="rounded-card bg-sunken p-3 text-base text-ink">
                That’s fine — each try helps your hand learn the shape. Go again whenever you are ready.
              </p>
            )}
            <div role="group" aria-label="How did it go?" className="flex flex-wrap gap-2">
              <Button data-primary variant="primary" onClick={() => void actions.practiceManual('got-it')}>
                Got it
              </Button>
              <Button onClick={() => void actions.practiceManual('try-again')}>Try again</Button>
              <Button
                disabled={easier.length === 0}
                aria-describedby={easier.length === 0 ? reasonId : undefined}
                onClick={() => void actions.practiceManual('easier-shape')}
              >
                Easier shape
              </Button>
            </div>
            {easier.length === 0 ? (
              <p id={reasonId} className="text-sm text-ink-muted">
                {noEasierShapeText(to)}
              </p>
            ) : (
              <p className="text-sm text-ink-muted">Easier shape switches to {easier[0]!.displayName} and starts again.</p>
            )}
            <div>
              <Button variant="quiet" disabled={playing || unsupported} onClick={() => void actions.practicePlayReference()}>
                Hear it again
              </Button>
            </div>
          </div>
        ) : null}

        {phase === 'complete' ? (
          <div className="flex flex-col gap-3">
            <p className={cx('rounded-card p-3 text-base', 'bg-calm-soft text-calm')}>
              <span aria-hidden="true">✓ </span>
              {SELF_REPORT_TEXT}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button data-primary variant="primary" onClick={actions.practiceRepeat}>
                Practise again
              </Button>
              <Button onClick={actions.closePractice}>Done</Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
