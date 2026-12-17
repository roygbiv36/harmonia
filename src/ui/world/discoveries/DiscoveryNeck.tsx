import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../../../app';
import { STANDARD_TUNING } from '../../../domain';
import { stringName } from '../../components/fretboardText';
import { useElementSize } from '../hooks';
import { Instrument } from '../Instrument';
import { instrumentGeometry, laneCenter } from '../model';
import { fingerMoveText, sharedNotesText } from './journeyModel';
import { voicing } from './stage';
import type { DiscoverySound } from './stage';
import { Glyph } from '../Glyph';
import { SMALL_ACTION } from './stage';

export interface DiscoveryNeckProps {
  sound: DiscoverySound;
  /** String to draw attention to (0 = low E), e.g. the high E in "One finger changes everything". */
  focusString?: number;
  /** Neck height, px. */
  height: number;
  maxLane?: number;
}

/**
 * The R2 wooden instrument, showing the discovery's current shape with the exact numbered fingers. When a change is
 * shown, kept fingers stay anchored, lifting fingers fade and arriving fingers get dashed destination rings (never an
 * impossible in-between fret). Touching a string plays that string of the shape (playString with the shape's id), a
 * swipe strums. A soft band marks the focus string when the step names one.
 */
export function DiscoveryNeck({ sound, focusString, height, maxLane }: DiscoveryNeckProps): ReactElement {
  const { state, actions } = useApp();
  const { shown } = sound;
  const base = voicing(shown.id);
  const to = shown.to ? voicing(shown.to) : null;
  const [ref, size] = useElementSize<HTMLDivElement>({ width: 340, height });
  const handedness = state.settings.handedness;
  const showNotes = state.settings.showPitchNames;
  const g = useMemo(
    () =>
      instrumentGeometry({
        width: size.width,
        height: size.height,
        orientation: 'portrait',
        handedness,
        showNotes,
        maxLane,
      }),
    [size.width, size.height, handedness, showNotes, maxLane],
  );
  const audio = state.audio.status;
  const audioReady = audio === 'ready' || audio === 'playing';
  const sounding = state.playing.kind !== 'none' || state.audio.playing;

  const unlock = (u: boolean): void => {
    if (u) void actions.enableSound({ announce: false });
  };
  const detail = to ? `${fingerMoveText(base, to)} · ${sharedNotesText(base, to)}` : (base.description ?? '');
  const focusX = focusString !== undefined ? laneCenter(g, focusString) : null;

  return (
    <div className="flex flex-col gap-1.5" data-testid="discovery-neck">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-[13px] leading-snug text-ivory" aria-live="polite">
          <span className="font-display text-lg font-semibold leading-none">
            {to ? `${base.displayName} → ${to.displayName}` : base.displayName}
          </span>
          <span className="sr-only">: </span>
          <span className="block text-ivory-dim">{detail}</span>
        </p>
        <button
          type="button"
          className={SMALL_ACTION}
          onClick={() => sound.hear(base.id, { show: false })}
          aria-label={`Strum ${base.displayName}`}
          disabled={audio === 'unsupported'}
        >
          <Glyph name="play" className="size-4 text-amber" />
          Strum
        </button>
      </div>
      <div ref={ref} className="relative w-full" style={{ height }}>
        {focusX !== null ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-10 rounded-full border border-dashed border-ivory/50 bg-ivory/[0.06]"
            style={{
              left: focusX - g.lane * 0.42,
              width: g.lane * 0.84,
              top: g.markerAlong - 12,
              bottom: height - g.neckEnd - 4,
            }}
            data-focus-string={focusString}
          />
        ) : null}
        <Instrument
          voicing={base}
          preview={to}
          previous={null}
          orientation="portrait"
          handedness={handedness}
          showLabels={state.settings.showStringLabels}
          showNotes={showNotes}
          pulse={state.pulse}
          sounding={sounding}
          reducedMotion={state.reducedMotion}
          audioReady={audioReady}
          onString={(s, u) => {
            unlock(u);
            void actions.playString(s, base.id);
          }}
          onStrum={(u) => {
            unlock(u);
            sound.hear(base.id, { show: false });
          }}
          maxLane={maxLane}
        />
      </div>
      {focusString !== undefined ? (
        <p className="text-[12px] text-ivory-dim">
          <span
            aria-hidden="true"
            className="mr-1 inline-block h-3 w-2 rounded-full border border-dashed border-ivory/60 align-[-1px]"
          />
          Listen to {focusStringLabel(focusString)}.
          {to ? ' Dashed rings show where fingers go; faded dots are fingers that lift.' : ''}
        </p>
      ) : to ? (
        <p className="text-[12px] text-ivory-dim">
          Ringed dots stay put. Dashed rings show where fingers go; faded dots are fingers that lift.
        </p>
      ) : null}
    </div>
  );
}

/** "the thinnest string (high E)", "the B string, the second thinnest", "the thickest string (low E)". */
export function focusStringLabel(index: number): string {
  const name = stringName(index, STANDARD_TUNING);
  if (index === 5) return `the thinnest string (${name})`;
  if (index === 0) return `the thickest string (${name})`;
  const fromThin = ['', 'fifth', 'fourth', 'third', 'second'][index] ?? '';
  return `the ${name} string, the ${fromThin} thinnest`;
}
