import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { OnboardingStep } from '../../app';
import { ONBOARDING_INVITATION } from '../../app';
import type { Voicing } from '../../domain';
import type { Handedness } from '../components/fretboardText';
import { ShapeEngraving } from '../game/songbook/ChordGlyph';
import { cx } from '../components';
import { BRASS_BUTTON, GLASS_PANEL, GLYPH_BUTTON, INVITATION, QUIET_BUTTON } from './classes';
import { Glyph } from './Glyph';
import { commonToneDash, keepsPhrase, pathWidth } from './model';

/**
 * Storyboard invitation docked at the foot of the landscape. The line itself is a polite live region, so screen
 * readers hear each new invitation; "Skip intro" is always there (no forced delays).
 */
export function StoryboardDock({
  step,
  onKeep,
  onDecline,
  invitation,
  listen,
}: {
  step: OnboardingStep;
  onKeep: () => void;
  onDecline: () => void;
  /** Overrides the step's invitation (the listening and on-screen versions, ADR 0016). */
  invitation?: string;
  /** Listening controls under the invitation (Listen to my guitar / Play on screen instead, the beta mark). */
  listen?: ReactNode;
}): ReactElement | null {
  if (step === 'done') return null;
  return (
    <div className="pointer-events-auto flex max-w-md flex-col items-center gap-1 text-center" data-testid="storyboard" data-step={step}>
      <p aria-live="polite" className={cx(INVITATION, step === 'touch' && 'text-2xl')}>
        {invitation ?? ONBOARDING_INVITATION[step]}
      </p>
      {listen}
      {step === 'phrase' ? (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button type="button" className={BRASS_BUTTON} onClick={onKeep}>
            <Glyph name="bloom" className="size-5" />
            Keep this path
          </button>
          <button type="button" className={QUIET_BUTTON} onClick={onDecline}>
            Not now
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** "Skip intro": always available in the landscape's corner while the storyboard runs (no forced delays). */
export function SkipIntroButton({ onSkip }: { onSkip: () => void }): ReactElement {
  return (
    <button
      type="button"
      className={cx(QUIET_BUTTON, 'px-3 text-sm text-ivory-dim underline decoration-brass/50 underline-offset-4')}
      onClick={onSkip}
    >
      Skip intro
    </button>
  );
}

/** After a move: what changed, and a way to practise exactly that change. */
export function TransitionDock({
  from,
  to,
  movementCount,
  onPractice,
}: {
  from: Voicing;
  to: Voicing;
  movementCount: number;
  onPractice: () => void;
}): ReactElement {
  const moved = movementCount === 0 ? 'no fingers moved' : movementCount === 1 ? '1 finger moved' : `${movementCount} fingers moved`;
  return (
    <div className={cx(GLASS_PANEL, 'pointer-events-auto flex items-center gap-1 py-0.5 pr-1 pl-3')} data-testid="transition-dock">
      <p className="text-sm text-ivory">
        <span className="text-ivory-dim">From {from.displayName}:</span> {moved}.
        <span className="sr-only"> {keepsPhrase(from, to)}.</span>
        {/* swatch key: visual only (the voices and the neck say the same in words for screen readers) */}
        <span aria-hidden="true" className="ml-2 inline-flex items-center gap-1 align-middle text-xs text-ivory-dim">
          <span className="inline-block size-2 rounded-full bg-amber" /> same note
          <span className="ml-1 inline-block size-2 rotate-45 bg-rose" /> changed
        </span>
      </p>
      <button type="button" className={GLYPH_BUTTON} aria-haspopup="dialog" aria-label={`Practice ${from.displayName} to ${to.displayName}`} title="Practice this change" onClick={onPractice}>
        <Glyph name="practice" className="size-5" />
      </button>
    </div>
  );
}

/** How many filtered-out shapes the empty dock lists (cheapest change first, as the domain orders them). */
export const EXCLUDED_SHOWN = 6;

/**
 * No reachable neighbor under the current filters (docs/UX.md: "offer easier shape or broaden filters"): an easier
 * shape, Broaden filters, and the shapes the filters hid, each with its engraved shape and the reasons from the domain
 * (passesFilters), so it is never a dead end and never a mystery.
 */
export function EmptyDock({
  current,
  easier,
  excluded,
  canBroaden,
  handedness,
  onEasier,
  onBroaden,
}: {
  current: Voicing;
  easier: Voicing[];
  excluded: { voicing: Voicing; reasons: string[] }[];
  canBroaden: boolean;
  handedness: Handedness;
  onEasier: (id: string) => void;
  onBroaden: () => void;
}): ReactElement {
  const shown = excluded.slice(0, EXCLUDED_SHOWN);
  return (
    <div className={cx(GLASS_PANEL, 'pointer-events-auto flex max-h-full w-full max-w-md flex-col gap-2 overflow-y-auto p-3')} data-testid="empty-dock">
      <p className="font-display text-lg leading-snug text-ivory">
        No reachable neighbor for {current.displayName} with your current filters.
      </p>
      {easier.length > 0 || canBroaden ? (
        <div className="flex flex-wrap gap-2">
          {easier.slice(0, 2).map((v) => (
            <button key={v.id} type="button" className={cx(BRASS_BUTTON, 'text-sm')} onClick={() => onEasier(v.id)}>
              Easier shape: {v.displayName}
            </button>
          ))}
          {canBroaden ? (
            <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/45 text-sm')} onClick={onBroaden}>
              Broaden filters
            </button>
          ) : null}
        </div>
      ) : null}
      {canBroaden ? <p className="text-[13px] text-ivory-dim">Broaden filters allows four-finger shapes and wider stretches.</p> : null}
      {shown.length > 0 ? (
        <details className="group rounded-xl border border-brass/25 bg-night/50 px-2" data-testid="excluded-shapes">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-1 text-sm font-semibold text-ivory [&::-webkit-details-marker]:hidden">
            <Glyph name="legend" className="size-4 text-amber" />
            Hidden by your filters ({excluded.length})
          </summary>
          <ul aria-label="Hidden by your filters" className="flex flex-col gap-1 pb-2">
            {shown.map((e) => (
              <li key={e.voicing.id} className="flex items-center gap-2.5 text-[13px] text-ivory">
                <svg aria-hidden="true" viewBox="0 0 30 34" className="h-9 w-8 shrink-0 opacity-80">
                  <ShapeEngraving voicing={e.voicing} x={4} y={8} width={22} height={22} mirror={handedness === 'left'} lit={false} unit={0.7} />
                </svg>
                <span>
                  <span className="font-semibold">{e.voicing.displayName}</span>: {e.reasons.join('; ')}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

/** Legend on demand: what path width, line pattern and voice marks mean. */
export function LegendButton(): ReactElement {
  const [open, setOpen] = useState(false);
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open]);
  const sample = (width: number, dash: string | undefined) => (
    <svg aria-hidden="true" width="44" height="12" className="shrink-0">
      <path d="M3 6H41" strokeWidth={width} strokeLinecap="round" strokeDasharray={dash} className="stroke-amber" />
    </svg>
  );
  return (
    <div className="relative" data-legend-open={open ? 'true' : undefined}>
      <button
        ref={buttonRef}
        type="button"
        className={GLYPH_BUTTON}
        aria-label="Legend"
        title="What the paths mean"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        <Glyph name="legend" className="size-5" />
      </button>
      {open ? (
        <div id={id} className={cx(GLASS_PANEL, 'absolute top-12 right-0 z-50 max-h-[min(70dvh,26rem)] w-[min(18rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain p-3 text-sm lively:animate-scene-fade')}>
          <p className="mb-2 font-display text-lg font-semibold">Reading the paths</p>
          <ul className="flex flex-col gap-1.5">
            <li className="flex items-center gap-2">{sample(pathWidth(1), undefined)} Wide: one finger moves</li>
            <li className="flex items-center gap-2">{sample(pathWidth(3), undefined)} Fine: three or more move</li>
            <li className="flex items-center gap-2">{sample(2.5, commonToneDash(3).dasharray)} Solid: 3+ notes kept</li>
            <li className="flex items-center gap-2">{sample(2.5, commonToneDash(2).dasharray)} Dashes: 2 notes kept</li>
            <li className="flex items-center gap-2">{sample(2.5, commonToneDash(1).dasharray)} Dots: 1 note kept</li>
            <li className="flex items-center gap-2">{sample(2.5, commonToneDash(0).dasharray)} Sparse: none kept</li>
          </ul>
          <p className="mt-2 text-xs text-ivory-dim">
            Lights under the chord are its six strings: amber circles sound the same note as before, rose diamonds a
            changed note, dark crosses are muted. On the neck a rose ring marks a string whose note changed; a dashed
            ivory ring marks a new finger on the same note. Where a chord sits is only decoration, never a distance.
          </p>
        </div>
      ) : null}
    </div>
  );
}
