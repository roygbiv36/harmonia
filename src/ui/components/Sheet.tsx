import { useEffect, useId, useMemo, useRef } from 'react';
import type { KeyboardEvent, ReactElement, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './Button';
import { cx } from './cx';

export interface SheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children?: ReactNode;
  /** Element to focus when the sheet opens; defaults to the first focusable control in the content. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Wider panel (max-w-3xl instead of max-w-xl), e.g. for side-by-side content in landscape. */
  wide?: boolean;
  /**
   * 'surface' (default) is the plain panel; 'glass' is the illustrated world's quiet overlay: night glass with a fine
   * brass rim, a display-serif title and an etched close glyph (R3 overlays). Behaviour is identical.
   */
  tone?: 'surface' | 'glass';
  /** Optional decorative element drawn behind the content (glass tone), e.g. an engraved overlay ornament. */
  ornament?: ReactNode;
}

const FOCUSABLE =
  'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), ' +
  'textarea:not([disabled]), iframe, audio[controls], video[controls], [contenteditable]:not([contenteditable="false"]), ' +
  '[tabindex]:not([tabindex="-1"])';

/** Tabbable descendants in DOM order (hidden/inert elements excluded). */
export function focusableWithin(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.hasAttribute('inert') && !el.closest('[inert]') && el.getAttribute('aria-hidden') !== 'true',
  );
}

/**
 * Open sheets. Only the topmost (latest opened) sheet reacts to Escape and focus handling. The order is
 * taken from render order (`openOrder`), not effect order: effects run child-first, so a sheet nested in
 * another that opens in the same commit would otherwise register below its parent.
 */
const openSheets: { id: string; order: number }[] = [];
let openCounter = 0;

/** Escape handled by a nested widget (menu, listbox, open disclosure) is left to that widget. */
function escapeOwnedByWidget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[role="menu"], [role="listbox"], select')) return true;
  return target.getAttribute('aria-haspopup') !== null && target.getAttribute('aria-expanded') === 'true';
}

/** True when focus was dropped (the focused control unmounted or became disabled). */
function isTopmost(id: string): boolean {
  let top: { id: string; order: number } | undefined;
  for (const sheet of openSheets) if (!top || sheet.order > top.order) top = sheet;
  return top?.id === id;
}

function focusLost(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || active === document.documentElement;
}

/**
 * Modal sheet (role="dialog", aria-modal, labelled by its title). Traps Tab focus, closes on Escape
 * (a document-level capture listener, so Escape still works when the focused control unmounted or was
 * disabled and focus fell to <body>; only the topmost open sheet closes) and on a backdrop tap, pulls
 * dropped focus back to the dialog, restores focus to the opener on close, keeps the title bar (with
 * Close) pinned while the content scrolls, pads for safe areas and animates only when motion is allowed
 * (`lively:`, which honours the in-app reduced-motion override).
 */
export function Sheet({
  open,
  title,
  onClose,
  children,
  initialFocusRef,
  wide = false,
  tone = 'surface',
  ornament,
}: SheetProps): ReactElement | null {
  const glass = tone === 'glass';
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Increases each time a sheet opens; computed during render, so parents order before children.
  const openOrder = useMemo(() => (open ? (openCounter += 1) : 0), [open]);

  // Escape from anywhere in the document, for the topmost open sheet only.
  useEffect(() => {
    if (!open) return undefined;
    openSheets.push({ id: titleId, order: openOrder });
    const onDocumentKeyDown = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (!isTopmost(titleId)) return;
      if (escapeOwnedByWidget(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      onCloseRef.current();
    };
    document.addEventListener('keydown', onDocumentKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onDocumentKeyDown, true);
      const i = openSheets.findIndex((sheet) => sheet.id === titleId);
      if (i >= 0) openSheets.splice(i, 1);
    };
  }, [open, titleId, openOrder]);

  // Focus recovery: when the focused control unmounts or becomes disabled, focus falls to <body>;
  // bring it back to the dialog so keyboard and screen-reader users stay inside. `focusout` covers
  // browsers that fire it in that case; the observer covers those that do not.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return undefined;
    let cancelled = false;
    const recover = (e?: Event | MutationRecord[]): void => {
      // Focus moving between controls inside the dialog (Tab): Chrome runs microtasks between focusout and
      // focusin, when activeElement is briefly <body>, so the check below would wrongly pull focus back.
      const next = e instanceof FocusEvent ? e.relatedTarget : null;
      if (next instanceof Node && dialog.contains(next)) return;
      queueMicrotask(() => {
        if (!cancelled && dialog.isConnected && isTopmost(titleId) && focusLost()) dialog.focus();
      });
    };
    dialog.addEventListener('focusout', recover);
    const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(recover);
    observer?.observe(dialog, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'inert', 'hidden'] });
    return () => {
      cancelled = true;
      dialog.removeEventListener('focusout', recover);
      observer?.disconnect();
    };
  }, [open, titleId]);

  // Initial focus, focus restore and keeping focus inside while open.
  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const target =
      initialFocusRef?.current ??
      (contentRef.current ? focusableWithin(contentRef.current)[0] : undefined) ??
      closeRef.current ??
      dialog;
    target?.focus();

    const onFocusIn = (e: FocusEvent): void => {
      if (dialog && isTopmost(titleId) && e.target instanceof Node && !dialog.contains(e.target)) {
        (focusableWithin(dialog)[0] ?? dialog).focus();
      }
    };
    document.addEventListener('focusin', onFocusIn);
    document.body.classList.add('overflow-hidden');
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      // Nested sheets: keep the scroll lock until the last one closes (the stack was popped first).
      if (openSheets.length === 0) document.body.classList.remove('overflow-hidden');
      if (opener && opener.isConnected) opener.focus();
    };
    // initialFocusRef is read once per opening on purpose.
  }, [open, titleId]);

  if (!open) return null;

  // Escape is handled by the document-level listener above; this traps Tab inside the dialog.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const items = focusableWithin(dialogRef.current);
    if (items.length === 0) {
      e.preventDefault();
      dialogRef.current.focus();
      return;
    }
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === dialogRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || active === dialogRef.current)) {
      e.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div
      data-sheet-backdrop=""
      className={cx(
        'fixed inset-0 z-50 flex items-end justify-center sm:items-center',
        glass ? 'bg-night-deep/70 backdrop-blur-[2px]' : 'bg-night/75',
      )}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={cx(
          // A strip of backdrop always stays visible (and tappable) above the sheet on phones; the top
          // gap is at least the safe-area inset, so the pinned title bar never sits under a notch.
          'flex max-h-[calc(100dvh-max(1.5rem,env(safe-area-inset-top)))] w-full flex-col overflow-y-auto ' +
          (glass
            ? 'relative isolate rounded-t-3xl border border-b-0 border-brass/40 bg-[#0d1829]/[0.97] text-ivory shadow-[0_-10px_50px_rgb(4_8_16/0.7)] sm:rounded-3xl sm:border-b '
            : 'rounded-t-card bg-surface text-ink shadow-xl sm:rounded-card ') +
          'pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] ' +
          'pl-[max(1rem,env(safe-area-inset-left))] ' +
          'lively:transition-[translate,opacity] lively:duration-200 lively:starting:translate-y-6 ' +
          'lively:starting:opacity-0 calm:transition-none calm:starting:translate-y-0 calm:starting:opacity-100',
          wide ? 'max-w-3xl' : 'max-w-xl',
        )}
      >
        {/* Pinned title bar: Close stays reachable however long the content is. */}
        {glass && ornament ? (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]">
            {ornament}
          </div>
        ) : null}
        <div
          data-sheet-titlebar=""
          className={cx(
            'sticky top-0 z-10 flex items-center justify-between gap-2 pt-4 pb-3',
            glass ? 'border-b border-brass/20 bg-[#0d1829]/95 backdrop-blur-sm' : 'bg-surface',
          )}
        >
          <h2
            id={titleId}
            className={cx('min-w-0', glass ? 'font-display text-[1.6rem] leading-tight font-semibold tracking-wide text-ivory' : 'text-xl font-bold text-ink')}
          >
            {title}
          </h2>
          {glass ? (
            <button
              ref={closeRef}
              type="button"
              aria-label="Close"
              title="Close (Escape)"
              onClick={() => onCloseRef.current()}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-amber hover:bg-ivory/10 active:bg-ivory/15"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
                <path d="M4.6 7.4l2.8-2.8M16.6 19.4l2.8-2.8M16.6 4.6l2.8 2.8M4.6 16.6l2.8 2.8" strokeWidth={0.8} />
              </svg>
            </button>
          ) : (
            <IconButton ref={closeRef} aria-label="Close" onClick={() => onCloseRef.current()} className="shrink-0">
              ×
            </IconButton>
          )}
        </div>
        <div ref={contentRef} className="flex flex-col gap-4">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
