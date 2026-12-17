import type { ReactElement } from 'react';
import type { DraftEntryView } from '../../app';
import { cx } from '../components';
import { BRASS_BUTTON, CAPTIONED_BUTTON, GLYPH_BUTTON, GLYPH_CAPTION } from './classes';
import { Glyph } from './Glyph';

export interface PhraseRibbonProps {
  entries: DraftEntryView[];
  savedCount: number;
  /** Entry sounding now (progression playback, from audio beats), or null. */
  playingIndex: number | null;
  selectedKey: string | null;
  /** Increases on each save: a small bloom answers. */
  bloom: number;
  onOpen: () => void;
  /** While a progression plays or is paused: Pause / Resume sits at the ribbon's end (Stop is the dock's Play). */
  progression?: { paused: boolean; onPause: () => void; onResume: () => void } | null;
}

const SHOWN = 6;

/**
 * The thin phrase ribbon along the bottom edge: the chords the learner explicitly kept (the draft), as small
 * connected glyphs, plus how many phrases are saved. Nothing is added by navigation. Tapping opens the phrase view.
 */
export function PhraseRibbon(props: PhraseRibbonProps): ReactElement {
  const { progression } = props;
  return (
    <div className="mx-auto flex w-full max-w-xl items-center gap-0.5">
      <RibbonButton {...props} />
      {progression ? (
        progression.paused ? (
          <button type="button" className={GLYPH_BUTTON} aria-label="Resume" title="Resume the phrase" onClick={progression.onResume}>
            <Glyph name="play" className="size-5" />
          </button>
        ) : (
          <button type="button" className={GLYPH_BUTTON} aria-label="Pause" title="Pause the phrase" onClick={progression.onPause}>
            <Glyph name="pause" className="size-5" />
          </button>
        )
      ) : null}
    </div>
  );
}

/**
 * Accessible name of the ribbon. Built as one string so screen readers hear "Your phrase: Em, G, D. 1 saved. Open"
 * without the stray spaces the chips' flex layout would add to a name computed from content ("Em , G"). It contains
 * the visible words in the same order (WCAG 2.5.3).
 */
export function ribbonName(entries: DraftEntryView[], savedCount: number): string {
  const saved = savedCount > 0 ? ` ${savedCount} saved.` : '';
  if (entries.length === 0) return `Phrase — add a chord to begin.${saved} Open`;
  return `Your phrase: ${entries.map((e) => e.voicing.displayName).join(', ')}.${saved} Open`;
}

function RibbonButton({ entries, savedCount, playingIndex, selectedKey, bloom, onOpen }: PhraseRibbonProps): ReactElement {
  const hidden = Math.max(0, entries.length - SHOWN);
  const shown = entries.slice(hidden);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={ribbonName(entries, savedCount)}
      className="relative flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-night-deep/55 px-3 text-left hover:bg-night-deep/75"
      data-testid="phrase-ribbon"
    >
      <span className={cx('relative flex size-6 shrink-0 items-center justify-center', entries.length === 0 ? 'text-brass' : 'text-amber')}>
        <Glyph name="phrase" className="size-5" />
        {bloom > 0 ? (
          <span key={bloom} aria-hidden="true" className="absolute -top-2.5 -right-2 text-ivory lively:animate-bloom" data-testid="ribbon-bloom">
            <Glyph name="bloom" className="size-4" />
          </span>
        ) : null}
      </span>
      {/* a fine brass thread the glyphs hang on */}
      <span aria-hidden="true" className="relative flex min-w-0 flex-1 items-center">
        <span className="absolute inset-x-0 top-1/2 h-px bg-[linear-gradient(90deg,rgb(201_161_90/0.35),rgb(201_161_90/0.12))]" />
        {entries.length === 0 ? (
          <span className="relative pr-2 font-display text-sm italic text-ivory-dim [text-shadow:0_1px_3px_rgb(7_13_24)]">
            Phrase — add a chord to begin
          </span>
        ) : (
          <span className="relative flex min-w-0 items-center gap-1.5 overflow-hidden">
            {hidden > 0 ? <span className="text-xs text-ivory-dim">+{hidden}</span> : null}
            {shown.map((e, i) => {
              const index = hidden + i;
              const playing = playingIndex === index;
              // The literal space between chips (collapsed by flex, invisible) keeps the visible text "Em G D" a part of
              // the accessible name (WCAG 2.5.3, axe label-content-name-mismatch).
              return [
                i > 0 ? ' ' : null,
                <span
                  key={e.key}
                  className={cx(
                    'flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full border px-1.5 font-display text-[13px] leading-none font-semibold',
                    playing
                      ? 'border-amber-bright bg-amber text-night'
                      : e.key === selectedKey
                        ? 'border-amber bg-night text-amber-bright'
                        : 'border-brass/60 bg-night text-ivory',
                  )}
                >
                  {e.voicing.displayName}
                </span>,
              ];
            })}
          </span>
        )}
      </span>
      {savedCount > 0 ? (
        <span aria-hidden="true" className="shrink-0 text-xs text-ivory-dim">
          {savedCount} saved
        </span>
      ) : null}
    </button>
  );
}

export interface SceneControlsProps {
  backLabel: string;
  canBack: boolean;
  onBack: () => void;
  notesOn: boolean;
  onToggleNotes: () => void;
  onPlay: () => void;
  playDisabled: boolean;
  /** Something sounds (or a phrase is paused): the brass Play becomes Stop, in the same place. */
  playing?: boolean;
  onStop?: () => void;
  onPractice: () => void;
  onAdd: () => void;
  ribbon: ReactElement;
  /** Phone held sideways: a slim vertical column at the right edge (the ribbon is placed by the scene). */
  vertical?: boolean;
}

/** Bottom safe-area controls: the phrase ribbon, then Back · Notes · Play · Practice · Add. */
export function SceneControls(props: SceneControlsProps): ReactElement {
  const stopMode = Boolean(props.playing && props.onStop);
  return (
    <nav
      aria-label="Scene controls"
      className={
        props.vertical
          ? 'relative z-30 flex shrink-0 flex-col justify-center pr-[max(env(safe-area-inset-right),0.5rem)]'
          : 'relative z-30 shrink-0 pr-[max(env(safe-area-inset-right),0.25rem)] pb-[max(env(safe-area-inset-bottom),0.25rem)] pl-[max(env(safe-area-inset-left),0.25rem)]'
      }
    >
      {props.vertical ? null : <div className="mx-auto max-w-xl px-1">{props.ribbon}</div>}
      <div
        className={
          props.vertical
            ? 'flex flex-col items-center justify-center gap-0.5 overflow-y-auto'
            : 'mx-auto flex max-w-md items-center justify-between gap-0.5 px-1'
        }
      >
        <button type="button" className={CAPTIONED_BUTTON} aria-label={props.backLabel} disabled={!props.canBack} onClick={props.onBack}>
          <Glyph name="back" className="size-5" />
          <span aria-hidden="true" className={GLYPH_CAPTION}>
            Back
          </span>
        </button>
        <button type="button" className={CAPTIONED_BUTTON} aria-pressed={props.notesOn} onClick={props.onToggleNotes}>
          <Glyph name="notes" className="size-5" />
          <span className={GLYPH_CAPTION}>Notes</span>
        </button>
        {/* One button in one place, so focus stays on it when Play turns into Stop and back. */}
        <button
          type="button"
          className={cx(BRASS_BUTTON, props.vertical ? 'min-h-11 px-3 text-sm [&>svg]:hidden' : 'min-h-12 min-w-24 text-base')}
          disabled={stopMode ? false : props.playDisabled}
          onClick={stopMode ? props.onStop : props.onPlay}
          data-testid={stopMode ? 'dock-stop' : 'dock-play'}
        >
          <Glyph name={stopMode ? 'stop' : 'play'} className="size-5" />
          {stopMode ? 'Stop' : 'Play'}
        </button>
        <button type="button" className={CAPTIONED_BUTTON} aria-haspopup="dialog" onClick={props.onPractice}>
          <Glyph name="practice" className="size-5" />
          <span className={GLYPH_CAPTION}>Practice</span>
        </button>
        <button type="button" className={CAPTIONED_BUTTON} aria-label="Add to sequence" onClick={props.onAdd}>
          <Glyph name="add" className="size-5" />
          <span aria-hidden="true" className={GLYPH_CAPTION}>
            Add
          </span>
        </button>
      </div>
    </nav>
  );
}
