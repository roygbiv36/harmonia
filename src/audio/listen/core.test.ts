import { describe, expect, it } from 'vitest';
import { requireVoicing } from '../../catalog';
import { ListenerCore, type CoreConfig } from './core';
import { renderGuitar } from './synthetic';
import { renderStrum, type StrumFixture } from './testing';
import type { ChordEvent, ListenEvent, NoteEvent, OnsetEvent } from './types';

function run(x: Float32Array, sr: number, setup?: (c: ListenerCore) => void, config: Partial<CoreConfig> = {}, t0 = 5) {
  const events: ListenEvent[] = [];
  const core = new ListenerCore({ sampleRate: sr, onEvent: (e) => events.push(e), config });
  setup?.(core);
  for (let i = 0; i < x.length; i += 1024) core.push(x.subarray(i, i + 1024), t0 + i / sr);
  return { events, core };
}

const of = <T extends ListenEvent['type']>(ev: ListenEvent[], t: T) => ev.filter((e) => e.type === t) as Extract<ListenEvent, { type: T }>[];

function concat(...parts: StrumFixture[]): Float32Array {
  const len = Math.max(...parts.map((p) => p.samples.length));
  const out = new Float32Array(len);
  for (const p of parts) for (let i = 0; i < p.samples.length; i++) out[i]! += p.samples[i]!;
  return out;
}

describe('ListenerCore', () => {
  it('turns a strum into one onset (strum) and one chord verdict within 250 ms', () => {
    const f = renderStrum(requireVoicing('em7-open').frets, { start: 0.3, spread: 0.01, durationSec: 1.2 });
    const { events } = run(f.samples, f.sampleRate, (c) => c.setExpectation(requireVoicing('em7-open')));
    const onsets = of(events, 'onset');
    const chords = of(events, 'chord');
    expect(onsets).toHaveLength(1);
    expect(onsets[0]!.kind).toBe('strum');
    expect(Math.abs(onsets[0]!.time - 5.3)).toBeLessThan(0.015);
    expect(chords).toHaveLength(1);
    const c = chords[0]!;
    expect(c.verdict).toBe('match');
    expect(c.expectedId).toBe('em7-open');
    expect(c.perString).toHaveLength(6);
    expect(c.identified?.best).toBe('em7-open');
    // Latency for a fast strum: the analysed audio ends ≤ 250 ms after the first string (5.3 s);
    // main-thread compute (c.computeMs, ~5–25 ms in Node) comes on top and is reported separately.
    expect(c.analysisEnd - 5.3).toBeLessThanOrEqual(0.25);
    expect(c.computeMs).toBeGreaterThan(0);
  });

  it('reports a wrong chord as not a match (Em played, Em7 expected)', () => {
    const f = renderStrum(requireVoicing('em-open').frets, { start: 0.3, durationSec: 1 });
    const { events } = run(f.samples, f.sampleRate, (c) => c.setExpectation(requireVoicing('em7-open')));
    const c = of(events, 'chord')[0]!;
    expect(c.verdict).not.toBe('match');
    expect(c.perString[2]!.status).toBe('missing');
  });

  it('without an expectation, only identifies', () => {
    const f = renderStrum(requireVoicing('c-open').frets, { start: 0.3, durationSec: 1, model: 'modal' });
    const { events } = run(f.samples, f.sampleRate, (c) => c.setCandidates(['c-open', 'cmaj7-open', 'am-open']));
    const c = of(events, 'chord')[0]!;
    expect(c.verdict).toBeNull();
    expect(c.perString).toEqual([]);
    expect(c.identified?.best).toBe('c-open');
  });

  it('classifies a single note as a pluck and reports its pitch', () => {
    const sr = 48000;
    const x = renderGuitar([{ midi: 57, start: 0.3, velocity: 0.8, detuneCents: 12 }], { sampleRate: sr, durationSec: 1, seed: 3, model: 'ks', peak: 0.3 });
    const { events } = run(x, sr);
    const onset = of(events, 'onset')[0] as OnsetEvent;
    expect(onset.kind).toBe('pluck');
    const note = of(events, 'note')[0] as NoteEvent;
    expect(note.midi).toBe(57);
    expect(Math.abs(note.cents - 12)).toBeLessThan(5);
  });

  it('emits silence after the sound decays, and throttled level events', () => {
    const sr = 48000;
    const x = renderGuitar([{ midi: 52, start: 0.2, velocity: 0.8, decay: 0.3 }], { sampleRate: sr, durationSec: 2, seed: 4, model: 'ks', peak: 0.3 });
    const { events } = run(x, sr);
    expect(of(events, 'silence')).toHaveLength(1);
    const levels = of(events, 'level');
    expect(levels.length).toBeGreaterThan(10);
    expect(levels.length).toBeLessThan(25); // ~10 per second
  });

  it('emits a session tuning estimate after three confident strums', () => {
    const sr = 48000;
    const parts = [0.2, 1.0, 1.8].map((t, i) => renderStrum(requireVoicing('em-open').frets, { start: t, durationSec: 2.6, detuneCents: -20, seed: 20 + i }));
    const { events, core } = run(concat(...parts), sr);
    const tuning = of(events, 'tuning');
    expect(tuning.length).toBeGreaterThanOrEqual(1);
    expect(Math.abs(tuning.at(-1)!.offsetCents + 20)).toBeLessThan(3);
    expect(Math.abs(core.tuningCents! + 20)).toBeLessThan(3);
  });

  describe('gating during the app’s own playback', () => {
    it('muteDuring() suppresses onsets and verdicts inside the window', () => {
      const f = renderStrum(requireVoicing('em-open').frets, { start: 0.3, durationSec: 1 });
      const { events } = run(f.samples, f.sampleRate, (c) => {
        c.setExpectation(requireVoicing('em-open'));
        c.muteDuring(5.2, 6.0);
      });
      expect(of(events, 'onset')).toHaveLength(0);
      expect(of(events, 'chord')).toHaveLength(0);
    });

    it('a strum after the muted window is still heard', () => {
      const a = renderStrum(requireVoicing('em-open').frets, { start: 0.2, durationSec: 1.6 });
      const b = renderStrum(requireVoicing('c-open').frets, { start: 1.0, durationSec: 1.6, seed: 8 });
      const { events } = run(concat(a, b), 48000, (c) => {
        c.setExpectation(requireVoicing('c-open'));
        c.muteDuring(5.1, 5.8); // app plays Em
      });
      const chords = of(events, 'chord') as ChordEvent[];
      expect(chords).toHaveLength(1);
      expect(Math.abs(chords[0]!.time - 6.0)).toBeLessThan(0.02);
    });

    it('setMuted(true) ignores everything; muting cancels a pending analysis', () => {
      const f = renderStrum(requireVoicing('em-open').frets, { start: 0.3, durationSec: 1 });
      const sr = f.sampleRate;
      const events: ListenEvent[] = [];
      const core = new ListenerCore({ sampleRate: sr, onEvent: (e) => events.push(e) });
      const cut = Math.round(0.4 * sr); // onset detected, analysis window not complete yet
      core.push(f.samples.subarray(0, cut), 0);
      core.setMuted(true);
      core.push(f.samples.subarray(cut), cut / sr);
      expect(of(events, 'chord')).toHaveLength(0);
    });
  });

  it('re-anchors on a gap in the stream instead of mixing audio', () => {
    const f = renderStrum(requireVoicing('em-open').frets, { start: 0.3, durationSec: 1 });
    const events: ListenEvent[] = [];
    const core = new ListenerCore({ sampleRate: f.sampleRate, onEvent: (e) => events.push(e) });
    const cut = Math.round(0.4 * f.sampleRate);
    core.push(f.samples.subarray(0, cut), 0);
    core.push(f.samples.subarray(cut), 3); // 2.6 s jump
    expect(of(events, 'chord')).toHaveLength(0);
  });
});
