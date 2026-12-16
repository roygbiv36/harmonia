/**
 * Shared Tailwind class strings for the Journey, Library and Settings views (utilities only — no CSS
 * files). Kept as constants so long class lists stay readable and consistent.
 */

/** Card surface used for list items and step panels. */
export const CARD = 'rounded-card border border-line bg-surface p-4';

/** Section heading (h2) inside a screen. */
export const SECTION_HEADING = 'text-lg font-bold text-ink';

/** Secondary text. */
export const MUTED_TEXT = 'text-sm text-ink-muted';

/** Screen title (one h1 per screen). */
export const SCREEN_TITLE = 'text-2xl font-bold text-ink focus:outline-none';

/** Gentle positive pill (completed, saved) — calm green, always with an icon and text. */
export const CALM_PILL = 'inline-flex items-center gap-1 rounded-full bg-calm-soft px-3 py-1 text-sm font-semibold text-calm';

/** Wrapping row of buttons. */
export const BUTTON_ROW = 'flex flex-wrap items-center gap-2';

/** Text input / select sized for touch. */
export const FIELD =
  'min-h-touch w-full rounded-xl border border-line bg-surface px-3 text-base text-ink placeholder:text-ink-muted';

/** A checkbox or radio row: the whole label is the ≥44px touch target. */
export const CHOICE_ROW =
  'flex min-h-touch cursor-pointer items-center gap-3 rounded-xl px-2 py-1 text-base text-ink hover:bg-sunken';

/** Native checkbox / radio sized for touch, tinted with the accent. */
export const CHOICE_INPUT = 'h-6 w-6 shrink-0 cursor-pointer accent-accent';
