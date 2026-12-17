import type { ReactElement } from 'react';
import { Button } from '../components';

export interface HeaderProps {
  /**
   * Mode title ("Explore", "Journey", "Library"). Plain text, not a heading: each screen owns its
   * single h1 (UI_BRIEF "One h1 per screen").
   */
  title: string;
  onOpenSettings: () => void;
}

/** Compact app header: mode title and a Settings button. Pads for the top/side safe areas. */
export function Header({ title, onOpenSettings }: HeaderProps): ReactElement {
  return (
    <header className="shrink-0 border-b border-line bg-canvas pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
      <div className="mx-auto flex w-full max-w-xl items-center justify-between gap-2 px-4 py-1 landscape:max-w-4xl">
        <p className="text-lg font-bold text-ink">{title}</p>
        <Button variant="quiet" onClick={onOpenSettings} aria-haspopup="dialog">
          <span aria-hidden="true">⚙</span>
          Settings
        </Button>
      </div>
    </header>
  );
}
