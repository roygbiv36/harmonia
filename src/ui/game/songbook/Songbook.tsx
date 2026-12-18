/**
 * Lumen's songbook (GAME-DESIGN §5 island 7, replacing the Library and the phrase scene): a small leather-bound book
 * opened over the world. A frontispiece, one page per saved song, a page to write a song by hand, the learned shapes
 * and "Keep a copy". Phones turn one page at a time; wide screens show a two-page spread. The guitar turns the pages
 * (see listening.ts); touch and keys do the same (‹ ›, arrow keys, Page Up / Page Down). A modal dialog: focus stays
 * inside, Escape closes, focus returns to what opened it.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../../app';
import { getVoicing } from '../../../catalog';
import type { Gesture } from '../../../game/gestures';
import { cx } from '../../components';
import { focusableWithin } from '../../components/Sheet';
import { ART_BASE } from '../../world/classes';
import { WIDE_QUERY, useMediaQuery } from '../../world/hooks';
import { CopyPage, ShapesPage, TitlePage } from './BackPages';
import { DraftPage } from './DraftPage';
import { useBookListening } from './listening';
import { activePage, bookPages, draftAtRisk, spreadStart, type BookPage } from './model';
import { BlankPage, Page, StringGlyph } from './parts';
import { SongPage } from './SongPage';

export interface SongbookProps {
  open: boolean;
  onClose: () => void;
  /** Open at this saved song's page (e.g. the song the Loom just wove). */
  initialSongId?: string | null;
  /** Open at a page of the back matter instead ('draft': the page being written). */
  initialPage?: 'draft' | 'shapes' | 'copy' | null;
}

export function Songbook(props: SongbookProps): ReactElement | null {
  const { state } = useApp();
  // The book opens on its saved songs, so it waits for them to load (initialSongId must find its page).
  if (!props.open || state.status === 'loading') return null;
  return createPortal(<Book {...props} />, document.body);
}

function pageWords(p: BookPage): string {
  switch (p.kind) {
    case 'title':
      return 'the title page';
    case 'song':
      return `“${p.song.name}”`;
    case 'draft':
      return 'the page for writing a song';
    case 'shapes':
      return 'Learned shapes';
    case 'copy':
      return 'Keep a copy';
  }
}

function helpWords(p: BookPage | undefined): string {
  const turn = 'Pluck the A string twice for the previous page, the D string twice for the next, the B string twice to close the book.';
  if (!p) return turn;
  if (p.kind === 'song') return `This is “${p.song.name}”. Pluck the low E twice to hear it, the G string twice to play along: strum each chord as Lumen reaches its stone. ${turn}`;
  if (p.kind === 'draft') return `Write a song here, or walk stones at the Loom. Pluck the G string twice to play along with it. ${turn}`;
  return turn;
}

function Book({ onClose, initialSongId = null, initialPage = null }: SongbookProps): ReactElement {
  const { state, actions } = useApp();
  const wide = useMediaQuery(WIDE_QUERY);
  const perView: 1 | 2 = wide ? 2 : 1;
  const pages = useMemo(() => bookPages(state.savedSequences), [state.savedSequences]);
  const titleId = useId();
  const baseId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const initialIndex = useMemo(() => {
    if (initialSongId) {
      const i = pages.findIndex((p) => p.kind === 'song' && p.song.id === initialSongId);
      if (i >= 0) return i;
    }
    if (initialPage) {
      const i = pages.findIndex((p) => p.kind === initialPage);
      if (i >= 0) return i;
    }
    return 0;
    // only when the book opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The page shown (on a spread, the left page is spreadStart of it). Kept by key so deleting or adding songs never
  // jumps to another song.
  const [pageKey, setPageKey] = useState(pages[initialIndex]?.key ?? 'title');
  // The page holding focus stays in view when songs are added or removed (keeping a song moves the page being written
  // to the next spread); a torn-out page leaves the book open where it was.
  const focusKey = useRef<string | null>(null);
  const lastIndex = useRef(initialIndex);
  const lastPages = useRef(pages);
  if (lastPages.current !== pages) {
    lastPages.current = pages;
    const fk = focusKey.current;
    const fi = fk ? pages.findIndex((p) => p.key === fk) : -1;
    const cur = pages.findIndex((p) => p.key === pageKey);
    if (fi >= 0 && (cur < 0 || spreadStart(fi, perView) !== spreadStart(cur, perView))) setPageKey(fk!);
    else if (cur < 0) setPageKey(pages[Math.max(0, Math.min(lastIndex.current - 1, pages.length - 1))]?.key ?? 'title');
  }
  const found = pages.findIndex((p) => p.key === pageKey);
  const index = found >= 0 ? found : Math.max(0, Math.min(lastIndex.current - 1, pages.length - 1));
  if (found >= 0) lastIndex.current = found;
  const start = spreadStart(index, perView);
  const last = pages.length - 1;
  const lastStart = spreadStart(last, perView);
  const actIndex = activePage(pages, start, perView);
  const act = pages[actIndex];
  const [status, setStatus] = useState('');

  const pageChords = useMemo(() => {
    if (act?.kind === 'song') return act.song.entries.map((e) => e.voicingId).filter((id) => getVoicing(id));
    if (act?.kind === 'draft') return state.draft.entries.map((e) => e.voicingId);
    return [];
  }, [act, state.draft.entries]);

  const turnTo = useCallback(
    (to: number, how?: string) => {
      const clamped = Math.max(0, Math.min(pages.length - 1, to));
      const s = spreadStart(clamped, perView);
      const p = pages[s];
      if (!p) return;
      setPageKey(p.key);
      const words = perView === 2 && pages[s + 1] ? `${pageWords(p)} and ${pageWords(pages[s + 1]!)}` : pageWords(p);
      setStatus(`${how ? `${how} ` : ''}Page ${s + 1} of ${pages.length}: ${words}.`);
    },
    [pages, perView],
  );
  const prev = (how?: string): void => {
    if (start <= 0) {
      setStatus('This is the first page.');
      return;
    }
    turnTo(start - perView, how);
  };
  const next = (how?: string): void => {
    if (start >= lastStart) {
      setStatus('This is the last page.');
      return;
    }
    turnTo(start + perView, how);
  };

  const onGesture = (g: Gesture): void => {
    if (g.kind === 'choose') {
      if (g.string === 1) prev('A string:');
      else if (g.string === 2) next('D string:');
      else if (g.string === 4) {
        setStatus('Closing the songbook.');
        onCloseRef.current();
      } else if (g.string === 3) {
        if (listen.mode === 'play-along') {
          listen.stop();
          setStatus('Stopped playing along.');
        } else if (act && (act.kind === 'song' || act.kind === 'draft') && pageChords.length >= 2) {
          listen.startPlayAlong(act.kind === 'song' ? act.song.id : 'draft', pageChords);
          setStatus(`Playing along. Strum ${getVoicing(pageChords[0]!)?.displayName ?? ''} to begin.`);
        } else {
          setStatus('Turn to a song with two or more chords to play along.');
        }
      }
      return;
    }
    if (g.kind === 'help') {
      setStatus(`Lumen helps. ${helpWords(act)}`);
      return;
    }
    // hear: this song sounds (never replacing unkept chords without asking)
    if (act?.kind === 'song') {
      if (draftAtRisk(state, act.song.id)) {
        setStatus('The song you are writing has chords not kept yet. Touch Play on this page to choose.');
        return;
      }
      listen.stop();
      void actions.loadSequence(act.song.id, { route: null }).then(() => actions.playDraft());
      setStatus(`Playing “${act.song.name}”.`);
    } else if (act?.kind === 'draft' && state.draft.entries.length > 0) {
      listen.stop();
      void actions.playDraft();
      setStatus('Playing the song you are writing.');
    } else {
      setStatus('Turn to a song to hear it.');
    }
  };

  const listen = useBookListening({
    open: true,
    pageChords,
    onGesture: (g) => onGestureRef.current(g),
    onRecord: (id) => actions.addToDraft(id),
  });
  const onGestureRef = useRef(onGesture);
  onGestureRef.current = onGesture;

  // The song being written changed under its play-along: stop following it.
  const draftKeys = state.draft.entries.map((e) => e.key).join('|');
  const draftKeysRef = useRef(draftKeys);
  useEffect(() => {
    if (draftKeysRef.current !== draftKeys && listen.mode === 'play-along' && listen.songKey === 'draft') listen.stop();
    draftKeysRef.current = draftKeys;
  }, [draftKeys, listen]);
  // Turning pages ends a play-along of a song no longer in view.
  useEffect(() => {
    if (listen.mode !== 'play-along') return;
    const visible = pages.slice(start, start + perView).some((p) => (p.kind === 'song' ? p.song.id : p.kind === 'draft' ? 'draft' : null) === listen.songKey);
    if (!visible) listen.stop();
  }, [start, perView, pages, listen]);

  // Focus: into the book on open, back to the opener on close; Tab stays inside; Escape closes (unless a dialog opened
  // over the book, like Practice, or an inline form owns it).
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    const onDocKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const others = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter((d) => d !== dialog);
      if (others.length > 0) return;
      e.preventDefault();
      onCloseRef.current();
    };
    const onFocusIn = (e: FocusEvent): void => {
      const dialog = dialogRef.current;
      if (!dialog || !(e.target instanceof Node) || dialog.contains(e.target)) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return; // a dialog over the book
      (focusableWithin(dialog)[0] ?? dialog).focus();
    };
    document.addEventListener('keydown', onDocKey);
    document.addEventListener('focusin', onFocusIn);
    document.body.classList.add('overflow-hidden');
    return () => {
      document.removeEventListener('keydown', onDocKey);
      document.removeEventListener('focusin', onFocusIn);
      document.body.classList.remove('overflow-hidden');
      if (opener && opener.isConnected) opener.focus();
    };
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Tab' && dialogRef.current) {
      const items = focusableWithin(dialogRef.current);
      if (items.length === 0) return;
      const first = items[0]!;
      const lastItem = items[items.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialogRef.current)) {
        e.preventDefault();
        lastItem.focus();
      } else if (!e.shiftKey && active === lastItem) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select, [data-keys="own"], details, [role="group"]')) return;
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      prev();
    } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      e.preventDefault();
      next();
    }
  };

  const renderPage = (p: BookPage, side: 'single' | 'left' | 'right'): ReactNode => {
    const headingId = `${baseId}-${p.key}`;
    let body: ReactNode;
    switch (p.kind) {
      case 'title':
        body = <TitlePage headingId={headingId} onWrite={() => turnTo(pages.findIndex((x) => x.kind === 'draft'))} />;
        break;
      case 'song':
        body = (
          <SongPage
            song={p.song}
            number={p.number}
            headingId={headingId}
            listen={listen}
            onEdit={() => turnTo(pages.findIndex((x) => x.kind === 'draft'), 'Editing.')}
            onDeleted={() => {
              setStatus(`Torn out. Page ${Math.max(1, index)} of ${pages.length - 1}.`);
              dialogRef.current?.focus();
            }}
          />
        );
        break;
      case 'draft':
        body = <DraftPage headingId={headingId} listen={listen} />;
        break;
      case 'shapes':
        body = <ShapesPage headingId={headingId} />;
        break;
      case 'copy':
        body = <CopyPage headingId={headingId} />;
        break;
    }
    return (
      <Page key={p.key} pageKey={p.key} labelledBy={headingId} kind={p.kind} side={side}>
        {body}
      </Page>
    );
  };

  const shown = pages.slice(start, start + perView);
  const atFirst = start <= 0;
  const atLast = start >= lastStart;
  const pageNumber = perView === 2 && shown.length === 2 ? `Pages ${start + 1}–${start + 2} of ${pages.length}` : `Page ${start + 1} of ${pages.length}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-night-deep/80 p-1.5 pt-[max(0.375rem,env(safe-area-inset-top))] pb-[max(0.375rem,env(safe-area-inset-bottom))] backdrop-blur-[2px] sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current();
      }}
      data-testid="songbook-backdrop"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Lumen’s songbook"
        aria-describedby={`${baseId}-how`}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          focusKey.current = (e.target as HTMLElement).closest<HTMLElement>('[data-page-key]')?.dataset.pageKey ?? null;
        }}
        className={cx(
          'relative flex h-full max-h-[56rem] w-full flex-col rounded-[1.25rem] p-2 pl-4 shadow-[0_24px_70px_rgb(2_4_10/0.85)] focus:outline-none sm:p-3 sm:pl-6',
          perView === 2 ? 'max-w-[76rem] lg:p-4' : 'max-w-[32rem]',
          'lively:animate-scene-fade',
        )}
        style={{ backgroundImage: `url(${ART_BASE}songbook-leather.svg)`, backgroundSize: '100% 100%' }}
        data-testid="songbook"
        data-page={pages[start]?.kind}
        data-spread={perView === 2 ? 'true' : 'false'}
      >
        <p id={`${baseId}-how`} className="sr-only">
          A book of your songs. Turn pages with the arrow keys or the page buttons; with listening on, pluck the A string twice
          for the previous page, D for the next, G to play along, B to close.
        </p>
        {/* the spine on phones (the left edge), the stitched gutter on a spread */}
        {perView === 1 ? (
          <img src={`${ART_BASE}songbook-spine.svg`} alt="" aria-hidden="true" draggable={false} className="pointer-events-none absolute inset-y-3 left-0 w-3.5 rounded-l-xl sm:w-5" />
        ) : null}
        {/* the ribbon bookmark hangs from the top edge */}
        <img
          src={`${ART_BASE}songbook-ribbon.svg`}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="pointer-events-none absolute -top-1 right-16 z-20 h-16 w-5 object-cover object-bottom drop-shadow-[0_3px_3px_rgb(2_4_10/0.6)] sm:right-24 sm:h-20 sm:w-6"
        />
        <div className="relative flex min-h-0 flex-1">
          {/* the page block's cream edges (decorative) */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-1 -right-1 w-1.5 rounded-r-md bg-[repeating-linear-gradient(90deg,#e9dcc1_0,#e9dcc1_1px,#b8a98a_1px,#b8a98a_2px)] opacity-80" />
          <div className="relative flex min-h-0 flex-1 overflow-hidden rounded-[0.6rem] shadow-[inset_0_0_0_1px_rgb(201_161_90/0.35)]">
            {perView === 2 ? (
              // One keyed list, so a page moving from right to left keeps its state (an open form, focus).
              [
                shown[0] ? renderPage(shown[0], 'left') : null,
                <div key="gutter" aria-hidden="true" className="relative w-3 shrink-0 bg-[linear-gradient(90deg,rgb(4_8_16/0.8),rgb(20_35_61/0.4)_50%,rgb(4_8_16/0.8))]">
                  <div className="absolute inset-y-0 left-1/2 w-px bg-brass/30" />
                </div>,
                shown[1] ? renderPage(shown[1], 'right') : <BlankPage key="blank" side="right" />,
              ]
            ) : (
              shown[0] && renderPage(shown[0], 'single')
            )}
          </div>
        </div>
        {/* the page turns and the clasp: carved like signposts with the string that chooses them */}
        <nav aria-label="Songbook pages" className="relative z-10 flex items-center gap-2 pt-2 sm:pt-2.5">
          <button
            type="button"
            className={TURN}
            onClick={() => prev()}
            aria-disabled={atFirst}
            data-sign="A"
            title="Previous page (or pluck the A string twice)"
          >
            <StringGlyph letter="A" />
            <span aria-hidden="true" className="text-lg leading-none">
              ‹
            </span>
            <span className="max-[359px]:sr-only">Previous page</span>
          </button>
          <p className="min-w-0 flex-1 text-center font-display text-sm text-[#e9d3a8]" data-testid="songbook-page-number">
            {pageNumber}
          </p>
          <button type="button" className={TURN} onClick={() => next()} aria-disabled={atLast} data-sign="D" title="Next page (or pluck the D string twice)">
            <span className="max-[359px]:sr-only">Next page</span>
            <span aria-hidden="true" className="text-lg leading-none">
              ›
            </span>
            <StringGlyph letter="D" />
          </button>
        </nav>
        <button
          type="button"
          onClick={() => onCloseRef.current()}
          className="absolute -top-2 -right-1 z-30 flex min-h-11 items-center gap-1 rounded-full border border-[#2e1d10] bg-[linear-gradient(180deg,#7a5232,#563820)] py-1 pr-3 pl-1 font-display text-[15px] font-semibold text-[#fbf0dc] shadow-[0_2px_8px_rgb(2_4_10/0.7)] hover:brightness-110 sm:-top-3 sm:-right-3"
          data-sign="B"
          title="Close the songbook (Escape, or pluck the B string twice)"
        >
          <StringGlyph letter="B" />
          Close the book
        </button>
        <p role="status" aria-live="polite" className="sr-only" data-testid="songbook-status">
          {status}
        </p>
        <span hidden id={titleId} />
      </div>
    </div>
  );
}

const TURN =
  'inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[#2e1d10] bg-[linear-gradient(180deg,#7a5232,#563820)] px-1.5 font-display text-[15px] font-semibold text-[#fbf0dc] ' +
  'shadow-[0_2px_6px_rgb(2_4_10/0.6),inset_0_1px_0_rgb(255_255_255/0.15)] hover:brightness-110 aria-disabled:opacity-45 aria-disabled:hover:brightness-100';
