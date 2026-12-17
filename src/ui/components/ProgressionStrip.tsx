import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent, ReactElement } from 'react';
import type { Voicing } from '../../domain';
import { cx } from './cx';
import { FretboardDiagram } from './FretboardDiagram';
import type { Handedness } from './fretboardText';

export interface ProgressionEntry {
  key: string;
  voicing: Voicing;
  beats: number;
}

export interface ProgressionStripProps {
  entries: ProgressionEntry[];
  selectedKey?: string | null;
  playingIndex?: number | null;
  /** 0-based beat within the playing entry (BeatEvent.beat). */
  currentBeat?: number | null;
  onInspect: (key: string) => void;
  onRemove: (key: string) => void;
  onMove: (key: string, toIndex: number) => void;
  reducedMotion?: boolean;
  /** Mirrors the mini diagrams for left-handed players (default 'right'), matching every other diagram. */
  handedness?: Handedness;
  /** Playback is paused: the playing chip says "paused" instead of "now playing" (default false). */
  paused?: boolean;
  /** Empty-state text (default EMPTY_SEQUENCE_TEXT). */
  emptyMessage?: string;
  className?: string;
}

export const EMPTY_SEQUENCE_TEXT = 'Your sequence is empty — add the current chord to start a phrase.';

type MenuAction = 'earlier' | 'later' | 'remove';

interface MenuState {
  key: string;
  focus: 'first' | 'last';
}

/** Visible beat dots are capped so a 16-beat entry still fits on a chip. */
const MAX_BEAT_DOTS = 8;

/**
 * Horizontal, scrollable progression strip. Tap a chip to inspect; each chip has a "More options"
 * menu button opening an accessible menu (arrow keys, Home/End, Escape) with Move earlier /
 * Move later / Remove (items that cannot apply are not offered). HTML5 drag-to-reorder is an
 * optional extra. The playing chip is marked visually and with the text "now playing" (or "paused").
 * Mini diagrams follow `handedness`, so the strip never silently changes string order.
 */
export function ProgressionStrip({
  entries,
  selectedKey = null,
  playingIndex = null,
  currentBeat = null,
  onInspect,
  onRemove,
  onMove,
  reducedMotion = false,
  handedness = 'right',
  paused = false,
  emptyMessage = EMPTY_SEQUENCE_TEXT,
  className,
}: ProgressionStripProps): ReactElement {
  const baseId = useId();
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuButtons = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocus = useRef<{ key: string } | { index: number } | null>(null);

  const menuIndex = menu ? entries.findIndex((e) => e.key === menu.key) : -1;
  const menuEntry = menuIndex >= 0 ? entries[menuIndex] : undefined;

  // Close the menu if its entry disappeared.
  useEffect(() => {
    if (menu && menuIndex < 0) setMenu(null);
  }, [menu, menuIndex]);

  // Move focus into the menu when it opens.
  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const items = menuItems(menuRef.current);
    (menu.focus === 'last' ? items[items.length - 1] : items[0])?.focus();
  }, [menu]);

  // Restore focus after a move/remove re-rendered the list.
  useLayoutEffect(() => {
    const p = pendingFocus.current;
    if (!p) return;
    pendingFocus.current = null;
    if ('key' in p) {
      menuButtons.current.get(p.key)?.focus();
      return;
    }
    const target = entries[Math.min(p.index, entries.length - 1)];
    if (target) menuButtons.current.get(target.key)?.focus();
    else rootRef.current?.focus();
  }, [entries]);

  // Close on a pointer press outside the menu and its button.
  useEffect(() => {
    if (!menu) return undefined;
    const onPointerDown = (e: PointerEvent | MouseEvent): void => {
      const t = e.target as Node | null;
      const button = menuButtons.current.get(menu.key);
      if (t && (menuRef.current?.contains(t) || button?.contains(t))) return;
      setMenu(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [menu]);

  const closeMenu = (restoreFocus: boolean): void => {
    const key = menu?.key;
    setMenu(null);
    if (restoreFocus && key) menuButtons.current.get(key)?.focus();
  };

  const runAction = (action: MenuAction): void => {
    if (!menuEntry) return;
    const { key } = menuEntry;
    setMenu(null);
    if (action === 'remove') {
      pendingFocus.current = { index: menuIndex };
      onRemove(key);
      return;
    }
    pendingFocus.current = { key };
    menuButtons.current.get(key)?.focus();
    onMove(key, action === 'earlier' ? menuIndex - 1 : menuIndex + 1);
  };

  const onMenuKeyDown = (e: KeyboardEvent<HTMLUListElement>): void => {
    const items = menuItems(e.currentTarget);
    const current = items.indexOf(document.activeElement as HTMLElement);
    const focusAt = (i: number): void => items[(i + items.length) % items.length]?.focus();
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        e.preventDefault();
        focusAt(current + 1);
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        e.preventDefault();
        focusAt(current - 1);
        break;
      case 'Home':
        e.preventDefault();
        focusAt(0);
        break;
      case 'End':
        e.preventDefault();
        focusAt(items.length - 1);
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
        break;
      case 'Tab':
        closeMenu(false);
        break;
      default:
        break;
    }
  };

  const onMenuButtonKeyDown = (key: string) => (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setMenu({ key, focus: e.key === 'ArrowUp' ? 'last' : 'first' });
    } else if (e.key === 'Escape' && menu?.key === key) {
      e.preventDefault();
      e.stopPropagation();
      setMenu(null);
    }
  };

  const onDrop = (toIndex: number) => (e: DragEvent<HTMLLIElement>): void => {
    e.preventDefault();
    const key = dragKey ?? e.dataTransfer?.getData('text/plain');
    setDragKey(null);
    if (!key) return;
    const from = entries.findIndex((x) => x.key === key);
    if (from >= 0 && from !== toIndex) onMove(key, toIndex);
  };

  if (entries.length === 0) {
    return (
      <div ref={rootRef} tabIndex={-1} className={cx('rounded-card bg-sunken p-4', className)}>
        <p className="text-sm text-ink-muted">{emptyMessage}</p>
      </div>
    );
  }

  const menuId = `${baseId}-menu`;
  const playingText = paused ? 'paused' : 'now playing';

  return (
    <div ref={rootRef} tabIndex={-1} className={cx('flex flex-col gap-2', className)}>
      <ol role="list" aria-label="Sequence" className="flex gap-2 overflow-x-auto rounded-card bg-sunken p-2">
        {entries.map((entry, index) => {
          const symbol = entry.voicing.displayName;
          const position = index + 1;
          const playing = playingIndex === index;
          const selected = selectedKey === entry.key;
          const open = menu?.key === entry.key;
          return (
            <li
              key={entry.key}
              data-key={entry.key}
              data-playing={playing ? 'true' : undefined}
              draggable
              onDragStart={(e) => {
                setDragKey(entry.key);
                e.dataTransfer?.setData('text/plain', entry.key);
              }}
              onDragEnd={() => setDragKey(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={onDrop(index)}
              className={cx(
                'flex shrink-0 items-stretch rounded-xl border-2 bg-surface',
                playing ? 'border-accent ring-2 ring-accent' : selected ? 'border-accent' : 'border-line',
                dragKey === entry.key && 'opacity-60',
              )}
            >
              <button
                type="button"
                aria-current={selected ? 'true' : undefined}
                aria-label={`${symbol}, ${entry.beats} ${entry.beats === 1 ? 'beat' : 'beats'}, position ${position}${playing ? `, ${playingText}` : ''}`}
                onClick={() => onInspect(entry.key)}
                className={cx(
                  'flex min-h-touch min-w-touch items-center gap-2 rounded-l-xl py-1 pl-2 pr-1 text-left',
                  selected ? 'bg-accent-soft' : 'hover:bg-sunken',
                )}
              >
                <FretboardDiagram voicing={entry.voicing} size="mini" handedness={handedness} className="w-8" />
                <span className="flex flex-col">
                  {/* {' '} keeps the visible words separated so they match the aria-label (label-in-name). */}
                  <span className="text-base font-bold leading-tight text-ink">{symbol}</span>{' '}
                  <span className="text-xs text-ink-muted">
                    {entry.beats} {entry.beats === 1 ? 'beat' : 'beats'}
                  </span>{' '}
                  {playing ? <span className="text-xs font-semibold text-accent-strong">{playingText}</span> : null}
                  {playing && currentBeat !== null ? (
                    <BeatDots beats={entry.beats} current={currentBeat} reducedMotion={reducedMotion} />
                  ) : null}
                </span>
              </button>
              <button
                type="button"
                ref={(el) => {
                  if (el) menuButtons.current.set(entry.key, el);
                  else menuButtons.current.delete(entry.key);
                }}
                aria-label={`More options for ${symbol}, position ${position}`}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                onClick={() => (open ? setMenu(null) : setMenu({ key: entry.key, focus: 'first' }))}
                onKeyDown={onMenuButtonKeyDown(entry.key)}
                className={cx(
                  'flex min-h-touch min-w-touch items-center justify-center rounded-r-xl text-xl text-ink',
                  open ? 'bg-sunken' : 'hover:bg-sunken',
                )}
              >
                <span aria-hidden="true">⋯</span>
              </button>
            </li>
          );
        })}
      </ol>
      {menu && menuEntry ? (
        <ul
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={`Options for ${menuEntry.voicing.displayName}, position ${menuIndex + 1}`}
          onKeyDown={onMenuKeyDown}
          className="flex flex-wrap gap-1 rounded-card border border-line bg-surface p-1 shadow-md"
        >
          {menuIndex > 0 ? <MenuItem label="Move earlier" onSelect={() => runAction('earlier')} /> : null}
          {menuIndex < entries.length - 1 ? <MenuItem label="Move later" onSelect={() => runAction('later')} /> : null}
          <MenuItem label="Remove" onSelect={() => runAction('remove')} />
        </ul>
      ) : null}
    </div>
  );
}

function menuItems(menu: HTMLElement): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

function MenuItem({ label, onSelect }: { label: string; onSelect: () => void }): ReactElement {
  return (
    <li role="none">
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        onClick={onSelect}
        className="min-h-touch rounded-lg px-3 text-sm font-semibold text-ink hover:bg-sunken focus-visible:bg-sunken"
      >
        {label}
      </button>
    </li>
  );
}

function BeatDots({ beats, current, reducedMotion }: { beats: number; current: number; reducedMotion: boolean }): ReactElement {
  const count = Math.max(1, Math.min(beats, MAX_BEAT_DOTS));
  const active = beats > MAX_BEAT_DOTS ? Math.floor((current / beats) * count) : current;
  return (
    <span aria-hidden="true" data-beat={current} className="mt-0.5 flex gap-0.5">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={cx(
            'size-1.5 rounded-full',
            !reducedMotion && 'lively:transition-colors calm:transition-none',
            i === active ? 'bg-accent' : 'bg-line',
          )}
        />
      ))}
    </span>
  );
}
