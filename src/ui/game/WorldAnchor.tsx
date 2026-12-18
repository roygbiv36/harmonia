import type { CSSProperties, ReactElement, ReactNode } from 'react';
import type { Point } from '../../game';
import { cx } from '../components';

/**
 * A control placed at a world point that keeps its screen size (the world overlay sets --inv = uiScale / zoom), so
 * targets stay at least 44 px at every zoom. Island renderers (src/ui/game/islands) use it for their controls.
 *
 * `pin`: a control the player must always be able to see (a stone in reach). When the camera cannot frame it, WorldView
 * pins it to the nearest screen edge (CSS `translate`, written per camera move) with an arrow toward where it really is,
 * so the next thing to play is never off screen (docs/game/GAME-DESIGN.md §9).
 */
export function WorldAnchor({
  at,
  children,
  className,
  z,
  pin,
}: {
  at: Point;
  children: ReactNode;
  className?: string;
  z?: number;
  pin?: boolean;
}): ReactElement {
  return (
    <div
      className={cx('absolute', className)}
      style={{ left: at.x, top: at.y, transform: 'translate(-50%, -50%) scale(var(--inv))', zIndex: z } as CSSProperties}
      data-pin={pin ? '' : undefined}
    >
      {children}
      {pin ? <span aria-hidden="true" data-pin-arrow="" /> : null}
    </div>
  );
}
