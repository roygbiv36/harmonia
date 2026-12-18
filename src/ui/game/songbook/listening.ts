/**
 * The songbook's ears (ADR 0016, GAME-DESIGN §9). While the book is open it owns the one app listener: it sets the
 * listen focus (so heard chords and notes are not routed to the world and Lumen stays put), follows a play-along at
 * the learner's pace, records chords by playing, and turns double-plucks into book gestures:
 *   A twice → previous page, D twice → next page, G twice → start / stop playing along, B twice → close the book,
 *   low E twice → hear this song, high E twice → help.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UNCERTAIN_TEXT, verdictText, useApp } from '../../../app';
import type { ListenFocus } from '../../../app';
import { getVoicing } from '../../../catalog';
import { createGestureDetector } from '../../../game/gestures';
import type { Gesture } from '../../../game/gestures';
import { useListenEvents, useListenFocus } from '../../world/listen/hooks';
import { changeSummary, playAlongCandidates, playAlongHeard, recordCandidates, startPlayAlong, type PlayAlongState } from './playAlong';

export type BookListenMode = 'none' | 'play-along' | 'record';

export interface BookListening {
  live: boolean;
  mode: BookListenMode;
  /** Which song is being played along ('draft' for the page being written). */
  songKey: string | null;
  /** Voicing ids of the song being played along. */
  ids: string[];
  playAlong: PlayAlongState | null;
  /** Latest words about a heard strum or a gesture (polite status). */
  feedback: string;
  /** "Heard G — added" lines, newest last (record mode). */
  added: string[];
  /** Lumen tilts its head ("strum again") while > 0: uncertain strums in a row (a heard verdict resets it). */
  tilt: number;
  startPlayAlong(songKey: string, ids: string[]): void;
  /** Touch / keyboard: the manual path moves the pointer on as if the chord was heard. */
  advance(): void;
  startRecord(anchor: string): void;
  stop(): void;
  say(text: string): void;
}

export interface BookListeningOptions {
  open: boolean;
  /** Chords of the page the guitar acts on (the default listen focus), at most 8 used. */
  pageChords: string[];
  onGesture(g: Gesture): void;
  /** Record mode: a chord was identified (append it to the song being written). */
  onRecord(id: string): void;
}

export function summaryWords(ids: readonly string[], pa: PlayAlongState): string {
  const voicings = ids.map((id) => getVoicing(id)).filter((v): v is NonNullable<typeof v> => v !== undefined);
  const lines = changeSummary(voicings, pa).map((c) => `${c.fromName} to ${c.toName}: ${c.clean ? 'clean' : 'took a few tries'}`);
  return lines.length ? `That’s the whole song. ${lines.join('. ')}.` : 'That’s the whole song.';
}

export function useBookListening({ open, pageChords, onGesture, onRecord }: BookListeningOptions): BookListening {
  const { state, actions } = useApp();
  const live = state.listening.status === 'live';
  const [mode, setMode] = useState<BookListenMode>('none');
  const [songKey, setSongKey] = useState<string | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [pa, setPaState] = useState<PlayAlongState | null>(null);
  const paRef = useRef<PlayAlongState | null>(null);
  const idsRef = useRef<string[]>([]);
  const modeRef = useRef<BookListenMode>('none');
  const setPa = useCallback((next: PlayAlongState | null) => {
    paRef.current = next;
    setPaState(next);
  }, []);
  const [feedback, setFeedback] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  const [tilt, setTilt] = useState(0);
  const [anchor, setAnchor] = useState<string | null>(null);
  const lastAdded = useRef<string | null>(null);
  const detector = useMemo(() => createGestureDetector(), []);
  const gestureRef = useRef(onGesture);
  gestureRef.current = onGesture;
  const recordRef = useRef(onRecord);
  recordRef.current = onRecord;

  const stop = useCallback(() => {
    modeRef.current = 'none';
    setMode('none');
    setPa(null);
    setSongKey(null);
  }, [setPa]);

  // Listening stopped, or the book closed: end the mode (touch stays as it was).
  useEffect(() => {
    if ((!live || !open) && modeRef.current !== 'none') stop();
  }, [live, open, stop]);

  const focusKey = pageChords.slice(0, 8).join('|');
  let focus: ListenFocus | null = null;
  if (open && live) {
    if (mode === 'play-along' && pa && !pa.done) focus = { expectation: ids[pa.index] ?? null, candidates: playAlongCandidates(ids, pa.index) };
    else if (mode === 'record' && anchor) focus = { expectation: anchor, candidates: recordCandidates(anchor) };
    else {
      const chords = focusKey ? focusKey.split('|') : [];
      // Never null while open: a set focus is what keeps the world from hearing (and moving Lumen) under the book.
      focus = { expectation: chords[0] ?? state.currentId, candidates: chords.length ? [...new Set(chords)] : [state.currentId] };
    }
  }
  useListenFocus(focus);

  const advanceWith = useCallback(
    (verdict: 'match' | 'close' | 'not-yet' | 'uncertain', e?: { perString: Parameters<typeof verdictText>[1] }) => {
      const cur = paRef.current;
      if (!cur || cur.done) return;
      const list = idsRef.current;
      const want = list[cur.index];
      if (!want) return;
      const next = playAlongHeard(cur, verdict);
      setPa(next);
      const name = getVoicing(want)?.displayName ?? '';
      if (verdict !== 'uncertain') setTilt(0);
      if (verdict === 'match') {
        setFeedback(next.done ? summaryWords(list, next) : `Sounds like ${name}. Lumen hops on. Next: ${getVoicing(list[next.index]!)?.displayName ?? ''}.`);
      } else if (verdict === 'close' || verdict === 'not-yet') {
        const from = cur.index > 0 ? (getVoicing(list[cur.index - 1]!) ?? null) : null;
        setFeedback(verdictText(verdict, e?.perString ?? [], want, from));
      } else {
        setTilt((t) => t + 1);
        setFeedback(`Lumen tilts its head. ${UNCERTAIN_TEXT}`);
      }
    },
    [setPa],
  );

  useListenEvents((e) => {
    if (!open) return;
    if (e.type === 'onset') {
      if (e.kind === 'strum') detector.strum(e.time);
      return;
    }
    if (e.type === 'note') {
      const g = detector.note(e.midi, e.time);
      if (g) gestureRef.current(g);
      return;
    }
    if (e.type !== 'chord' || e.kind !== 'strum') return;
    detector.strum(e.time);
    if (modeRef.current === 'play-along') {
      const cur = paRef.current;
      if (!cur || cur.done) return;
      const want = idsRef.current[cur.index];
      if (!want || e.expectedId !== want) return;
      if (e.verdict === 'match' || e.verdict === 'close' || e.verdict === 'not-yet' || e.verdict === 'uncertain') advanceWith(e.verdict, e);
      return;
    }
    if (modeRef.current === 'record') {
      const id = e.identified && e.identified.best !== 'unknown' ? e.identified.best : null;
      if (!id) {
        setTilt((t) => t + 1);
        setFeedback(`Lumen tilts its head. ${UNCERTAIN_TEXT}`);
        return;
      }
      const name = getVoicing(id)?.displayName ?? id;
      if (id === lastAdded.current) {
        setFeedback(`Heard ${name} again — already the last chord.`);
        return;
      }
      setTilt(0);
      lastAdded.current = id;
      setAnchor(id);
      recordRef.current(id);
      const line = `Heard ${name} — added`;
      setFeedback(`${line}.`);
      setAdded((a) => [...a, line].slice(-3));
      return;
    }
    if (e.verdict === 'uncertain') setTilt((t) => t + 1);
  });

  return {
    live,
    mode,
    songKey,
    ids,
    playAlong: pa,
    feedback,
    added,
    tilt,
    startPlayAlong(key, list) {
      if (list.length < 2) return;
      if (state.playing.kind !== 'none' || state.audio.playing) actions.stop(); // one at a time: the guitar or the app
      idsRef.current = list;
      setIds(list);
      setSongKey(key);
      setPa(startPlayAlong(list.length));
      setTilt(0);
      modeRef.current = 'play-along';
      setMode('play-along');
      setFeedback(`Strum ${getVoicing(list[0]!)?.displayName ?? ''} to begin. Lumen waits on the first stone.`);
    },
    advance() {
      advanceWith('match');
    },
    startRecord(first) {
      if (state.playing.kind !== 'none' || state.audio.playing) actions.stop();
      lastAdded.current = first;
      setAnchor(first);
      setAdded([]);
      setPa(null);
      setSongKey('draft');
      modeRef.current = 'record';
      setMode('record');
      setFeedback(`Play a chord to add it. Listening near ${getVoicing(first)?.displayName ?? 'your chord'}.`);
    },
    stop,
    say: setFeedback,
  };
}
