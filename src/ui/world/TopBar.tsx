import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { cx } from '../components';
import { DISPLAY_TITLE, GLASS_PANEL, GLYPH_BUTTON, QUIET_BUTTON } from './classes';
import { Glyph } from './Glyph';

export interface MapDestination {
  label: string;
  onSelect: () => void;
  /** Marks the current place (aria-current). */
  current?: boolean;
  /** Opens a dialog rather than a place. */
  dialog?: boolean;
}

export interface TopBarProps {
  /** Chapter / location label (display serif). Plain text: each screen owns its own h1. */
  title: string;
  /** Optional explicit back control shown before the title (legacy screens). */
  back?: { label: string; onClick: () => void };
  destinations: MapDestination[];
  onOpenSettings: () => void;
  /** When set, a quiet "Enable sound" glyph is shown (audio locked). */
  onEnableSound?: () => void;
  /** Extra glyph buttons before the map glyph (e.g. "Stop sound" while something plays). */
  children?: ReactNode;
}

/**
 * Quiet navigation (≈ top 65 px of a phone): a chapter label, an optional back control, a sound glyph while audio is
 * locked, the map glyph (Journey, Library) and the settings glyph. No tab bar.
 */
export function TopBar({ title, back, destinations, onOpenSettings, onEnableSound, children }: TopBarProps): ReactElement {
  return (
    <header className="relative z-40 flex shrink-0 items-center gap-1 pt-[max(env(safe-area-inset-top),0.25rem)] pr-[max(env(safe-area-inset-right),0.5rem)] pl-[max(env(safe-area-inset-left),0.5rem)]">
      {back ? (
        <button type="button" className={cx(QUIET_BUTTON, 'pl-1.5 text-amber')} aria-label={back.label} onClick={back.onClick}>
          <Glyph name="back" className="size-5" />
          {back.label.startsWith('Back to ') ? (
            <span className="text-ivory">
              Back<span className="max-[479px]:sr-only">{back.label.slice(4)}</span>
            </span>
          ) : (
            <span className="text-ivory">{back.label}</span>
          )}
        </button>
      ) : null}
      <p className={cx(DISPLAY_TITLE, 'min-w-0 flex-1 truncate px-2 text-[1.45rem] leading-tight')} data-testid="chapter-label">
        {title}
      </p>
      {onEnableSound ? (
        <button type="button" className={GLYPH_BUTTON} aria-label="Enable sound" title="Enable sound" onClick={onEnableSound}>
          <Glyph name="sound-off" />
        </button>
      ) : null}
      {children}
      <MapMenu destinations={destinations} />
      <button type="button" className={GLYPH_BUTTON} aria-label="Settings" aria-haspopup="dialog" title="Settings" onClick={onOpenSettings}>
        <Glyph name="settings" />
      </button>
    </header>
  );
}

/** The map glyph: a small disclosure listing the other places (Escape or a tap outside closes it). */
export function MapMenu({ destinations }: { destinations: MapDestination[] }): ReactElement {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onDown = (e: Event): void => {
      const t = e.target as Node | null;
      if (t && !panelRef.current?.contains(t) && !buttonRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        className={GLYPH_BUTTON}
        aria-label="Map"
        title="Map: Journey and Library"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        <Glyph name="map" />
      </button>
      {open ? (
        <div ref={panelRef} id={panelId} className={cx(GLASS_PANEL, 'absolute top-12 right-0 w-56 p-1.5 lively:animate-scene-fade')}>
          <p className="px-2.5 pt-1 pb-1.5 font-display text-base italic text-ivory-dim">Where to?</p>
          <ul className="flex flex-col">
            {destinations.map((d) => (
              <li key={d.label}>
                <button
                  type="button"
                  aria-current={d.current ? 'page' : undefined}
                  aria-haspopup={d.dialog ? 'dialog' : undefined}
                  className={cx(QUIET_BUTTON, 'w-full justify-start rounded-xl text-left aria-[current=page]:text-amber-bright')}
                  onClick={() => {
                    setOpen(false);
                    d.onSelect();
                  }}
                >
                  {d.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
