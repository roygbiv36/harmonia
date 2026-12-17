import type { ReactElement } from 'react';
import { midiNoteName, useApp } from '../../app';
import type { PracticeSession } from '../../app';
import { STANDARD_TUNING } from '../../domain';
import type { MicAvailability, MicFeedback } from '../../practice';
import { Button, cx, displayNoteName, Sheet } from '../components';
import { SheetStop } from './PracticeSheet';
import { PracticeSteps } from './PracticeSteps';
import { usePhaseFocus } from './usePhaseFocus';

export const NOTE_PRACTICE_TITLE = 'Note practice (experimental)';
export const EXPERIMENTAL_LABEL = 'Experimental — accuracy not yet measured on real devices';
export const MIC_BUTTON_LABEL = 'Use microphone (experimental)';
export const MIC_UNAVAILABLE_TEXT = 'Microphone not available — you can keep practising by ear';

/** Plain pitch letter of a MIDI note, without an octave number (e.g. 40 → "E", 61 → "C♯"). */
export function plainNoteName(midi: number): string {
  return displayNoteName(midiNoteName(midi).replace(/-?\d+$/, ''));
}

/** Plain string name for a learner without notation: "String 6 (thickest)" … "String 1 (thinnest)". */
export function openStringLabel(stringIndex: number): string {
  const number = 6 - stringIndex;
  if (number === 6) return 'String 6 (thickest)';
  if (number === 1) return 'String 1 (thinnest)';
  return `String ${number}`;
}

/**
 * The six open strings, low E first. `label` is the plain string name; `name` is the pitch letter,
 * shown only when settings.showPitchNames is on (no octave numbers: no notation literacy assumed).
 */
export const OPEN_STRING_TARGETS: readonly { stringIndex: number; midi: number; label: string; name: string }[] =
  STANDARD_TUNING.openMidi.map((midi, stringIndex) => ({
    stringIndex,
    midi,
    label: openStringLabel(stringIndex),
    name: plainNoteName(midi),
  }));

/** Plain-language microphone feedback. There is no failure wording and nothing is red. */
export function micFeedbackText(feedback: MicFeedback, noteName: string): string {
  switch (feedback) {
    case 'listening':
      return 'Listening…';
    case 'uncertain':
      return 'Not sure yet — let the note ring clearly.';
    case 'matched':
      return `Matched — a steady ${noteName}.`;
    case 'retry':
      return 'Not quite yet — try again when you are ready.';
  }
}

/** Optional tuning readout from signed cents ("About 12 cents sharp"). */
export function centsText(cents: number): string {
  const rounded = Math.round(cents);
  if (Math.abs(rounded) <= 5) return 'Close to in tune';
  return `About ${Math.abs(rounded)} cents ${rounded > 0 ? 'sharp' : 'flat'}`;
}

/**
 * Single-note (open string) practice sheet, rendered while state.practice is a note session.
 * The "Use microphone (experimental)" button is the only place a microphone permission prompt can
 * originate; the manual Got it / Try again path never depends on it.
 */
export function NotePracticeSheet(): ReactElement | null {
  const { state, actions } = useApp();
  const session = state.practice;
  const open = session !== null && session.noteMidi !== null;
  return (
    <Sheet open={open} title={NOTE_PRACTICE_TITLE} onClose={actions.closePractice}>
      {open && session ? <NotePracticeBody session={session} midi={session.noteMidi!} /> : null}
    </Sheet>
  );
}

function NotePracticeBody({ session, midi }: { session: PracticeSession; midi: number }): ReactElement {
  const { state, actions } = useApp();
  const phase = session.state.phase;
  const phaseRef = usePhaseFocus<HTMLDivElement>(`${phase}:${midi}`);
  const showPitch = state.settings.showPitchNames;
  const target = OPEN_STRING_TARGETS.find((t) => t.midi === midi);
  const pitch = target?.name ?? plainNoteName(midi);
  // Plain words first; the pitch letter only when the learner asked for pitch names.
  const shortLabel = target ? `string ${6 - target.stringIndex}` : 'note';
  const spoken = showPitch ? `${shortLabel} (${pitch})` : shortLabel;
  const stringLabel = target
    ? `open ${target.label.charAt(0).toLowerCase()}${target.label.slice(1)}${showPitch ? `, ${pitch}` : ''}`
    : spoken;
  const playing = state.playing.kind !== 'none';
  const sounding = playing || state.audio.playing;
  const unsupported = state.audio.status === 'unsupported';
  const evidence = session.state.evidence;

  return (
    <>
      <p className="rounded-card border border-line bg-sunken p-2 text-sm font-semibold text-ink">{EXPERIMENTAL_LABEL}</p>

      <div role="group" aria-label="Choose an open string" className="grid grid-cols-3 gap-1 min-[480px]:grid-cols-6">
        {OPEN_STRING_TARGETS.map((t) => {
          const selected = t.midi === midi;
          return (
            <button
              key={t.midi}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                if (!selected) actions.openPractice({ noteMidi: t.midi });
              }}
              className={cx(
                'flex min-h-touch min-w-touch flex-col items-center justify-center rounded-xl border-2 px-1 py-1 leading-tight',
                selected ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-surface text-ink hover:bg-sunken',
              )}
            >
              <span className="text-sm font-semibold">{t.label}</span>
              {showPitch ? (
                <>
                  {' '}
                  <span className="text-base font-bold">{t.name}</span>
                </>
              ) : null}
            </button>
          );
        })}
      </div>

      <div ref={phaseRef} className="flex flex-col gap-4">
        <PracticeSteps phase={phase} />

        {sounding ? <SheetStop onStop={actions.stop} /> : null}

        {phase === 'reference' ? (
          <div className="flex flex-col gap-2">
            <p className="text-base text-ink">Hear the {stringLabel} first, if you like.</p>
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
            <p className="text-base text-ink">Get ready to play the {stringLabel}.</p>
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
          <div className="flex flex-col gap-2">
            <p className="text-base text-ink">
              {phase === 'attempt'
                ? `Play the ${stringLabel} and let it ring. Then say how it went.`
                : 'That’s fine — go again whenever you are ready.'}
            </p>
            <div role="group" aria-label="How did it go?" className="flex flex-wrap gap-2">
              <Button data-primary variant="primary" onClick={() => void actions.practiceManual('got-it')}>
                Got it
              </Button>
              <Button onClick={() => void actions.practiceManual('try-again')}>Try again</Button>
            </div>
          </div>
        ) : null}

        {phase === 'complete' ? (
          <div className="flex flex-col gap-2">
            <p className="rounded-card bg-calm-soft p-3 text-base text-calm">
              <span aria-hidden="true">✓ </span>
              {evidence === 'detected'
                ? `The microphone heard a steady note on ${spoken}. (Detected by the experimental microphone check.)`
                : `You marked ${spoken} as got it. This is your own report.`}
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

      <MicPanel
        enabled={state.settings.experimentalMic}
        mic={session.state.mic}
        feedback={session.micFeedback}
        cents={session.detectedCents}
        noteName={showPitch ? pitch : `note on ${shortLabel}`}
        onRequest={() => void actions.requestMic()}
      />
    </>
  );
}

interface MicPanelProps {
  enabled: boolean;
  mic: MicAvailability;
  feedback: MicFeedback | null;
  cents: number | null;
  noteName: string;
  onRequest: () => void;
}

/** Microphone controls and feedback. The permission prompt only follows a press of the mic button. */
function MicPanel({ enabled, mic, feedback, cents, noteName, onRequest }: MicPanelProps): ReactElement {
  if (!enabled) {
    return (
      <p className="text-sm text-ink-muted">
        Microphone feedback is off. You can turn on experimental microphone practice in Settings, or keep practising by ear.
      </p>
    );
  }
  const unavailable = mic === 'denied' || mic === 'unavailable';
  return (
    <section aria-label="Microphone" className="flex flex-col gap-2 rounded-card border border-line p-3">
      {mic === 'granted' ? (
        <>
          <p className="text-sm text-ink-muted">Microphone on. Sound is analysed on this device only; nothing is recorded.</p>
          {feedback ? (
            <p
              data-feedback={feedback}
              className={cx(
                'rounded-card p-3 text-base font-semibold',
                feedback === 'matched' ? 'bg-calm-soft text-calm' : 'bg-sunken text-ink',
              )}
            >
              {micFeedbackText(feedback, noteName)}
            </p>
          ) : null}
          {cents !== null ? <p className="text-sm text-ink-muted">{centsText(cents)}</p> : null}
        </>
      ) : (
        <>
          {unavailable ? <p className="text-base text-ink">{MIC_UNAVAILABLE_TEXT}</p> : null}
          <div>
            <Button disabled={mic === 'requesting'} onClick={onRequest}>
              {MIC_BUTTON_LABEL}
            </Button>
          </div>
          <p className="text-sm text-ink-muted">
            {mic === 'requesting'
              ? 'Waiting for microphone permission…'
              : 'Your browser will ask first. Sound is analysed on this device only; nothing is recorded or sent.'}
          </p>
        </>
      )}
    </section>
  );
}
