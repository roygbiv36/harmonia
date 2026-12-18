import { useState } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../../../../app';
import { isSolved, stepsRisen, toWorld } from '../../../../game';
import { FS_NOTE, STONES_LOW_PATH_ID, STONES_PATH, STONES_STEPS_ID } from '../../../../game/islands/stones';
import { getVoicing } from '../../../../catalog';
import { cx } from '../../../components';
import { WorldAnchor } from '../../WorldAnchor';
import type { IslandMechanismsProps } from '../registry';
import { bassLabel } from './StonesArt';

const TABLET =
  'flex min-h-11 items-center gap-1.5 rounded-[10px] border border-[#2a2140] bg-[linear-gradient(180deg,#4a3f66,#2f2746)] px-2 py-1 ' +
  'text-[#efe6ff] shadow-[0_2px_8px_rgb(7_13_24/0.6),inset_0_1px_0_rgb(255_255_255/0.12)] hover:brightness-110';

/**
 * The Falling Stones' controls (counter-scaled, 44 px): a carved tablet at the cliff edge that keeps the bass line in
 * view (G · B · E, each lit once its stone has risen; tap it to hear the next stone), and a small marker by the F#
 * stones that opens the honest note about the untested D/F# shapes. Everything here is also in Where am I, and every
 * action has its guitar gesture (playing the chords, low E twice to hear, high E twice for help).
 */
export function StonesMechanisms({ world }: IslandMechanismsProps): ReactElement {
  const { actions } = useApp();
  const [noteOpen, setNoteOpen] = useState(false);
  const solved = isSolved(world, STONES_STEPS_ID);
  const risen = solved ? 3 : stepsRisen(world, STONES_STEPS_ID);
  const lowDone = isSolved(world, STONES_LOW_PATH_ID);
  const labels = STONES_PATH.map((id) => bassLabel(id));
  const next = solved ? null : STONES_PATH[Math.min(risen, 2)]!;
  const nextName = next ? getVoicing(next)?.displayName : null;
  const state = labels.map((l, i) => `${l} ${i < risen ? 'risen' : 'sunk'}`).join(', ');
  return (
    <>
      <WorldAnchor at={toWorld('stones', { x: -70, y: -182 })} z={2}>
        <button
          type="button"
          className={TABLET}
          onClick={() => void actions.worldAsk(STONES_STEPS_ID)}
          data-testid="stones-tablet"
          data-risen={risen}
        >
          {/* Named by its visible notes, with the rest of the sentence for screen readers. */}
          <span className="sr-only">The stones’ tablet: they rise for the bass notes </span>
          {labels.map((l, i) => (
            <span key={l} className="flex items-center gap-1.5">
              {i > 0 ? (
                <span aria-hidden="true" className="text-[#b9a8dc]">
                  ›
                </span>
              ) : null}
              <span
                className={cx(
                  'grid h-7 min-w-8 place-items-center rounded-md border px-1 font-display text-[15px] font-bold',
                  i < risen ? 'border-amber bg-amber/25 text-amber-bright' : 'border-[#8a7bb0]/60 border-dashed text-[#d6cbef]',
                )}
              >
                {l}
              </span>
              {i < labels.length - 1 ? <span className="sr-only">, </span> : null}
            </span>
          ))}
          <span className="sr-only">{`, in order (${state}).${nextName ? ` Next: ${nextName}. Tap to hear it.` : ' Every stone has risen.'}`}</span>
        </button>
      </WorldAnchor>
      <WorldAnchor at={toWorld('stones', { x: -40, y: 182 })} z={2}>
        <div className="flex flex-col items-center gap-1">
          <button
            type="button"
            className={cx(TABLET, 'text-[13px]')}
            aria-expanded={noteOpen}
            aria-controls="stones-fs-note"
            onClick={() => setNoteOpen((o) => !o)}
            data-testid="stones-fs-marker"
          >
            <span aria-hidden="true" className="grid size-6 place-items-center rounded-full border border-[#b9a8dc] font-display font-bold">?</span>
            Low path (optional){lowDone ? ' · walked' : ''}
          </button>
          {noteOpen ? (
            <p
              id="stones-fs-note"
              className="max-w-[17rem] rounded-lg border border-[#7a4f22]/50 bg-[#f3e6c8] px-3 py-2 text-[13px] leading-snug text-night shadow-[0_6px_18px_rgb(7_13_24/0.6)]"
            >
              {FS_NOTE}
            </p>
          ) : null}
        </div>
      </WorldAnchor>
    </>
  );
}
