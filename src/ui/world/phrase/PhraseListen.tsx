/**
 * Playing the phrase on the real guitar (ADR 0016): "Play along" follows the orbit at the learner's pace (each heard
 * match moves the pointer on, then a summary says which changes were clean), and "Record by playing" adds each chord
 * the listener identifies to the phrase. Touch editing is unchanged; without listening the panel offers
 * "Listen to my guitar" instead. The beta label is on the panel.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { LISTENING_LABEL, UNCERTAIN_TEXT, useApp, verdictText } from '../../../app';
import type { DraftEntryView } from '../../../app';
import { getVoicing } from '../../../catalog';
import { cx } from '../../components';
import { BRASS_BUTTON, GLASS_PANEL, QUIET_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import { useListenEvents, useListenFocus } from '../listen/hooks';
import { ListeningBeta } from '../listen/ListenControls';
import {
  changeSummary,
  playAlongCandidates,
  playAlongHeard,
  recordCandidates,
  startPlayAlong,
  type PlayAlongState,
} from './playAlong';

const RIM = cx(QUIET_BUTTON, 'border border-brass/45');

export type PhraseListenMode = 'none' | 'play-along' | 'record';

export interface PhraseListening {
  mode: PhraseListenMode;
  live: boolean;
  playAlong: PlayAlongState | null;
  /** Latest words about a heard strum (polite status). */
  feedback: string;
  /** "Heard G — added" lines, newest last (record mode). */
  added: string[];
  startPlayAlong(): void;
  startRecord(): void;
  stop(): void;
}

/** Mode, focus and event handling for the phrase scene's listening (one listener focus for the scene). */
export function usePhraseListening(entries: DraftEntryView[]): PhraseListening {
  const { state, actions } = useApp();
  const live = state.listening.status === 'live';
  const [mode, setMode] = useState<PhraseListenMode>('none');
  const [pa, setPaState] = useState<PlayAlongState | null>(null);
  // Mirror for events that arrive before the next render (two strums in one task).
  const paRef = useRef<PlayAlongState | null>(null);
  const setPa = useCallback((next: PlayAlongState | null) => {
    paRef.current = next;
    setPaState(next);
  }, []);
  const [feedback, setFeedback] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  const lastAdded = useRef<string | null>(null);
  const ids = useMemo(() => entries.map((e) => e.voicing.id), [entries]);
  const keys = entries.map((e) => e.key).join('|');
  const startKeys = useRef('');

  const stop = useCallback(() => {
    setMode('none');
    setPa(null);
    setFeedback('');
  }, [setPa]);

  // Listening stopped, or the phrase changed under a play-along: end the mode (touch editing stays as it was).
  useEffect(() => {
    if (!live && mode !== 'none') stop();
  }, [live, mode, stop]);
  useEffect(() => {
    if (mode === 'play-along' && keys !== startKeys.current) stop();
  }, [keys, mode, stop]);

  const anchor = ids[ids.length - 1] ?? state.currentId;
  const focus =
    !live || mode === 'none'
      ? null
      : mode === 'play-along'
        ? pa && !pa.done
          ? { expectation: ids[pa.index]!, candidates: playAlongCandidates(ids, pa.index) }
          : null
        : { expectation: anchor, candidates: recordCandidates(anchor) };
  useListenFocus(focus);

  useListenEvents((e) => {
    if (e.type !== 'chord' || e.kind !== 'strum' || mode === 'none') return;
    if (mode === 'play-along') {
      const pa = paRef.current;
      if (!pa || pa.done) return;
      const want = ids[pa.index];
      if (!want || e.expectedId !== want) return;
      const next = playAlongHeard(pa, e.verdict);
      setPa(next);
      const name = getVoicing(want)?.displayName ?? '';
      if (e.verdict === 'match') {
        setFeedback(
          next.done
            ? `Sounds like ${name}. That’s the whole phrase.`
            : `Sounds like ${name}. Next: ${getVoicing(ids[next.index]!)?.displayName ?? ''}.`,
        );
      } else if (e.verdict === 'close' || e.verdict === 'not-yet') {
        const from = pa.index > 0 ? (getVoicing(ids[pa.index - 1]!) ?? null) : null;
        setFeedback(verdictText(e.verdict, e.perString, want, from));
      } else {
        setFeedback(UNCERTAIN_TEXT);
      }
      return;
    }
    // record
    const id = e.identified && e.identified.best !== 'unknown' ? e.identified.best : null;
    if (!id) {
      setFeedback(UNCERTAIN_TEXT);
      return;
    }
    const name = getVoicing(id)?.displayName ?? id;
    if (id === lastAdded.current) {
      setFeedback(`Heard ${name} again — already the last chord.`);
      return;
    }
    lastAdded.current = id;
    actions.addToDraft(id);
    const line = `Heard ${name} — added`;
    setFeedback(`${line}.`);
    setAdded((a) => [...a, line].slice(-3));
  });

  return {
    mode,
    live,
    playAlong: pa,
    feedback,
    added,
    startPlayAlong() {
      if (ids.length < 2) return;
      if (state.playing.kind !== 'none' || state.audio.playing) actions.stop(); // one at a time: the guitar or the app
      startKeys.current = keys;
      setPa(startPlayAlong(ids.length));
      setMode('play-along');
      setFeedback(`Strum ${getVoicing(ids[0]!)?.displayName ?? ''} to begin.`);
    },
    startRecord() {
      if (state.playing.kind !== 'none' || state.audio.playing) actions.stop();
      lastAdded.current = ids[ids.length - 1] ?? null;
      setAdded([]);
      setPa(null);
      setMode('record');
      setFeedback(`Play a chord to add it. Listening near ${getVoicing(anchor)?.displayName ?? 'your chord'}.`);
    },
    stop,
  };
}

/** The controls column panel: start a mode, follow it, read the summary. */
export function PhraseListenPanel({ entries, listen }: { entries: DraftEntryView[]; listen: PhraseListening }): ReactElement {
  const { state, actions } = useApp();
  const status = state.listening.status;
  const { mode, playAlong: pa } = listen;
  const voicings = entries.map((e) => e.voicing);
  const summary = pa?.done ? changeSummary(voicings, pa) : null;
  const header = (
    <div className="flex items-center gap-1">
      <Glyph name="listen" className="size-5 shrink-0 text-amber" />
      <p className="min-w-0 flex-1 font-display text-lg leading-tight text-ivory">Play with your guitar</p>
      <ListeningBeta />
    </div>
  );

  if (!listen.live) {
    return (
      <div className={cx(GLASS_PANEL, 'flex flex-col gap-1.5 p-2.5 short:gap-1 short:p-2')} data-testid="phrase-listen">
        {header}
        <p className="text-sm text-ivory-dim">Strum along with the orbit, or play chords to add them to the phrase.</p>
        <div>
          <button type="button" className={cx(RIM, 'pl-2.5 text-sm')} disabled={status === 'starting'} onClick={() => void actions.startListening()}>
            <Glyph name="listen" className="size-5 text-amber" />
            {status === 'paused' ? 'Resume listening' : 'Listen to my guitar'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={cx(GLASS_PANEL, 'flex flex-col gap-1.5 p-2.5 short:gap-1 short:p-2')} data-testid="phrase-listen" data-mode={mode}>
      {header}
      {mode === 'none' ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={cx(BRASS_BUTTON, 'text-sm')} disabled={entries.length < 2} onClick={listen.startPlayAlong}>
            <Glyph name="play" className="size-5" />
            Play along
          </button>
          <button type="button" aria-pressed={false} className={cx(RIM, 'text-sm')} onClick={listen.startRecord}>
            <Glyph name="add" className="size-5 text-amber" />
            Record by playing
          </button>
          {entries.length < 2 ? <p className="w-full text-xs text-ivory-dim">Play along needs two or more chords.</p> : null}
        </div>
      ) : null}

      {mode === 'play-along' && pa && !pa.done ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-sm text-ivory" data-testid="play-along-target">
            Strum <span className="font-semibold text-amber-bright">{voicings[pa.index]?.displayName}</span> · chord {pa.index + 1} of {pa.count}
          </p>
          <div>
            <button type="button" className={cx(RIM, 'text-sm')} onClick={listen.stop}>
              <Glyph name="stop" className="size-5 text-amber" />
              Stop playing along
            </button>
          </div>
        </div>
      ) : null}

      {summary ? (
        <div className="flex flex-col gap-1.5" data-testid="play-along-summary">
          <p className="text-sm font-semibold text-ivory">Your changes</p>
          <ul className="flex flex-col gap-0.5">
            {summary.map((c, i) => (
              <li key={i} className="flex items-center gap-2 text-sm text-ivory" data-clean={c.clean ? 'true' : 'false'}>
                {/* shape cue, not color alone: a filled check for clean, an open dashed ring for "took a few tries" */}
                <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0">
                  {c.clean ? (
                    <>
                      <circle cx={8} cy={8} r={7} className="fill-amber" />
                      <path d="M4.5 8.2l2.3 2.3 4.7-4.8" fill="none" className="stroke-night" strokeWidth={1.8} strokeLinecap="round" />
                    </>
                  ) : (
                    <circle cx={8} cy={8} r={6} fill="none" className="stroke-ivory-dim" strokeWidth={1.5} strokeDasharray="2.5 2" />
                  )}
                </svg>
                <span>
                  {c.fromName} → {c.toName}: {c.clean ? 'clean' : 'took a few tries'}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={cx(BRASS_BUTTON, 'text-sm')} onClick={listen.startPlayAlong}>
              Play along again
            </button>
            <button type="button" className={cx(RIM, 'text-sm')} onClick={listen.stop}>
              Done
            </button>
          </div>
        </div>
      ) : null}

      {mode === 'record' ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed className={cx(RIM, 'border-amber text-sm aria-pressed:bg-amber/15')} onClick={listen.stop}>
              <Glyph name="add" className="size-5 text-amber" />
              Record by playing
            </button>
          </div>
          <p className="text-xs text-ivory-dim">Recording: each chord you play joins the phrase. Press again to stop.</p>
          {listen.added.length > 0 ? (
            <ul className="flex flex-col text-sm text-ivory" data-testid="record-log">
              {listen.added.map((line, i) => (
                <li key={`${i}-${line}`}>{line}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {mode !== 'none' ? (
        <>
          <p aria-live="polite" className="min-h-5 text-sm text-ivory" data-testid="phrase-listen-feedback">
            {listen.feedback}
          </p>
          <p className="text-xs leading-snug text-ivory-dim">{LISTENING_LABEL}</p>
        </>
      ) : null}
    </div>
  );
}
