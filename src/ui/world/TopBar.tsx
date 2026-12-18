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
  /**
   * Scene notices. They take a full row under the bar, except on short screens (a phone held sideways), where they sit
   * inside the bar between the title and the glyphs so the scene keeps its height.
   */
  notices?: ReactNode;
  /** The Moment chip (overlays the title slot only, so it never covers a control and takes no layout height). */
  moment?: ReactNode;
  /** The listening glyph (ADR 0016), shown before the map glyph. */
  listening?: ReactNode;
}

/**
 * Quiet navigation (≈ top 65 px of a phone): a chapter label, an optional back control, a sound glyph while audio is
 * locked, the map glyph (Journey, Library) and the settings glyph. No tab bar.
 */
export function TopBar({ title, back, destinations, onOpenSettings, onEnableSound, children, notices, moment, listening }: TopBarProps): ReactElement {
  return (
    <header className="relative z-40 flex shrink-0 flex-wrap items-center gap-x-1 pt-[max(env(safe-area-inset-top),0.25rem)] pr-[max(env(safe-area-inset-right),0.5rem)] pl-[max(env(safe-area-inset-left),0.5rem)]">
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
      <div className={cx('relative flex min-h-11 min-w-0 flex-1 items-center', notices ? 'short:flex-none' : undefined)}>
        <p
          className={cx(DISPLAY_TITLE, 'line-clamp-2 px-2 text-[1.45rem] leading-[1.05] max-[479px]:text-[1.2rem]')}
          data-testid="chapter-label"
        >
          {title}
        </p>
        {moment}
      </div>
      {notices ? <div className="order-last min-w-0 basis-full short:order-none short:flex-1 short:basis-0">{notices}</div> : null}
      {onEnableSound ? (
        <button type="button" className={GLYPH_BUTTON} aria-label="Enable sound" title="Enable sound" onClick={onEnableSound}>
          <Glyph name="sound-off" />
        </button>
      ) : null}
      {children}
      {listening}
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
        title="Map: places and the archipelago"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        <Glyph name="map" />
      </button>
      {open ? (
        <div ref={panelRef} id={panelId} data-testid="map-menu" className={cx(GLASS_PANEL, 'absolute top-12 right-0 w-56 p-1.5 lively:animate-scene-fade')}>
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
