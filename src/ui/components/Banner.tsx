import type { ReactElement, ReactNode } from 'react';
import { IconButton } from './Button';
import { cx } from './cx';

export interface BannerProps {
  tone: 'info' | 'warning';
  children: ReactNode;
  /** When given, a "Dismiss" button is shown. */
  onDismiss?: () => void;
}

const TONES: Readonly<Record<BannerProps['tone'], string>> = {
  info: 'border-line bg-sunken',
  warning: 'border-accent bg-accent-soft',
};

/**
 * Calm inline notice (session-only storage, audio unsupported, …). Never red. Wraps at large text: the
 * Dismiss button moves below the text instead of squeezing it.
 */
export function Banner({ tone, children, onDismiss }: BannerProps): ReactElement {
  return (
    <div role="status" data-tone={tone} className={cx('flex flex-wrap items-start gap-2 rounded-card border p-3 text-ink', TONES[tone])}>
      <span aria-hidden="true" className={cx('mt-0.5 shrink-0 font-bold', tone === 'warning' ? 'text-accent-strong' : 'text-ink-muted')}>
        {tone === 'warning' ? '!' : 'i'}
      </span>
      <div className="min-w-0 flex-1 basis-40 self-center text-sm">
        <span className="sr-only">{tone === 'warning' ? 'Note: ' : 'Info: '}</span>
        {children}
      </div>
      {onDismiss ? (
        <IconButton aria-label="Dismiss" onClick={onDismiss} className="-my-2 -mr-2 ml-auto shrink-0">
          ×
        </IconButton>
      ) : null}
    </div>
  );
}
