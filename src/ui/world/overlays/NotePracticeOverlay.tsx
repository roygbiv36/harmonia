import type { ReactElement } from 'react';
import { midiNoteName, useApp } from '../../../app';
import type { PracticeSession } from '../../../app';
import { STANDARD_TUNING } from '../../../domain';
import type { MicAvailability, MicFeedback } from '../../../practice';
import { cx, displayNoteName, Sheet } from '../../components';
import { ART_BASE, BRASS_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import { CALM_SLIP, NEUTRAL_SLIP, OVERLAY_MUTED } from './classes';
import { OverlayOrnament } from './OverlayOrnament';
import { OverlayStop, RIMMED_BUTTON } from './PracticeOverlay';
import { PracticeSteps } from './PracticeSteps';
import { usePhaseFocus } from './usePhaseFocus';

export const NOTE_PRACTICE_TITLE = 'Note practice (experimental)';
export const EXPERIMENTAL_LABEL = 'Experimental — accuracy not yet measured on real devices';
export const MIC_BUTTON_LABEL = 'Use microphone (experimental)';
export const MIC_UNAVAILABLE_TEXT = 'Microphone not available — you can keep practicing by ear';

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
 * The six open strings, low E first. `label` is the plain string name; `name` is the pitch letter, shown only when
 * settings.showPitchNames is on (no octave numbers: no notation literacy assumed).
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
 * Single-note (open string) practice as a quiet overlay, while state.practice is a note session. The "Use microphone
 * (experimental)" button is the only place a microphone permission prompt can originate; the manual Got it / Try again
 * path never depends on it, and a denied or missing microphone falls back to it.
 */
export function NotePracticeOverlay(): ReactElement | null {
  const { state, actions } = useApp();
  const session = state.practice;
  const open = session !== null && session.noteMidi !== null;
  return (
    <Sheet open={open} title={NOTE_PRACTICE_TITLE} onClose={actions.closePractice} tone="glass" ornament={<OverlayOrnament />}>
      {open && session ? <NotePracticeBody session={session} midi={session.noteMidi!} /> : null}
    </Sheet>
  );
}

/** The six open strings as a little strung lyre: each string is a ≥ 44 px button, thickest on the left. */
function StringChooser({ midi, showPitch, onChoose }: { midi: number; showPitch: boolean; onChoose: (midi: number) => void }): ReactElement {
  return (
    <div
      role="group"
      aria-label="Choose an open string"
      className="relative grid grid-cols-6 overflow-hidden rounded-2xl border border-brass/40 shadow-[inset_0_2px_10px_rgb(0_0_0/0.55)]"
      style={{
        backgroundColor: '#3b2416',
        backgroundImage: `linear-gradient(180deg, rgb(11 20 36 / 0.2), rgb(11 20 36 / 0.5)), url(${ART_BASE}fretboard-wood.svg)`,
        backgroundSize: '100% 100%',
      }}
    >
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1.5 bg-[linear-gradient(180deg,#efe3cc,#c8bca6)]" />
      {OPEN_STRING_TARGETS.map((t) => {
        const selected = t.midi === midi;
        const width = 3.2 - t.stringIndex * 0.42;
        return (
          <button
            key={t.midi}
            type="button"
            aria-pressed={selected}
            onClick={() => {
              if (!selected) onChoose(t.midi);
            }}
            className={cx('relative flex min-h-[5.5rem] min-w-11 flex-col items-center justify-end gap-0.5 pt-2 pb-1.5', selected ? 'bg-amber/15' : 'hover:bg-ivory/5')}
          >
            <span
              aria-hidden="true"
              className={cx('absolute top-1.5 bottom-11 left-1/2 -translate-x-1/2 rounded-full', selected ? 'bg-amber-bright shadow-[0_0_10px_rgb(241_205_142/0.8)]' : 'bg-string/80')}
              style={{ width }}
            />
            <span aria-hidden="true" className={cx('relative text-sm leading-none font-semibold', selected ? 'text-amber-bright' : 'text-ivory')}>
              {6 - t.stringIndex}
            </span>
            <span className="sr-only">{showPitch ? `${t.label} ${t.name}` : t.label}</span>
            {showPitch ? (
              <span aria-hidden="true" className={cx('relative font-display text-base leading-none font-semibold', selected ? 'text-amber-bright' : 'text-ivory-dim')}>
                {t.name}
              </span>
            ) : (
              <span aria-hidden="true" className="relative text-[11px] leading-none text-ivory-dim">
                {t.stringIndex === 0 ? 'thick' : t.stringIndex === 5 ? 'thin' : ' '}
              </span>
            )}
          </button>
        );
      })}
    </div>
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
      <p className="flex items-center gap-2 rounded-2xl border border-amber/40 bg-amber/10 px-3 py-2 text-sm font-semibold text-amber-bright">
        <Glyph name="legend" className="size-5 shrink-0" />
        {EXPERIMENTAL_LABEL}
      </p>

      <StringChooser midi={midi} showPitch={showPitch} onChoose={(m) => actions.openPractice({ noteMidi: m })} />

      <div ref={phaseRef} className="flex flex-col gap-4">
        <PracticeSteps phase={phase} />

        {sounding ? <OverlayStop onStop={actions.stop} /> : null}

        {phase === 'reference' ? (
          <div className="flex flex-col gap-3">
            <p className="text-base text-ivory">Hear the {stringLabel} first, if you like.</p>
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

        {phase === 'ready' ? (
          <div className="flex flex-col gap-3">
            <p className="text-base text-ivory">Get ready to play the {stringLabel}.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" data-primary className={BRASS_BUTTON} onClick={actions.practiceBeginAttempt}>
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
              <p className="text-base text-ivory">Play the {stringLabel} and let it ring. Then say how it went.</p>
            ) : (
              <p className={NEUTRAL_SLIP}>That’s fine — go again whenever you are ready.</p>
            )}
            <div role="group" aria-label="How did it go?" className="flex flex-wrap gap-2">
              <button type="button" data-primary className={BRASS_BUTTON} onClick={() => void actions.practiceManual('got-it')}>
                Got it
              </button>
              <button type="button" className={RIMMED_BUTTON} onClick={() => void actions.practiceManual('try-again')}>
                Try again
              </button>
            </div>
          </div>
        ) : null}

        {phase === 'complete' ? (
          <div className="flex flex-col gap-3">
            <p className={cx(CALM_SLIP, 'flex items-start gap-2')}>
              <Glyph name="bloom" className="mt-0.5 size-5 shrink-0 text-[#9fd3b0]" />
              <span>
                {evidence === 'detected'
                  ? `The microphone heard a steady note on ${spoken}. (Detected by the experimental microphone check.)`
                  : `You marked ${spoken} as got it. This is your own report.`}
              </span>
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
      <p className={OVERLAY_MUTED}>
        Microphone feedback is off. You can turn on experimental microphone practice in Settings, or keep practicing by ear.
      </p>
    );
  }
  const unavailable = mic === 'denied' || mic === 'unavailable';
  return (
    <section aria-label="Microphone" className="flex flex-col gap-2 rounded-2xl border border-brass/30 bg-night/50 p-3">
      {mic === 'granted' ? (
        <>
          <p className={OVERLAY_MUTED}>Microphone on. Sound is analyzed on this device only; nothing is recorded.</p>
          {feedback ? (
            <p data-feedback={feedback} className={cx('font-semibold', feedback === 'matched' ? CALM_SLIP : NEUTRAL_SLIP)}>
              {micFeedbackText(feedback, noteName)}
            </p>
          ) : null}
          {cents !== null ? <p className={OVERLAY_MUTED}>{centsText(cents)}</p> : null}
        </>
      ) : (
        <>
          {unavailable ? <p className="text-base text-ivory">{MIC_UNAVAILABLE_TEXT}</p> : null}
          <div>
            <button
              type="button"
              className={cx(RIMMED_BUTTON, 'h-auto max-w-full py-2 pl-3 text-left whitespace-normal')}
              disabled={mic === 'requesting'}
              onClick={onRequest}
            >
              <Glyph name="notes" className="size-5 text-amber" />
              {MIC_BUTTON_LABEL}
            </button>
          </div>
          <p className={OVERLAY_MUTED}>
            {mic === 'requesting'
              ? 'Waiting for microphone permission…'
              : 'Your browser will ask first. Sound is analyzed on this device only; nothing is recorded or sent.'}
          </p>
        </>
      )}
    </section>
  );
}
