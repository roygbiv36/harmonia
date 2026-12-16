import { beforeEach, describe, expect, it } from 'vitest';
import type { Fret, SixTuple } from '../domain/types';
import { FakeClock, FakeOutput, FakeTimers, advanceRig } from './fakes';
import {
  DEFAULT_LOOKAHEAD,
  DEFAULT_START_DELAY,
  DEFAULT_TICK_MS,
  LookaheadScheduler,
  RESTRUM_LEVEL,
  TEMPO_MAX,
  TEMPO_MIN,
  beatsForEntry,
  clampTempo,
  planProgression,
  strumBeats,
} from './scheduler';
import { STAGGER_MAX, STAGGER_MIN } from './strum';
import type { BeatEvent } from './types';

const v = (frets: SixTuple<Fret>) => ({ frets, tuningId: 'standard' });
const EM = v([0, 2, 2, 0, 0, 0]);
const C = v([null, 3, 2, 0, 1, 0]);
const D = v([null, null, 0, 2, 3, 2]);
const G = v([3, 2, 0, 0, 0, 3]);

describe('clampTempo / beatsForEntry / strumBeats', () => {
  it('clamps tempo to 40–160 BPM', () => {
    expect(clampTempo(10)).toBe(TEMPO_MIN);
    expect(clampTempo(400)).toBe(TEMPO_MAX);
    expect(clampTempo(80)).toBe(80);
    expect(clampTempo(Number.NaN)).toBe(80);
  });

  it('defaults to 4 beats and sanitises', () => {
    expect(beatsForEntry(undefined, 0)).toBe(4);
    expect(beatsForEntry([2, 0, 3.6, Number.NaN], 0)).toBe(2);
    expect(beatsForEntry([2, 0, 3.6, Number.NaN], 1)).toBe(4);
    expect(beatsForEntry([2, 0, 3.6, Number.NaN], 2)).toBe(4);
    expect(beatsForEntry([2, 0, 3.6, Number.NaN], 3)).toBe(4);
    expect(beatsForEntry([2], 5)).toBe(4);
  });

  it('strums on beat 1, plus light strums every 2 beats while ≥ 2 beats remain', () => {
    expect(strumBeats(1)).toEqual([0]);
    expect(strumBeats(2)).toEqual([0]);
    expect(strumBeats(3)).toEqual([0]);
    expect(strumBeats(4)).toEqual([0, 2]);
    expect(strumBeats(5)).toEqual([0, 2]);
    expect(strumBeats(8)).toEqual([0, 2, 4, 6]);
    expect(strumBeats(8, false)).toEqual([0]);
  });
});

describe('planProgression', () => {
  it('80 BPM, 4 beats → 3 s per chord', () => {
    const plan = planProgression([EM, C, D], { tempo: 80 }, 5);
    expect(plan.duration).toBeCloseTo(9, 12);
    expect(plan.beats).toHaveLength(12);
    const downbeats = plan.beats.filter((b) => b.beat === 0).map((b) => b.time);
    expect(downbeats[0]).toBeCloseTo(5, 12);
    expect(downbeats[1]).toBeCloseTo(8, 12);
    expect(downbeats[2]).toBeCloseTo(11, 12);
    expect(plan.beats[1]!.time - plan.beats[0]!.time).toBeCloseTo(0.75, 12);
  });

  it('strums each entry on beat 0 (full) and beat 2 (light); notes ring to next strum', () => {
    const plan = planProgression([EM, D], { tempo: 80 }, 0);
    const em = plan.notes.filter((n) => n.entryIndex === 0);
    expect(em).toHaveLength(12); // 6 strings × 2 strums
    const first = em.slice(0, 6);
    const second = em.slice(6);
    expect(first[0]!.startTime).toBe(0);
    expect(second[0]!.startTime).toBeCloseTo(1.5, 12);
    expect(first[0]!.duration).toBeCloseTo(1.5, 12);
    expect(second[0]!.duration).toBeCloseTo(1.5, 12);
    expect(second[0]!.gain).toBeCloseTo(first[0]!.gain * RESTRUM_LEVEL, 12);
    const d = plan.notes.filter((n) => n.entryIndex === 1);
    expect(d).toHaveLength(8); // muted strings never scheduled
    expect(d[0]!.startTime).toBeCloseTo(3, 12);
    expect(d.every((n) => n.string >= 2)).toBe(true);
  });

  it('restrum: false → one strum per chord ringing the whole entry', () => {
    const plan = planProgression([EM], { tempo: 80, restrum: false }, 0);
    expect(plan.notes).toHaveLength(6);
    expect(plan.notes[0]!.duration).toBeCloseTo(3, 12);
  });

  it('tempo clamps at 40 and 160 BPM', () => {
    expect(planProgression([EM], { tempo: 20 }, 0).duration).toBeCloseTo(4 * 1.5, 12);
    expect(planProgression([EM], { tempo: 40 }, 0).duration).toBeCloseTo(6, 12);
    expect(planProgression([EM], { tempo: 160 }, 0).duration).toBeCloseTo(1.5, 12);
    expect(planProgression([EM], { tempo: 999 }, 0).duration).toBeCloseTo(1.5, 12);
  });

  it('respects beatsPerEntry', () => {
    const plan = planProgression([EM, C], { tempo: 120, beatsPerEntry: [2, 6] }, 0);
    expect(plan.duration).toBeCloseTo(4, 12);
    expect(plan.beats.filter((b) => b.entryIndex === 1)).toHaveLength(6);
    expect(plan.beats.find((b) => b.entryIndex === 1)!.time).toBeCloseTo(1, 12);
  });

  it('keeps strum stagger within 20–35 ms', () => {
    const plan = planProgression([EM], { tempo: 80, stagger: 1 }, 0);
    const gap = plan.notes[1]!.startTime - plan.notes[0]!.startTime;
    expect(gap).toBeGreaterThanOrEqual(STAGGER_MIN);
    expect(gap).toBeLessThanOrEqual(STAGGER_MAX + 1e-12);
  });

  it('handles empty progressions', () => {
    expect(planProgression([], { tempo: 80 }, 0)).toEqual({ notes: [], beats: [], duration: 0 });
  });
});

describe('LookaheadScheduler', () => {
  let clock: FakeClock;
  let output: FakeOutput;
  let timers: FakeTimers;
  let sched: LookaheadScheduler;

  beforeEach(() => {
    clock = new FakeClock(10);
    output = new FakeOutput(clock);
    timers = new FakeTimers();
    sched = new LookaheadScheduler({
      clock,
      output,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
    });
  });

  const advance = (s: number) => advanceRig(clock, timers, s);

  it('uses one interval timer at the configured tick', () => {
    sched.playProgression([EM], { tempo: 80 });
    expect(timers.count).toBe(1);
    expect([...timers.active.values()][0]!.ms).toBe(DEFAULT_TICK_MS);
    expect(sched.isPlaying).toBe(true);
  });

  it('only schedules notes starting within now + lookahead', () => {
    sched.playProgression([EM, C], { tempo: 80 });
    const t0 = 10 + DEFAULT_START_DELAY;
    // First tick: window [10, 10.12) contains strings 0..2 (t0 + 0, .028, .056) only.
    for (const n of output.scheduled) expect(n.startTime).toBeLessThan(clock.now() + DEFAULT_LOOKAHEAD);
    expect(output.scheduled.map((n) => n.string)).toEqual([0, 1, 2]);
    advance(0.1);
    expect(output.scheduled).toHaveLength(6);
    expect(output.scheduled[0]!.startTime).toBeCloseTo(t0, 12);
    // Nothing of the second chord (t0 + 3) until we approach it.
    advance(2.7);
    expect(output.scheduled.some((n) => n.startTime >= t0 + 3 - 1e-9)).toBe(false);
    advance(0.3);
    expect(output.scheduled.some((n) => Math.abs(n.startTime - (t0 + 3)) < 1e-9)).toBe(true);
  });

  it('every note is scheduled ahead of (never behind) the clock and within the window', () => {
    sched.playProgression([EM, C, D, G], { tempo: 137 });
    advance(10);
    expect(output.scheduled.length).toBeGreaterThan(0);
    for (const n of output.scheduled) {
      expect(n.startTime).toBeGreaterThanOrEqual(n.scheduledAt);
      expect(n.startTime).toBeLessThan(n.scheduledAt + DEFAULT_LOOKAHEAD);
    }
  });

  it('skips notes that are already late instead of scheduling them in the past', () => {
    sched.playProgression([EM, C], { tempo: 80 });
    clock.advance(1); // timer starved for 1 s
    timers.fire();
    for (const n of output.scheduled) expect(n.startTime).toBeGreaterThanOrEqual(n.scheduledAt);
  });

  it('schedules every planned note exactly once with times from the audio clock', () => {
    sched.playProgression([EM, C, D], { tempo: 80 });
    advance(10);
    const plan = planProgression([EM, C, D], { tempo: 80 }, 10 + DEFAULT_START_DELAY);
    expect(output.scheduled).toHaveLength(plan.notes.length);
    output.scheduled.forEach((n, i) => {
      expect(n.startTime).toBeCloseTo(plan.notes[i]!.startTime, 9);
      expect(n.midi).toBe(plan.notes[i]!.midi);
    });
  });

  it('beat callbacks fire at audio time, never before', () => {
    const beats: { b: BeatEvent; at: number }[] = [];
    sched.playProgression([EM, C], { tempo: 80 }, { onBeat: (b) => beats.push({ b, at: clock.now() }) });
    expect(beats).toHaveLength(0); // first beat is in the future (pre-roll)
    advance(6.1);
    expect(beats).toHaveLength(8);
    for (const { b, at } of beats) {
      expect(at).toBeGreaterThanOrEqual(b.time);
      expect(at - b.time).toBeLessThan(0.025 + 1e-9);
    }
    expect(beats.map((x) => `${x.b.entryIndex}:${x.b.beat}`)).toEqual([
      '0:0', '0:1', '0:2', '0:3', '1:0', '1:1', '1:2', '1:3',
    ]);
  });

  it('a beat does not fire when the clock is just short of it', () => {
    const beats: BeatEvent[] = [];
    sched.playProgression([EM], { tempo: 80 }, { onBeat: (b) => beats.push(b) });
    clock.time = 10 + DEFAULT_START_DELAY - 1e-6;
    timers.fire();
    expect(beats).toHaveLength(0);
    clock.time = 10 + DEFAULT_START_DELAY;
    timers.fire();
    expect(beats).toHaveLength(1);
  });

  it('ends naturally: onEnd once, timer cleared, not playing', () => {
    let ended = 0;
    sched.playProgression([EM], { tempo: 160 }, { onEnd: () => ended++ });
    advance(1.4);
    expect(ended).toBe(0);
    advance(0.3);
    expect(ended).toBe(1);
    expect(sched.isPlaying).toBe(false);
    expect(timers.count).toBe(0);
    advance(1);
    expect(ended).toBe(1);
  });

  it('stop cancels pending (and ringing) notes immediately and clears the timer', () => {
    let ended = 0;
    sched.playProgression([EM, C], { tempo: 80 }, { onEnd: () => ended++ });
    advance(1.6); // second strum of Em scheduled, first still ringing
    const before = output.scheduled.length;
    expect(before).toBeGreaterThan(6);
    sched.stop();
    const unfinished = output.scheduled.filter((n) => n.startTime + n.duration > clock.now());
    expect(unfinished.length).toBeGreaterThan(0);
    expect(unfinished.every((n) => n.cancelled && n.cancelledAt === clock.now())).toBe(true);
    expect(output.live.every((n) => n.startTime + n.duration <= clock.now())).toBe(true);
    expect(timers.count).toBe(0);
    expect(sched.isPlaying).toBe(false);
    advance(5);
    expect(output.scheduled).toHaveLength(before); // nothing more scheduled
    expect(ended).toBe(0); // onEnd is only for natural end
    expect(sched.currentBeat()).toBeNull();
  });

  it('stop cancels notes scheduled in the future (inside the lookahead)', () => {
    sched.playProgression([EM], { tempo: 80 });
    expect(output.scheduled.length).toBeGreaterThan(0);
    expect(output.scheduled.every((n) => n.startTime > clock.now())).toBe(true);
    sched.stop();
    expect(output.live).toHaveLength(0);
  });

  it('pause records position; resume continues from it', () => {
    const t0 = 10 + DEFAULT_START_DELAY;
    const beats: BeatEvent[] = [];
    sched.playProgression([EM, C], { tempo: 80, restrum: false }, { onBeat: (b) => beats.push(b) });
    advance(2); // position ≈ 1.95 s into Em
    const posAtPause = clock.now() - t0;
    sched.pause();
    expect(sched.isPlaying).toBe(false);
    expect(sched.isPaused).toBe(true);
    expect(timers.count).toBe(0);
    expect(output.live.every((n) => n.startTime + n.duration <= clock.now())).toBe(true); // silenced
    const pausedBeat = sched.currentBeat();
    expect(pausedBeat).toMatchObject({ entryIndex: 0, beat: 2 });

    clock.advance(30); // long pause: nothing happens
    timers.fire();
    const countBefore = output.scheduled.length;
    const beatsBefore = beats.length;
    expect(sched.currentBeat()).toMatchObject({ entryIndex: 0, beat: 2 });

    sched.resume();
    expect(sched.isPlaying).toBe(true);
    const resumeAt = clock.now() + DEFAULT_START_DELAY;
    // Ringing Em notes are re-sounded at the resume point with their remaining duration.
    const resounded = output.scheduled.slice(countBefore, countBefore + 6);
    expect(resounded.map((n) => n.midi)).toEqual([40, 47, 52, 55, 59, 64]);
    expect(resounded[0]!.startTime).toBeCloseTo(resumeAt, 9);
    expect(resounded[0]!.duration).toBeCloseTo(3 - posAtPause, 9);

    // C chord comes exactly (3 - posAtPause) after resume.
    advance(3);
    const c = output.scheduled.filter((n) => n.midi === 48);
    expect(c.at(-1)!.startTime).toBeCloseTo(resumeAt + (3 - posAtPause), 9);
    // Beats continue with the next beat, no duplicates.
    expect(beats.slice(beatsBefore).map((b) => `${b.entryIndex}:${b.beat}`)).toEqual(['0:3', '1:0', '1:1', '1:2']);
  });

  it('loop wraps to the start seamlessly', () => {
    const t0 = 10 + DEFAULT_START_DELAY;
    const beats: BeatEvent[] = [];
    let ended = 0;
    sched.playProgression([EM, C], { tempo: 120, loop: true, restrum: false }, {
      onBeat: (b) => beats.push(b),
      onEnd: () => ended++,
    });
    advance(9); // duration 4 s → over two loops
    const emStarts = output.scheduled.filter((n) => n.string === 0).map((n) => n.startTime);
    expect(emStarts).toHaveLength(3);
    expect(emStarts[0]).toBeCloseTo(t0, 9);
    expect(emStarts[1]).toBeCloseTo(t0 + 4, 9);
    expect(emStarts[2]).toBeCloseTo(t0 + 8, 9);
    expect(beats.slice(8, 10).map((b) => `${b.entryIndex}:${b.beat}`)).toEqual(['0:0', '0:1']);
    expect(beats[8]!.time).toBeCloseTo(t0 + 4, 9);
    expect(ended).toBe(0);
    expect(sched.isPlaying).toBe(true);
    expect(sched.currentBeat()).toMatchObject({ entryIndex: 0 });
  });

  it('pause/resume works across a loop boundary', () => {
    const t0 = 10 + DEFAULT_START_DELAY;
    sched.playProgression([EM], { tempo: 120, loop: true, restrum: false }); // 2 s loop
    advance(2.5); // 0.45 s into the second iteration
    sched.pause();
    const pausedAt = clock.now();
    clock.advance(5);
    sched.resume();
    const resumeAt = clock.now() + DEFAULT_START_DELAY;
    advance(2);
    const next = output.live.filter((n) => n.string === 0 && n.scheduledAt > pausedAt).map((n) => n.startTime);
    // Re-sounded ringing Em, then the next loop downbeat 1.55 s after resume.
    expect(next[0]).toBeCloseTo(resumeAt, 9);
    expect(next[1]).toBeCloseTo(resumeAt + (2 - (pausedAt - t0 - 2)), 9);
  });

  it('currentBeat is derived from the audio clock', () => {
    const t0 = 10 + DEFAULT_START_DELAY;
    sched.playProgression([EM, C], { tempo: 80 });
    expect(sched.currentBeat()).toBeNull(); // pre-roll
    clock.time = t0 + 0.8; // no tick needed
    expect(sched.currentBeat()).toEqual({ entryIndex: 0, beat: 1, time: t0 + 0.75 });
    clock.time = t0 + 3.0;
    expect(sched.currentBeat()).toMatchObject({ entryIndex: 1, beat: 0 });
    clock.time = t0 + 10;
    expect(sched.currentBeat()).toBeNull();
  });

  it('starting a new playback stops the previous one', () => {
    sched.playProgression([EM], { tempo: 80 });
    const first = output.scheduled.length;
    sched.playProgression([C], { tempo: 80 });
    expect(output.cancelled).toHaveLength(first);
    expect(timers.count).toBe(1);
  });

  it('playNotes plays one-shot notes relative to the pre-roll and ends after the last note', () => {
    let ended = 0;
    sched.playNotes(
      [
        { string: 1, midi: 45, startTime: 0.5, duration: 1, gain: 0.5 },
        { string: 0, midi: 40, startTime: 0, duration: 1, gain: 0.5 },
      ],
      { onEnd: () => ended++ },
    );
    advance(1);
    expect(output.scheduled.map((n) => n.midi)).toEqual([40, 45]);
    expect(output.scheduled[0]!.startTime).toBeCloseTo(10 + DEFAULT_START_DELAY, 9);
    advance(0.5);
    expect(ended).toBe(0);
    advance(0.1);
    expect(ended).toBe(1);
  });

  it('empty playback ends immediately without a timer', () => {
    let ended = 0;
    sched.playNotes([], { onEnd: () => ended++ });
    sched.playProgression([], { tempo: 80 }, { onEnd: () => ended++ });
    expect(ended).toBe(2);
    expect(timers.count).toBe(0);
  });

  it('all-muted voicing still produces beats but no notes', () => {
    const beats: BeatEvent[] = [];
    sched.playProgression([v([null, null, null, null, null, null])], { tempo: 160 }, { onBeat: (b) => beats.push(b) });
    advance(2);
    expect(output.scheduled).toHaveLength(0);
    expect(beats).toHaveLength(4);
  });

  it('a beat handler that stops playback halts further dispatch', () => {
    const beats: BeatEvent[] = [];
    sched.playProgression([EM], { tempo: 80 }, {
      onBeat: (b) => {
        beats.push(b);
        sched.stop();
      },
    });
    advance(3);
    expect(beats).toHaveLength(1);
    expect(timers.count).toBe(0);
  });
});

// ------------------------------------------------------------------------------------------------
// Adversarial cases added in review
// ------------------------------------------------------------------------------------------------

/** For each string, no two notes overlap in time (a string sounds one pitch at a time). */
function expectNoSameStringOverlap(notes: { string: number; startTime: number; duration: number }[]) {
  const byString = new Map<number, { startTime: number; duration: number }[]>();
  for (const n of notes) byString.set(n.string, [...(byString.get(n.string) ?? []), n]);
  for (const list of byString.values()) {
    list.sort((a, b) => a.startTime - b.startTime);
    for (let i = 1; i < list.length; i++) {
      expect(list[i - 1]!.startTime + list[i - 1]!.duration).toBeLessThanOrEqual(list[i]!.startTime + 1e-9);
    }
  }
}

describe('planProgression: one pitch per string', () => {
  it('Em → D does not sound E3 and D3 on string 2 at the same time', () => {
    const plan = planProgression([EM, D], { tempo: 80, restrum: false }, 0);
    expectNoSameStringOverlap(plan.notes);
    // Em's E3 (MIDI 52, string 2) stops exactly when D's D3 (MIDI 50, string 2) is struck at 3 s.
    const e3 = plan.notes.find((n) => n.entryIndex === 0 && n.string === 2)!;
    const d3 = plan.notes.find((n) => n.entryIndex === 1 && n.string === 2)!;
    expect(e3.midi).toBe(52);
    expect(d3.midi).toBe(50);
    expect(d3.startTime).toBeCloseTo(3, 12);
    expect(e3.startTime + e3.duration).toBeCloseTo(d3.startTime, 12);
    // Strings D does not use (0 and 1) keep their natural ring into the change.
    const lowE = plan.notes.find((n) => n.entryIndex === 0 && n.string === 0)!;
    expect(lowE.startTime + lowE.duration).toBeCloseTo(3, 12);
    expect(plan.duration).toBeCloseTo(6, 12);
  });

  it('re-strums replace ringing notes; strings within a strum keep their stagger', () => {
    const plan = planProgression([EM, C, D, G], { tempo: 137 }, 0);
    expectNoSameStringOverlap(plan.notes);
    for (const n of plan.notes) expect(n.duration).toBeGreaterThan(0);
  });

  it('looping also trims the wrap from the last chord into the first', () => {
    const plan = planProgression([D, EM], { tempo: 100, loop: true }, 0);
    const wrapped = [...plan.notes, ...plan.notes.map((n) => ({ ...n, startTime: n.startTime + plan.duration }))];
    expectNoSameStringOverlap(wrapped);
    const noLoop = planProgression([D, EM], { tempo: 100 }, 0);
    // Without looping the last chord is left to ring out.
    const lastHighE = noLoop.notes.filter((n) => n.string === 5).at(-1)!;
    expect(lastHighE.startTime + lastHighE.duration).toBeGreaterThan(noLoop.duration);
  });
});

describe('LookaheadScheduler: adversarial', () => {
  const make = (opts: { lookahead?: number; tickMs?: number; startDelay?: number } = {}) => {
    const clock = new FakeClock(0);
    const output = new FakeOutput(clock);
    const timers = new FakeTimers();
    const sched = new LookaheadScheduler({
      clock,
      output,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      ...opts,
    });
    return { clock, output, timers, sched, advance: (s: number) => advanceRig(clock, timers, s) };
  };

  it('a NaN lookahead falls back to the default (a looping tick would otherwise never end)', () => {
    const { sched, output, advance } = make({ lookahead: Number.NaN, tickMs: Number.NaN, startDelay: -1 });
    sched.playProgression([EM], { tempo: 160, loop: true });
    advance(0.2);
    expect(output.scheduled.length).toBeGreaterThan(0);
    for (const n of output.scheduled) expect(n.startTime - n.scheduledAt).toBeLessThan(DEFAULT_LOOKAHEAD);
    sched.stop();
  });

  it('a lookahead of 0 or shorter than the tick still plays every note', () => {
    for (const lookahead of [0, 0.001]) {
      const { sched, output, advance } = make({ lookahead });
      sched.playProgression([EM, C], { tempo: 80 });
      advance(7);
      expect(output.scheduled).toHaveLength(planProgression([EM, C], { tempo: 80 }, 0).notes.length);
      for (const n of output.scheduled) expect(n.startTime).toBeGreaterThanOrEqual(n.scheduledAt);
    }
  });

  it('resume mid-strum re-strikes the whole strum in string order, ending where it would have', () => {
    const { sched, output, clock, advance } = make();
    const t0 = DEFAULT_START_DELAY;
    sched.playProgression([EM, C], { tempo: 80, restrum: false });
    clock.time = t0 + 0.07; // strings 0–2 sounded (0, 28, 56 ms), 3–5 not yet
    sched.tick();
    sched.pause();
    const before = output.scheduled.length;
    clock.time = 20;
    sched.resume();
    const resumeAt = 20 + DEFAULT_START_DELAY;
    advance(0.3);
    const after = output.scheduled.slice(before).filter((n) => n.startTime < resumeAt + 0.5);
    expect(after.map((n) => n.string)).toEqual([0, 1, 2, 3, 4, 5]);
    for (let i = 1; i < after.length; i++) {
      expect(after[i]!.startTime - after[i - 1]!.startTime).toBeCloseTo(0.028, 9);
    }
    // Each note ends where it would have without the pause (C's first strum at plan time 3 s).
    const origin = resumeAt - 0.07;
    expect(after[1]!.startTime + after[1]!.duration).toBeCloseTo(origin + 3, 9);
    advance(3.5);
    const resumedTimeline = output.scheduled.slice(before);
    expectNoSameStringOverlap(resumedTimeline);
    // C's strum arrives exactly 3 - 0.07 s after resume, once.
    expect(resumedTimeline.filter((n) => n.midi === 48).map((n) => n.startTime)).toHaveLength(1);
    expect(resumedTimeline.find((n) => n.midi === 48)!.startTime).toBeCloseTo(origin + 3, 9);
  });

  it('resume with nothing left ringing does not re-strike', () => {
    const { sched, output, clock, advance } = make();
    // 1-beat entries at 160 BPM: Em rings 0.375 s; pause at 0.3 s → < 150 ms left.
    sched.playProgression([EM, C], { tempo: 160, beatsPerEntry: [1, 1] });
    advance(DEFAULT_START_DELAY + 0.3);
    sched.pause();
    const before = output.scheduled.length;
    clock.advance(10);
    sched.resume();
    advance(0.2);
    expect(output.scheduled.slice(before).every((n) => n.midi !== 40)).toBe(true);
  });

  it('a starved timer does not replay a burst of stale beats, and never fires one early', () => {
    const { sched, clock, timers } = make();
    const beats: { b: BeatEvent; at: number }[] = [];
    sched.playProgression([EM, C], { tempo: 160, loop: true }, { onBeat: (b) => beats.push({ b, at: clock.now() }) });
    clock.advance(30); // e.g. main thread blocked: ~80 beats elapsed
    timers.fire();
    expect(beats).toHaveLength(1);
    expect(beats[0]!.b.time).toBeLessThanOrEqual(clock.now());
    expect(clock.now() - beats[0]!.b.time).toBeLessThan(60 / 160 + 1e-9); // the latest due beat
    advance25(clock, timers, 1);
    for (const { b, at } of beats) expect(at).toBeGreaterThanOrEqual(b.time);
    sched.stop();
  });

  it('a looping progression never schedules a note in the past even after starvation', () => {
    const { sched, output, clock, timers, advance } = make();
    sched.playProgression([EM, C, D], { tempo: 140, loop: true });
    advance(2);
    clock.advance(7.3);
    timers.fire();
    advance(5);
    for (const n of output.scheduled) expect(n.startTime).toBeGreaterThanOrEqual(n.scheduledAt);
    sched.stop();
    expect(output.live.every((n) => n.startTime + n.duration <= clock.now())).toBe(true);
  });

  it('stop while paused cancels nothing twice and clears state', () => {
    const { sched, output, timers, advance } = make();
    sched.playProgression([EM], { tempo: 80 });
    advance(0.5);
    sched.pause();
    sched.stop();
    expect(sched.isPaused).toBe(false);
    expect(sched.currentBeat()).toBeNull();
    expect(timers.count).toBe(0);
    sched.resume(); // no-op after stop
    expect(sched.isPlaying).toBe(false);
    expect(output.live.every((n) => n.cancelled === false)).toBe(true);
  });
});

function advance25(clock: FakeClock, timers: FakeTimers, seconds: number) {
  advanceRig(clock, timers, seconds);
}
