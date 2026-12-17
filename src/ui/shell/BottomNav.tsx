import type { ReactElement } from 'react';
import type { Route } from '../../app';
import { cx } from '../components';

export interface BottomNavProps {
  route: Route;
  onNavigate: (route: Route) => void;
}

/** Navigation entries in display order. Practice is never a nav entry (it opens from a chord). */
export const NAV_ITEMS: readonly { route: Route; label: string }[] = [
  { route: 'explore', label: 'Explore' },
  { route: 'journey', label: 'Journey' },
  { route: 'library', label: 'Library' },
];

/**
 * Bottom navigation (Explore / Journey / Library). The active entry carries aria-current="page".
 * A plain flex child below the scrolling <main> (never sticky or overlaid), so it covers nothing.
 */
export function BottomNav({ route, onNavigate }: BottomNavProps): ReactElement {
  return (
    <nav
      aria-label="Main"
      className="shrink-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]"
    >
      <ul className="mx-auto flex w-full max-w-xl landscape:max-w-4xl">
        {NAV_ITEMS.map((item) => {
          const active = item.route === route;
          return (
            <li key={item.route} className="flex flex-1">
              <button
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onNavigate(item.route)}
                className={cx(
                  'flex min-h-touch flex-1 items-center justify-center border-t-4 px-2 text-base',
                  'lively:transition-colors',
                  active
                    ? 'border-accent font-bold text-accent-strong'
                    : 'border-transparent font-medium text-ink-muted hover:bg-sunken hover:text-ink',
                )}
              >
                {item.label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
