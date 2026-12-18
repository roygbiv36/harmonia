import type { CSSProperties, ReactElement, ReactNode } from 'react';
import type { Point } from '../../game';
import { cx } from '../components';

/**
 * A control placed at a world point that keeps its screen size (the world layer sets --inv = uiScale / zoom), so
 * targets stay at least 44 px at every zoom. Island renderers (src/ui/game/islands) use it for their controls.
 */
export function WorldAnchor({ at, children, className, z }: { at: Point; children: ReactNode; className?: string; z?: number }): ReactElement {
  return (
    <div
      className={cx('absolute', className)}
      style={{ left: at.x, top: at.y, transform: 'translate(-50%, -50%) scale(var(--inv))', zIndex: z } as CSSProperties}
    >
      {children}
    </div>
  );
}
