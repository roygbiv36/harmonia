import type { ButtonHTMLAttributes, ReactElement, ReactNode, Ref } from 'react';
import { cx } from './cx';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet';

/** Shared base: ≥44px touch target, visible focus (base layer outline), calm disabled state. */
export const BUTTON_BASE =
  'inline-flex min-h-touch min-w-touch select-none items-center justify-center gap-2 rounded-xl font-semibold ' +
  'motion-safe:transition-colors calm:transition-none disabled:cursor-not-allowed disabled:opacity-50';

export const BUTTON_VARIANTS: Readonly<Record<ButtonVariant, string>> = {
  primary: 'bg-accent text-white hover:bg-accent-strong active:bg-accent-strong disabled:hover:bg-accent',
  secondary: 'border border-line bg-surface text-ink hover:bg-sunken active:bg-sunken disabled:hover:bg-surface',
  quiet: 'bg-transparent text-ink hover:bg-sunken active:bg-sunken disabled:hover:bg-transparent',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Default 'secondary'. */
  variant?: ButtonVariant;
  ref?: Ref<HTMLButtonElement>;
}

/** Text button primitive (type="button" unless given). */
export function Button({ variant = 'secondary', className, type = 'button', ref, ...rest }: ButtonProps): ReactElement {
  return (
    <button ref={ref} type={type} className={cx(BUTTON_BASE, 'px-4 text-base', BUTTON_VARIANTS[variant], className)} {...rest} />
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> {
  /** Required: icon buttons have no visible text. */
  'aria-label': string;
  /** Inline SVG or a text glyph; hidden from assistive technology. */
  children: ReactNode;
  /** Default 'quiet'. */
  variant?: ButtonVariant;
  ref?: Ref<HTMLButtonElement>;
}

/** Square ≥44px icon-only button; the glyph is aria-hidden and the aria-label names the action. */
export function IconButton({
  variant = 'quiet',
  className,
  type = 'button',
  children,
  ref,
  ...rest
}: IconButtonProps): ReactElement {
  return (
    <button ref={ref} type={type} className={cx(BUTTON_BASE, 'p-0 text-xl leading-none', BUTTON_VARIANTS[variant], className)} {...rest}>
      <span aria-hidden="true">{children}</span>
    </button>
  );
}
