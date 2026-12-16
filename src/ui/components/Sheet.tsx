import { useEffect, useId, useRef } from 'react';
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
 * Modal sheet (role="dialog", aria-modal, labelled by its title). Traps Tab focus, closes on Escape
 * and on a backdrop tap, restores focus to the opener on close, pads for safe areas and animates
 * only when motion is allowed.
 */
export function Sheet({ open, title, onClose, children, initialFocusRef, wide = false }: SheetProps): ReactElement | null {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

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
      if (dialog && e.target instanceof Node && !dialog.contains(e.target)) {
        (focusableWithin(dialog)[0] ?? dialog).focus();
      }
    };
    document.addEventListener('focusin', onFocusIn);
    document.body.classList.add('overflow-hidden');
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.body.classList.remove('overflow-hidden');
      if (opener && opener.isConnected) opener.focus();
    };
    // initialFocusRef is read once per opening on purpose.
  }, [open]);

  if (!open) return null;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      onCloseRef.current();
      return;
    }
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center"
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
          'flex max-h-dvh w-full flex-col overflow-y-auto rounded-t-card bg-surface text-ink shadow-xl sm:rounded-card ' +
          'pt-[max(1rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] ' +
          'pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] ' +
          'motion-safe:transition-[translate,opacity] motion-safe:duration-200 motion-safe:starting:translate-y-6 ' +
          'motion-safe:starting:opacity-0 calm:transition-none calm:starting:translate-y-0 calm:starting:opacity-100',
          wide ? 'max-w-3xl' : 'max-w-xl',
        )}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-xl font-bold text-ink">
            {title}
          </h2>
          <IconButton ref={closeRef} aria-label="Close" onClick={() => onCloseRef.current()}>
            ×
          </IconButton>
        </div>
        <div ref={contentRef} className="flex flex-col gap-4">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
