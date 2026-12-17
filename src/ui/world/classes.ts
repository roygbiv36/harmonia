/**
 * Class vocabulary of the illustrated world (R2). R3 scenes (atlas, discoveries, library, phrase instrument) reuse
 * these so every screen reads as one crafted object family: etched gold glyph buttons, brass primaries, night-glass
 * panels, display-serif titles and small ivory captions. Tailwind utilities only (src/styles/app.css holds tokens).
 */

/** Base URL of the runtime art kit in public/art/ (relative, so the app works under any base path). */
export const ART_BASE = `${import.meta.env.BASE_URL}art/`;

/** Round etched-gold glyph button: 44 px target, amber glyph, quiet hover, visible focus from the base layer. */
export const GLYPH_BUTTON =
  'inline-flex size-11 shrink-0 select-none items-center justify-center rounded-full text-amber ' +
  'hover:bg-ivory/10 active:bg-ivory/15 aria-pressed:bg-amber/20 aria-pressed:text-amber-bright ' +
  'disabled:cursor-not-allowed disabled:opacity-40 lively:transition-colors';

/** Glyph button with a caption underneath (bottom controls). The caption is the start of the accessible name. */
export const CAPTIONED_BUTTON =
  'flex min-h-11 min-w-12 shrink-0 select-none flex-col items-center justify-center gap-0.5 rounded-2xl px-1.5 py-1 ' +
  'text-amber hover:bg-ivory/10 active:bg-ivory/15 aria-pressed:bg-amber/15 aria-pressed:text-amber-bright ' +
  'disabled:cursor-not-allowed disabled:opacity-40 lively:transition-colors';

/** Small caption under a glyph (≥ 11 px, ivory-dim: 7:1 on night glass). */
export const GLYPH_CAPTION = 'text-[11px] font-medium leading-none tracking-wide text-ivory-dim';

/** Brass primary (the one main action in a cluster): night text on amber, 10:1. */
export const BRASS_BUTTON =
  'inline-flex min-h-11 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 font-semibold text-night ' +
  'bg-[linear-gradient(180deg,#f3d595,#e6b86b_55%,#c9a15a)] shadow-[inset_0_1px_0_rgb(255_255_255/0.5),0_2px_10px_rgb(7_13_24/0.55)] ' +
  'hover:brightness-105 active:brightness-95 disabled:cursor-not-allowed disabled:opacity-50';

/** Quiet text button on night glass. */
export const QUIET_BUTTON =
  'inline-flex min-h-11 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 font-medium text-ivory ' +
  'hover:bg-ivory/10 active:bg-ivory/15 disabled:cursor-not-allowed disabled:opacity-50';

/** Night-glass panel with a fine brass rim (preview card, legend, menus, notices). */
export const GLASS_PANEL =
  'rounded-2xl border border-brass/35 bg-night/85 text-ivory shadow-[0_8px_30px_rgb(7_13_24/0.6)] backdrop-blur-sm';

/** Scene title (chapter / location label). */
export const DISPLAY_TITLE = 'font-display font-semibold tracking-wide text-ivory';

/** Invitation line of the storyboard. */
export const INVITATION = 'font-display text-xl italic leading-snug text-ivory [text-shadow:0_1px_8px_rgb(7_13_24/0.9)]';
