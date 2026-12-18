/**
 * Condition evaluation. Every musical property comes from src/domain, computed from the real voicings: frets, the
 * sounding pitches, the bass and the finger analysis. Nothing is hand-typed.
 */
import { getVoicing } from '../../catalog';
import { analyzeTransition, bassNote, mod12, soundingNotes, STANDARD_TUNING } from '../../domain';
import type { Voicing } from '../../domain';
import type { GameEvent, WorldState } from '../types';
import type { Condition } from './types';

export interface ConditionContext {
  world: WorldState;
  /** The stone Lumen stands on now (for 'atStone'). */
  stone: string | null;
}

function chordOf(event: GameEvent): { played: Voicing; from: Voicing | null } | null {
  if (event.type !== 'chord') return null;
  const played = getVoicing(event.voicingId);
  if (!played) return null;
  const from = event.fromId ? (getVoicing(event.fromId) ?? null) : null;
  return { played, from };
}

/** Pitch classes sounding in a voicing. */
export function pitchClassesOf(v: Voicing): Set<number> {
  return new Set(soundingNotes(v).map((n) => n.pc));
}

/** The lowest sounding note's pitch class, or null. */
export function bassPcOf(v: Voicing): number | null {
  return bassNote(soundingNotes(v))?.pc ?? null;
}

/** True when `condition` holds for `event` in `ctx`. Chord conditions are false for note events and vice versa. */
export function evaluate(condition: Condition, event: GameEvent, ctx: ConditionContext): boolean {
  switch (condition.kind) {
    case 'all':
      return condition.of.every((c) => evaluate(c, event, ctx));
    case 'any':
      return condition.of.some((c) => evaluate(c, event, ctx));
    case 'not':
      return !evaluate(condition.of, event, ctx);
    case 'flag': {
      const v = ctx.world.flags[condition.flag];
      return condition.equals === undefined ? Boolean(v) : v === condition.equals;
    }
    case 'atStone':
      return condition.stones.includes(ctx.stone);
    case 'openString': {
      if (event.type !== 'note') return false;
      const open = STANDARD_TUNING.openMidi[condition.string];
      if (open === undefined) return false;
      if (event.string !== null) return event.string === condition.string && event.midi === open;
      return event.midi === open;
    }
    case 'notePc':
      return event.type === 'note' && mod12(event.midi) === mod12(condition.pc);
    case 'noteMidi':
      return event.type === 'note' && event.midi === condition.midi;
    case 'lit':
      return ctx.world.lanterns.includes(condition.lantern);
    default:
      break;
  }
  const chord = chordOf(event);
  if (!chord) return false;
  const { played, from } = chord;
  switch (condition.kind) {
    case 'voicing':
      return played.id === condition.id;
    case 'retainsOpen': {
      const s = condition.string;
      return played.frets[s] === 0 && (from === null || from.frets[s] === 0);
    }
    case 'bass':
      return bassPcOf(played) === mod12(condition.pc);
    case 'containsPc':
      return pitchClassesOf(played).has(mod12(condition.pc));
    case 'movedFingers': {
      if (!from) return false;
      const n = analyzeTransition(from, played).movementCount;
      return n >= (condition.min ?? 0) && n <= (condition.max ?? Number.POSITIVE_INFINITY);
    }
    case 'lifts': {
      if (!from) return false;
      const t = analyzeTransition(from, played);
      return t.lifted.length === condition.fingers && t.moved.length === 0 && t.added.length === 0;
    }
    default:
      return false;
  }
}
