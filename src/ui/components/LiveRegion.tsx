import type { ReactElement } from 'react';

export interface LiveRegionProps {
  message: string;
}

/** Polite, visually hidden status region ("Playing Em", "Stopped", "Saved"). */
export function LiveRegion({ message }: LiveRegionProps): ReactElement {
  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
      {message}
    </div>
  );
}
