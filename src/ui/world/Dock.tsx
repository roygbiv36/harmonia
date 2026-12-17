import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { OnboardingStep } from '../../app';
import { ONBOARDING_INVITATION } from '../../app';
import type { Voicing } from '../../domain';
import { cx } from '../components';
import { BRASS_BUTTON, GLASS_PANEL, GLYPH_BUTTON, INVITATION, QUIET_BUTTON } from './classes';
import { Glyph } from './Glyph';
import { commonToneDash, pathWidth } from './model';

/**
 * Storyboard invitation docked at the foot of the landscape. The line itself is a polite live region, so screen
 * readers hear each new invitation; "Skip intro" is always there (no forced delays).
 */
export function StoryboardDock({
  step,
  onKeep,
  onDecline,
}: {
  step: OnboardingStep;
  onKeep: () => void;
  onDecline: () => void;
}): ReactElement | null {
  if (step === 'done') return null;
  return (
    <div className="pointer-events-auto flex max-w-md flex-col items-center gap-1 text-center" data-testid="storyboard" data-step={step}>
      <p aria-live="polite" className={cx(INVITATION, step === 'touch' && 'text-2xl')}>
        {ONBOARDING_INVITATION[step]}
      </p>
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
        <span className="text-ivory-dim">From {from.displayName}:</span> {moved}
        <span className="ml-2 inline-flex items-center gap-1 align-middle text-xs text-ivory-dim">
          <span aria-hidden="true" className="inline-block size-2 rounded-full bg-amber" /> kept
          <span aria-hidden="true" className="ml-1 inline-block size-2 rotate-45 bg-rose" /> changed
        </span>
      </p>
      <button type="button" className={GLYPH_BUTTON} aria-haspopup="dialog" aria-label={`Practice ${from.displayName} to ${to.displayName}`} title="Practise this change" onClick={onPractice}>
        <Glyph name="practice" className="size-5" />
      </button>
    </div>
  );
}

/** No reachable neighbor under the current filters: easier shapes and Broaden filters (never a dead end). */
export function EmptyDock({
  current,
  easier,
  canBroaden,
  onEasier,
  onBroaden,
}: {
  current: Voicing;
  easier: Voicing[];
  canBroaden: boolean;
  onEasier: (id: string) => void;
  onBroaden: () => void;
}): ReactElement {
  return (
    <div className={cx(GLASS_PANEL, 'pointer-events-auto flex max-w-md flex-col gap-2 p-3')}>
      <p className="text-sm text-ivory">No reachable neighbor for {current.displayName} with your current filters.</p>
      <div className="flex flex-wrap gap-2">
        {easier.slice(0, 2).map((v) => (
          <button key={v.id} type="button" className={BRASS_BUTTON} onClick={() => onEasier(v.id)}>
            Easier shape: {v.displayName}
          </button>
        ))}
        {canBroaden ? (
          <button type="button" className={QUIET_BUTTON} onClick={onBroaden}>
            Broaden filters
          </button>
        ) : null}
      </div>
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
    <div className="relative">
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
        <div id={id} className={cx(GLASS_PANEL, 'absolute top-12 right-0 z-30 w-72 p-3 text-sm lively:animate-scene-fade')}>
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
            Lights under the chord are its six strings: amber circles kept, rose diamonds changed, dark crosses muted. Where
            a chord sits is only decoration, never a distance.
          </p>
        </div>
      ) : null}
    </div>
  );
}
