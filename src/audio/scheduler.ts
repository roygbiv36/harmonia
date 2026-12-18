/**
 * Progression planning and clock-driven lookahead scheduling (docs/AUDIO.md "Rhythm").
 *
 * - planProgression is pure: voicings + tempo → notes and beats in audio seconds.
 * - LookaheadScheduler never takes timing from UI timers. The interval timer only *wakes* it;
 *   every note time is computed from the audio clock, and only notes starting within
 *   now + lookahead are handed to the output. Beat callbacks fire once their audio time has
 *   been reached (checked on each tick), never ahead of the sound.
 *
 * Strum pattern (docs/adr/0005-audio-synthesis-and-scheduling.md): a full down-strum on beat 1
 * of every entry, plus a lighter down-strum on every second beat after that while at least two
 * beats remain (4 beats → strums on beats 1 and 3).
 */
import type { Voicing } from '../domain/types';
import { STAGGER_MAX, STRING_COUNT, clampStagger, planStrum } from './strum';
import type { AudioClock, BeatEvent, NoteOutput, ProgressionPlaybackOptions, ScheduledNote } from './types';

export const TEMPO_MIN = 40;
export const TEMPO_MAX = 160;
export const DEFAULT_TEMPO = 80;
export const DEFAULT_BEATS_PER_ENTRY = 4;
export const MAX_BEATS_PER_ENTRY = 32;
/** Relative level of the light re-strums. */
export const RESTRUM_LEVEL = 0.6;
/** Default lookahead window, seconds. */
export const DEFAULT_LOOKAHEAD = 0.12;
/** Default wake-up interval, milliseconds. */
export const DEFAULT_TICK_MS = 25;
/** Pre-roll between a play/resume call and the first sound, seconds (keeps notes out of the past). */
export const DEFAULT_START_DELAY = 0.05;
/**
 * Handles are kept this long past a note's nominal end so stop() still reaches notes in their
 * release tail, seconds.
 */
export const HANDLE_GRACE_SEC = 0.25;
/** On resume, ringing notes with less than this remaining are not re-sounded, seconds. */
export const MIN_RESOUND_SEC = 0.15;
/**
 * Longest possible strum spread (six strings at the maximum stagger), seconds. Notes starting
 * within this window of each other belong to the same strum (strums are ≥ 1 beat = 0.375 s apart).
 */
export const STRUM_WINDOW_SEC = STRING_COUNT * STAGGER_MAX;
/**
 * A due beat more than this late (timer starved, e.g. a blocked main thread) is dropped when a
 * later beat is also due, so the UI is not flooded with stale beat callbacks, seconds.
 */
export const STALE_BEAT_SEC = 0.25;

type PlayableVoicing = Pick<Voicing, 'frets' | 'tuningId'>;

/** Progression options plus planning knobs that are not part of the shared contract. */
export interface ProgressionPlanOptions extends ProgressionPlaybackOptions {
  /** Light re-strums within long entries. Default true. */
  restrum?: boolean;
  /** Strum stagger, seconds (clamped 20–35 ms). */
  stagger?: number;
}

export type ProgressionNote = ScheduledNote & { entryIndex: number };

export interface ProgressionPlan {
  notes: ProgressionNote[];
  beats: BeatEvent[];
  duration: number;
}

/** Clamp tempo to 40–160 BPM; non-finite → DEFAULT_TEMPO. */
export function clampTempo(tempo: number): number {
  if (!Number.isFinite(tempo)) return DEFAULT_TEMPO;
  return Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, tempo));
}

/** Beats for entry `index`: integer 1–32; missing/invalid → DEFAULT_BEATS_PER_ENTRY. */
export function beatsForEntry(beatsPerEntry: readonly number[] | undefined, index: number): number {
  const b = beatsPerEntry?.[index];
  if (b === undefined || !Number.isFinite(b) || b < 1) return DEFAULT_BEATS_PER_ENTRY;
  return Math.min(MAX_BEATS_PER_ENTRY, Math.round(b));
}

/** Beat indices (0-based) on which an entry of `beats` beats is strummed. */
export function strumBeats(beats: number, restrum = true): number[] {
  const out = [0];
  if (restrum) for (let b = 2; b <= beats - 2; b += 2) out.push(b);
  return out;
}

/**
 * Plan a progression starting at `startTime`. Each strum's notes ring until the next strum
 * (or the end of the entry). Beats are emitted for every beat of every entry.
 */
export function planProgression(
  voicings: readonly PlayableVoicing[],
  opts: ProgressionPlanOptions,
  startTime: number,
): ProgressionPlan {
  const beatSec = 60 / clampTempo(opts.tempo);
  const stagger = clampStagger(opts.stagger);
  const notes: ProgressionNote[] = [];
  const beats: BeatEvent[] = [];
  let t = startTime;
  voicings.forEach((voicing, entryIndex) => {
    const count = beatsForEntry(opts.beatsPerEntry, entryIndex);
    const entryEnd = t + count * beatSec;
    for (let beat = 0; beat < count; beat++) beats.push({ entryIndex, beat, time: t + beat * beatSec });
    const strums = strumBeats(count, opts.restrum ?? true);
    strums.forEach((beat, k) => {
      const start = t + beat * beatSec;
      const next = strums[k + 1];
      const end = next === undefined ? entryEnd : t + next * beatSec;
      for (const n of planStrum(voicing, start, {
        stagger,
        duration: end - start,
        direction: 'down',
        level: k === 0 ? 1 : RESTRUM_LEVEL,
      })) {
        notes.push({ ...n, entryIndex });
      }
    });
    t = entryEnd;
  });
  const duration = t - startTime;
  trimSameString(notes, opts.loop ? duration : null);
  return { notes, beats, duration };
}

/**
 * A guitar string sounds one pitch at a time: end every note no later than the next note on the
 * same string (including, when looping, the first note of the next iteration). Without this, a
 * chord change would briefly sound two pitches on one string (e.g. Em's E3 and D's D3 on string 2),
 * because strum offsets count sounding strings, not string indices. Mutates `notes` in place.
 */
function trimSameString(notes: ProgressionNote[], loopDuration: number | null): void {
  const byString = new Map<number, ProgressionNote[]>();
  for (const n of notes) {
    const list = byString.get(n.string);
    if (list) list.push(n);
    else byString.set(n.string, [n]);
  }
  for (const list of byString.values()) {
    list.sort((a, b) => a.startTime - b.startTime);
    list.forEach((n, i) => {
      const next = list[i + 1];
      const nextStart =
        next !== undefined ? next.startTime : loopDuration !== null ? list[0]!.startTime + loopDuration : Infinity;
      if (n.startTime + n.duration > nextStart) n.duration = nextStart - n.startTime;
    });
  }
}

export interface LookaheadSchedulerOptions {
  clock: AudioClock;
  output: NoteOutput;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
  /** Seconds of audio scheduled ahead of the clock. Default 0.12. */
  lookahead?: number;
  /** Timer wake-up period, ms. Default 25. */
  tickMs?: number;
  /** Pre-roll before the first note on play/resume, seconds. Default 0.05. */
  startDelay?: number;
}

export interface PlaybackHandlers {
  onBeat?: (beat: BeatEvent) => void;
  /** Called when playback finishes naturally (not on stop()). */
  onEnd?: () => void;
}

interface ActivePlan {
  notes: ProgressionNote[];
  beats: BeatEvent[];
  duration: number;
  loop: boolean;
}

interface ActiveHandle {
  handle: { cancel(): void };
  end: number;
}

type State = 'stopped' | 'playing' | 'paused';

function positiveOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;
}

function toScheduled(n: ScheduledNote, startTime: number, duration = n.duration): ScheduledNote {
  const out: ScheduledNote = { string: n.string, midi: n.midi, startTime, duration, gain: n.gain };
  if (n.velocity !== undefined) out.velocity = n.velocity;
  return out;
}

/**
 * Lookahead scheduler. Plan positions are relative (0 = start of the plan); audio time of an
 * event = origin + iteration × duration + position.
 */
export class LookaheadScheduler {
  private readonly clock: AudioClock;
  private readonly output: NoteOutput;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private readonly lookahead: number;
  private readonly tickMs: number;
  private readonly startDelay: number;

  private state: State = 'stopped';
  private plan: ActivePlan | null = null;
  private handlers: PlaybackHandlers = {};
  private timer: unknown = null;
  private origin = 0;
  private noteIdx = 0;
  private noteIter = 0;
  private beatIdx = 0;
  private beatIter = 0;
  private pausedPos = 0;
  private active: ActiveHandle[] = [];

  constructor(opts: LookaheadSchedulerOptions) {
    this.clock = opts.clock;
    this.output = opts.output;
    this.setTimer = opts.setInterval;
    this.clearTimer = opts.clearInterval;
    // Sanitise: a NaN horizon would never terminate a looping tick, and a lookahead shorter than
    // the wake-up period would make most notes "late" (skipped). Keep it ≥ two tick periods.
    this.tickMs = positiveOr(opts.tickMs, DEFAULT_TICK_MS);
    this.lookahead = Math.max(positiveOr(opts.lookahead, DEFAULT_LOOKAHEAD), (2 * this.tickMs) / 1000);
    const delay = opts.startDelay;
    this.startDelay = delay !== undefined && Number.isFinite(delay) && delay >= 0 ? delay : DEFAULT_START_DELAY;
  }

  /** True while actively playing (false when paused or stopped). */
  get isPlaying(): boolean {
    return this.state === 'playing';
  }

  get isPaused(): boolean {
    return this.state === 'paused';
  }

  /** Number of scheduled notes whose handles are still held (not yet known finished). */
  get pendingCount(): number {
    return this.active.length;
  }

  /** Play a progression (stops anything already playing). */
  playProgression(
    voicings: readonly PlayableVoicing[],
    opts: ProgressionPlanOptions,
    handlers: PlaybackHandlers = {},
  ): void {
    const p = planProgression(voicings, opts, 0);
    this.start({ notes: p.notes, beats: p.beats, duration: p.duration, loop: !!opts.loop }, handlers);
  }

  /**
   * Play one-shot notes whose startTime is relative to "now + pre-roll" (0 = first sound).
   * Used for chord/string/note audition and A/B comparison.
   */
  playNotes(notes: readonly ScheduledNote[], handlers: PlaybackHandlers = {}): void {
    const sorted = notes.map((n) => ({ ...n, entryIndex: 0 })).sort((a, b) => a.startTime - b.startTime);
    const duration = sorted.reduce((m, n) => Math.max(m, n.startTime + n.duration), 0);
    this.start({ notes: sorted, beats: [], duration, loop: false }, handlers);
  }

  private start(plan: ActivePlan, handlers: PlaybackHandlers): void {
    this.stop();
    if (plan.duration <= 0) {
      handlers.onEnd?.();
      return;
    }
    this.plan = plan;
    this.handlers = handlers;
    this.origin = this.clock.now() + this.startDelay;
    this.noteIdx = this.noteIter = this.beatIdx = this.beatIter = 0;
    this.state = 'playing';
    this.startTimer();
    this.tick();
  }

  /** Audio-clock time at which the current plan's time 0 sounds (before output latency), or null when stopped. */
  get originTime(): number | null {
    return this.state === 'stopped' || !this.plan ? null : this.origin;
  }

  /** Pause: records the audio-time position and silences scheduled notes. */
  pause(): void {
    if (this.state !== 'playing' || !this.plan) return;
    this.pausedPos = Math.max(0, this.clock.now() - this.origin);
    this.state = 'paused';
    this.stopTimer();
    this.cancelPending();
  }

  /**
   * Resume from the paused position. If a strum was ringing (or only partly sounded) at the pause
   * point, that strum is struck again at the resume point with its original stagger, and each of
   * its notes ends where it would have ended without the pause, so the chord is heard again rather
   * than silence and string order is preserved.
   */
  resume(): void {
    if (this.state !== 'paused' || !this.plan) return;
    const plan = this.plan;
    const pos = this.pausedPos;
    const resumeAt = this.clock.now() + this.startDelay;
    this.origin = resumeAt - pos;

    const iter = plan.loop ? Math.floor(pos / plan.duration) : 0;
    const within = pos - iter * plan.duration;
    this.noteIter = iter;

    let nextPos = within;
    const ringing = plan.notes.filter(
      (n) => n.startTime < within && n.startTime + n.duration - within >= MIN_RESOUND_SEC,
    );
    if (ringing.length > 0) {
      const latest = Math.max(...ringing.map((n) => n.startTime));
      const anchor = Math.min(
        ...ringing.filter((n) => n.startTime > latest - STRUM_WINDOW_SEC).map((n) => n.startTime),
      );
      const strumEnd = anchor + STRUM_WINDOW_SEC;
      for (const n of plan.notes) {
        if (n.startTime < anchor || n.startTime >= strumEnd) continue;
        const t = resumeAt + (n.startTime - anchor);
        const end = this.origin + iter * plan.duration + n.startTime + n.duration;
        if (end - t < MIN_RESOUND_SEC) continue;
        this.active.push({ handle: this.output.scheduleNote(toScheduled(n, t, end - t)), end });
      }
      nextPos = Math.max(within, strumEnd);
    }
    const idx = plan.notes.findIndex((n) => n.startTime >= nextPos);
    this.noteIdx = idx === -1 ? plan.notes.length : idx;

    this.state = 'playing';
    this.startTimer();
    this.tick();
  }

  /** Stop: cancels every scheduled-but-unfinished note immediately and clears the timer. */
  stop(): void {
    this.stopTimer();
    this.cancelPending();
    this.state = 'stopped';
    this.plan = null;
    this.handlers = {};
    this.pausedPos = 0;
  }

  /** Cancel every outstanding note handle without changing playback state (used by mute). */
  cancelPending(): void {
    const handles = this.active;
    this.active = [];
    for (const h of handles) h.handle.cancel();
  }

  /** The beat sounding at the current audio time (or at the paused position); null otherwise. */
  currentBeat(): BeatEvent | null {
    const plan = this.plan;
    if (!plan || this.state === 'stopped' || plan.beats.length === 0) return null;
    const pos = this.state === 'paused' ? this.pausedPos : this.clock.now() - this.origin;
    if (pos < 0) return null;
    if (!plan.loop && pos >= plan.duration) return null;
    const iter = plan.loop ? Math.floor(pos / plan.duration) : 0;
    const within = pos - iter * plan.duration;
    let found: BeatEvent | null = null;
    for (const b of plan.beats) {
      if (b.time <= within) found = b;
      else break;
    }
    if (!found) return null;
    return { entryIndex: found.entryIndex, beat: found.beat, time: this.origin + iter * plan.duration + found.time };
  }

  /** One scheduling pass. Public for tests; normally driven by the interval timer. */
  tick(): void {
    const plan = this.plan;
    if (this.state !== 'playing' || !plan) return;
    const now = this.clock.now();
    const horizon = now + this.lookahead;
    const { notes, beats, duration, loop } = plan;

    // Drop handles of notes that have finished (including their release tail).
    this.active = this.active.filter((h) => h.end + HANDLE_GRACE_SEC > now);

    // Schedule notes that start within the lookahead window; never in the past.
    for (;;) {
      if (this.noteIdx >= notes.length) {
        if (!loop || notes.length === 0) break;
        this.noteIdx = 0;
        this.noteIter++;
      }
      const n = notes[this.noteIdx]!;
      const t = this.origin + this.noteIter * duration + n.startTime;
      if (t >= horizon) break;
      this.noteIdx++;
      if (t < now) continue; // late (timer starved): skip rather than sound out of time
      this.active.push({ handle: this.output.scheduleNote(toScheduled(n, t)), end: t + n.duration });
    }

    // Dispatch beats whose audio time has been reached (never before). A beat that is very late
    // and already superseded by a later due beat is dropped rather than replayed in a burst.
    for (;;) {
      if (this.beatIdx >= beats.length) {
        if (!loop || beats.length === 0) break;
        this.beatIdx = 0;
        this.beatIter++;
      }
      const b = beats[this.beatIdx]!;
      const t = this.origin + this.beatIter * duration + b.time;
      if (t > now) break;
      this.beatIdx++;
      if (now - t > STALE_BEAT_SEC && this.nextBeatDue(now)) continue;
      this.handlers.onBeat?.({ entryIndex: b.entryIndex, beat: b.beat, time: t });
      if (this.state !== 'playing' || this.plan !== plan) return; // handler stopped/paused us
    }

    if (!loop && now >= this.origin + duration) {
      const onEnd = this.handlers.onEnd;
      this.stopTimer();
      this.active = [];
      this.state = 'stopped';
      this.plan = null;
      this.handlers = {};
      onEnd?.();
    }
  }

  /** Whether the beat after the dispatch cursor is also due at `now`. */
  private nextBeatDue(now: number): boolean {
    const plan = this.plan;
    if (!plan || plan.beats.length === 0) return false;
    let idx = this.beatIdx;
    let iter = this.beatIter;
    if (idx >= plan.beats.length) {
      if (!plan.loop) return false;
      idx = 0;
      iter++;
    }
    return this.origin + iter * plan.duration + plan.beats[idx]!.time <= now;
  }

  private startTimer(): void {
    this.stopTimer();
    this.timer = this.setTimer(() => this.tick(), this.tickMs);
  }

  private stopTimer(): void {
    if (this.timer !== null) {
      this.clearTimer(this.timer);
      this.timer = null;
    }
  }
}
