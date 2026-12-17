import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../../app';
import type { ListenEvent } from '../../../audio/listen';
import type { Exercise } from '../../../catalog';
import { useListenEvents, useListenFocus, useListeningLive } from '../listen/hooks';
import { phraseStepRole } from './journeyModel';
import {
  allHeard,
  bassId,
  discoveryFocus,
  heardAliases,
  heardLine,
  heardOpenString,
  heardShape,
  missLine,
  openId,
  stepTargets,
  stonesForBass,
} from './listenModel';
import { bassName, bassStones } from './locations';
import type { DiscoverySound } from './stage';
import { voicing } from './stage';

/** How long "Heard …" stays on screen before a step heard in full moves on by itself. */
export const HEARD_ADVANCE_MS = 1200;

/** What the place last said about what it heard: a heard shape (ivory) or a calm "strum again" (never an error). */
export interface HeardLine {
  seq: number;
  text: string;
  tone: 'heard' | 'miss';
}

export interface DiscoveryListeningOptions {
  exercise: Exercise;
  stepIndex: number;
  easierBass: boolean;
  sound: DiscoverySound;
  isLast: boolean;
  /** The learner chose an option by playing it. */
  onChoose: (id: string) => void;
  /** Every target of the step was heard (the step counts as played, detected). */
  onStepHeard: () => void;
  /** Move to another step. */
  goTo: (i: number) => void;
  /** The last step was heard in full: complete the discovery with detected evidence. */
  onFinishByEar: () => void;
}

/**
 * Listening for a discovery (ADR 0016): tells the app listener what this step expects (one shape, or identify among
 * the step's few shapes), lights each object the learner's guitar is heard playing, advances a step once every target
 * is heard (after a short pause, cancelled when the learner navigates), chooses by playing on choose steps, hangs heard
 * shapes on the phrase loom, and says "Didn't quite catch that — strum again" for uncertain evidence. Only verified
 * matches or clear identifications count; touch and "I played it" stay available throughout.
 */
export function useDiscoveryListening(o: DiscoveryListeningOptions): { live: boolean; line: HeardLine | null } {
  const { state, actions } = useApp();
  const live = useListeningLive();
  const { exercise, stepIndex, easierBass, sound, isLast } = o;
  const focus = useMemo(() => discoveryFocus(exercise, stepIndex, easierBass), [exercise, stepIndex, easierBass]);
  useListenFocus(focus);
  const [line, setLine] = useState<HeardLine | null>(null);
  const seq = useRef(0);
  const heard = useRef<Set<string>>(new Set());
  const done = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = (): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  // A new step listens afresh (and a pending advance is dropped when the learner moves on their own).
  useEffect(() => {
    clearTimer();
    heard.current = new Set();
    done.current = false;
    sound.clearHeard();
    setLine(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepIndex, exercise.id]);
  useEffect(() => clearTimer, []);
  // Stopping listening drops what was said (the scene goes back to touch).
  useEffect(() => {
    if (!live) setLine(null);
  }, [live]);

  const say = (text: string, tone: HeardLine['tone']): void => setLine({ seq: ++seq.current, text, tone });
  const step = exercise.steps[stepIndex];
  const lyre = exercise.id === 'd1-first-sound' && step !== undefined && (step.voicingIds.length === 0 || stepIndex === 3);
  const openStep = exercise.id === 'd1-first-sound' && step?.voicingIds.length === 0;

  const hit = (ids: readonly string[]): void => {
    for (const id of ids) {
      heard.current.add(id);
      sound.markHeard(id);
    }
  };

  /** After a hit: progress toward the step's targets, advancing or finishing once all are heard. */
  const progress = (said: string): void => {
    const targets = stepTargets(exercise, stepIndex, easierBass);
    if (targets.length === 0 || done.current) {
      say(said, 'heard');
      return;
    }
    if (!allHeard(targets, heard.current)) {
      const left = targets.filter((t) => !heard.current.has(t) && t !== 'dfs-partial');
      const names = left.filter((t) => !t.startsWith('open-')).map((t) => voicing(t).displayName);
      say(names.length > 0 ? `${said} Now play ${names.join(', then ')}.` : said, 'heard');
      return;
    }
    done.current = true;
    o.onStepHeard();
    if (isLast) {
      say(said, 'heard');
      o.onFinishByEar();
      return;
    }
    say(`${said} On to the next step…`, 'heard');
    clearTimer();
    const next = stepIndex + 1;
    timer.current = setTimeout(() => {
      timer.current = null;
      o.goTo(next);
    }, HEARD_ADVANCE_MS);
  };

  const onNote = (e: Extract<ListenEvent, { type: 'note' }>): void => {
    if (e.tuner) return;
    if (lyre) {
      const s = heardOpenString(e);
      if (s === null) return;
      hit([openId(s)]);
      if (openStep) progress(heardLine(openId(s)));
      else say(heardLine(openId(s)), 'heard');
      return;
    }
    if (exercise.id === 'd6-bass-motion') {
      const stones = stonesForBass(
        e.midi,
        bassStones(easierBass ? 'dfs-partial' : 'dfs-full').map((s) => s.id),
      );
      if (stones.length === 0) return;
      hit(stones.map(bassId));
      say(`Heard ${bassName(stones[0]!)}, the lowest note of ${stones.map((id) => voicing(id).displayName).join(' and ')}.`, 'heard');
    }
  };

  const onChord = (e: Extract<ListenEvent, { type: 'chord' }>): void => {
    // Plucks are judged by their notes (above); a chord verdict only comes from a strum.
    if (e.kind !== 'strum') return;
    if (openStep) {
      // Six open strings ringing together: a strum is all this step asks for (no shape to verify).
      hit([0, 1, 2, 3, 4, 5].map(openId));
      progress('Heard your strings ring.');
      return;
    }
    const id = heardShape(e, focus.candidates);
    if (!id) {
      say(missLine(e, focus.candidates), 'miss');
      return;
    }
    const name = voicing(id).displayName;
    hit(heardAliases(id));
    const role = phraseStepRole(exercise, stepIndex);
    if (role === 'pick' || role === 'vary') {
      const entries = state.draft.entries;
      const last = entries[entries.length - 1];
      if (role === 'pick') {
        if (last?.voicingId === id) say(`Heard ${name} again.`, 'heard');
        else {
          actions.addToDraft(id);
          say(`Heard ${name} — hung on the loom.`, 'heard');
        }
      } else if (last && last.voicingId !== id) {
        actions.removeFromDraft(last.key);
        actions.addToDraft(id);
        say(`Heard ${name} — your phrase now ends on ${name}.`, 'heard');
      } else say(`Heard ${name}.`, 'heard');
      return;
    }
    if (step?.kind === 'choose') {
      const option = id === 'dfs-partial' ? 'dfs-full' : id;
      if (!step.voicingIds.includes(option)) {
        say(`Heard ${name}.`, 'heard');
        return;
      }
      o.onChoose(option);
      say(`Heard ${name} — chosen. You can change your mind.`, 'heard');
      if (isLast && exercise.successMode === 'self-report' && !done.current) {
        done.current = true;
        o.onStepHeard();
        o.onFinishByEar();
      }
      return;
    }
    progress(heardLine(id));
  };

  // Events only arrive while the listener is live (the app layer drops input while muted or stopped).
  useListenEvents((e) => {
    if (e.type === 'note') onNote(e);
    else if (e.type === 'chord') onChord(e);
  });

  return { live, line: live ? line : null };
}
