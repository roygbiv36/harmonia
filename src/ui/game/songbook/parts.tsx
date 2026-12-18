import type { ReactElement, ReactNode } from 'react';
import { cx } from '../../components';
import { ART_BASE, QUIET_BUTTON } from '../../world/classes';

/** Quiet button with a fine brass rim (on the vellum pages). */
export const RIM = cx(QUIET_BUTTON, 'border border-brass/50');
/** Small inline panel on a page (forms, confirmations). */
export const INSET = 'rounded-2xl border border-brass/40 bg-night/70';
/** Page heading (display serif). */
export const PAGE_TITLE = 'font-display text-[1.75rem] leading-tight font-semibold tracking-wide text-ivory break-words md:text-[2rem]';
/** Small caps running head. */
export const RUNNING_HEAD = 'text-center font-display text-[13px] tracking-[0.2em] text-brass uppercase';

export type SignLetter = 'A' | 'D' | 'G' | 'B' | 'E' | 'e';

/**
 * A carved string glyph (like the world's signposts): the string to double-pluck for this control. The letter is drawn
 * by CSS (not text), so the control's accessible name stays its own words.
 */
export function StringGlyph({ letter, className }: { letter: SignLetter; className?: string }): ReactElement {
  return (
    <span
      aria-hidden="true"
      data-glyph={letter}
      className={cx(
        'grid size-7 shrink-0 place-items-center rounded-full border border-[#2e1d10] bg-[#24160b] font-display text-[15px] leading-none font-semibold text-amber-bright',
        'shadow-[inset_0_1px_3px_rgb(0_0_0/0.7),0_1px_0_rgb(243_213_149/0.2)] before:content-[attr(data-glyph)]',
        className,
      )}
    />
  );
}

/** One vellum page: lamplit indigo with a fine grain, gilt corner flourishes and its own scroll. */
export function Page({
  labelledBy,
  pageKey,
  kind,
  children,
  className,
  side,
}: {
  labelledBy: string;
  pageKey: string;
  kind: string;
  children: ReactNode;
  className?: string;
  /** Which page of a spread (shades the gutter side). */
  side: 'single' | 'left' | 'right';
}): ReactElement {
  return (
    <section
      aria-labelledby={labelledBy}
      data-page={kind}
      data-page-key={pageKey}
      className={cx(
        'relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain',
        'bg-[#14233d] px-4 pt-7 pb-5 max-[359px]:px-3 sm:px-7 lively:animate-scene-fade',
        side === 'left' && 'rounded-l-[0.6rem]',
        side === 'right' && 'rounded-r-[0.6rem]',
        side === 'single' && 'rounded-r-[0.6rem] rounded-l-[0.3rem]',
        className,
      )}
    >
      <PageDecor side={side} />
      {children}
    </section>
  );
}

/** The endpaper facing the last page of a spread: blank vellum with a small ornament (decorative). */
export function BlankPage({ side }: { side: 'left' | 'right' }): ReactElement {
  return (
    <div
      aria-hidden="true"
      className={cx('relative isolate flex min-w-0 flex-1 items-center justify-center bg-[#14233d]', side === 'left' ? 'rounded-l-[0.6rem]' : 'rounded-r-[0.6rem]')}
      data-page="blank"
    >
      <PageDecor side={side} />
      <img src={`${ART_BASE}songbook-vignette.svg`} alt="" draggable={false} className="w-48 opacity-25" />
    </div>
  );
}

function PageDecor({ side }: { side: 'single' | 'left' | 'right' }): ReactElement {
  const corner = `${ART_BASE}songbook-corner.svg`;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div
        className="absolute inset-0 opacity-100"
        style={{ backgroundImage: `url(${ART_BASE}songbook-vellum.svg)`, backgroundSize: '240px 240px' }}
      />
      {/* lamplight from above, and the page curving into the gutter */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_55%_at_50%_0%,rgb(230_184_107/0.10),transparent_70%)]" />
      {side !== 'right' ? <div className="absolute inset-y-0 right-0 w-10 bg-[linear-gradient(270deg,rgb(4_8_16/0.35),transparent)] max-lg:hidden" /> : null}
      {side === 'right' ? <div className="absolute inset-y-0 left-0 w-12 bg-[linear-gradient(90deg,rgb(4_8_16/0.5),transparent)]" /> : null}
      {side === 'single' ? <div className="absolute inset-y-0 left-0 w-6 bg-[linear-gradient(90deg,rgb(4_8_16/0.55),transparent)]" /> : null}
      <div className="absolute inset-2.5 rounded-[0.4rem] border border-brass/25" />
      <img src={corner} alt="" draggable={false} className="absolute top-1 left-1 size-12 opacity-80 sm:size-14" />
      <img src={corner} alt="" draggable={false} className="absolute top-1 right-1 size-12 -scale-x-100 opacity-80 sm:size-14" />
      <img src={corner} alt="" draggable={false} className="absolute bottom-1 left-1 size-12 -scale-y-100 opacity-80 sm:size-14" />
      <img src={corner} alt="" draggable={false} className="absolute right-1 bottom-1 size-12 -scale-100 opacity-80 sm:size-14" />
    </div>
  );
}

/** A small engraved rule between parts of a page (decorative). */
export function Rule({ className }: { className?: string }): ReactElement {
  return (
    <svg aria-hidden="true" viewBox="0 0 160 12" className={cx('mx-auto h-3 w-40 text-brass', className)}>
      <path d="M4 6H66M94 6H156" stroke="currentColor" strokeWidth={0.8} opacity={0.7} />
      <path d="M80 1.5q1.2 3.4 4.5 4.5q-3.3 1.1 -4.5 4.5q-1.2 -3.4 -4.5 -4.5q3.3 -1.1 4.5 -4.5Z" className="fill-amber" />
      <circle cx={70} cy={6} r={1.3} fill="currentColor" />
      <circle cx={90} cy={6} r={1.3} fill="currentColor" />
    </svg>
  );
}
