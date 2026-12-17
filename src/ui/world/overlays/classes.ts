/**
 * Class vocabulary of the quiet overlays (Settings, Practice, Note practice): night glass, ivory text, amber accents,
 * engraved brass rules. Tailwind utilities only. All text pairs meet WCAG AA on the overlay glass (#0d1829):
 * ivory 15:1, ivory-dim 9.5:1, amber 9.6:1.
 */

/** A section inside an overlay, separated by an engraved rule. */
export const OVERLAY_SECTION = 'flex flex-col gap-2 border-t border-brass/20 pt-4 first:border-t-0 first:pt-0';

/** Section heading (display serif, small caps feel). */
export const OVERLAY_HEADING = 'font-display text-xl font-semibold tracking-wide text-amber-bright';

/** Secondary text. */
export const OVERLAY_MUTED = 'text-sm leading-relaxed text-ivory-dim';

/** A checkbox or radio row: the whole label is the ≥ 44 px touch target. */
export const OVERLAY_CHOICE_ROW =
  'flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 py-1 text-base text-ivory hover:bg-ivory/5';

/** Native checkbox / radio tinted amber. */
export const OVERLAY_CHOICE_INPUT = 'size-6 shrink-0 cursor-pointer accent-amber';

/** Text input / select on glass. */
export const OVERLAY_FIELD =
  'min-h-11 w-full rounded-xl border border-brass/40 bg-night px-3 text-base text-ivory placeholder:text-ivory-dim/80';

/** A calm, never-red feedback slip (positive: moss light; neutral: indigo). */
export const CALM_SLIP = 'rounded-2xl border border-moss/50 bg-[#16302a] p-3 text-base text-[#cfe9d6]';
export const NEUTRAL_SLIP = 'rounded-2xl border border-brass/25 bg-indigo/60 p-3 text-base text-ivory';
