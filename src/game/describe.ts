/**
 * The semantic world (docs/game/GAME-DESIGN.md §7 "Where am I"): everything the illustrated world shows, as words —
 * where Lumen is, which stones it can reach and what each crossing asks of the hand, what is nearby and in what state,
 * and what the learner can do. Pure: the UI renders it as a panel and uses the same strings for live announcements.
 */
import { getVoicing } from '../catalog';
import { encodeBridge, bridgeKey, skyBridgeKey } from './bridges';
import { ALL_PUZZLES, ISLANDS } from './islands';
import type { Reachable } from './layout';
import { allLit, hintLevel, isFriend, isLit, isSolved, keptRoute, stepsRisen, weaveRoute } from './puzzles/engine';
import type { PuzzleSpec } from './puzzles/types';
import { exitsHere } from './world';
import type { WorldState } from './types';

export type ThingKind = 'creature' | 'lantern' | 'rune' | 'sky-bridge' | 'mist' | 'companion';

export interface ThingView {
  id: string;
  kind: ThingKind;
  name: string;
  state: string;
  /** Puzzle the thing belongs to. */
  puzzle?: string;
}

export interface StoneLine {
  id: string;
  name: string;
  kind: Reachable['kind'];
  /** "1 finger moves (ring finger lifts from the D string), keeps E, G, B" */
  description: string;
  built: boolean;
}

export interface WhereModel {
  island: string;
  place: string;
  chord: string | null;
  stones: StoneLine[];
  things: ThingView[];
  actions: string[];
}

function chordName(id: string | null): string {
  return id ? (getVoicing(id)?.displayName ?? id) : '';
}

/** Short name of a place: "the Em stone" / "the threshold under the arch". */
export function placeWords(world: WorldState): string {
  const { island: islandId, stone } = world.lumen;
  if (stone) return `the ${chordName(stone)} stone`;
  return islandId === 'arch' ? 'the threshold under the arch' : 'the landing';
}

function puzzleThings(spec: PuzzleSpec, world: WorldState): ThingView[] {
  switch (spec.kind) {
    case 'echo': {
      const friend = isFriend(world, spec.creature);
      const level = hintLevel(world, spec.id);
      const state = friend
        ? `befriended; it follows you and sings ${chordName(spec.sings)} with you`
        : `perched on the ${chordName(spec.perch)} stone; it sings when asked. Answer by playing the same chord${level > 0 ? ` (hint ${level} of 3 shown)` : ''}`;
      return [{ id: spec.creature, kind: 'creature', name: spec.name, state, puzzle: spec.id }];
    }
    case 'lanterns': {
      const out: ThingView[] = spec.lanterns.map((l) => {
        const lit = isLit(world, l.id);
        const how = l.hint ?? (l.voicingId ? `play ${chordName(l.voicingId)}` : 'pluck that open string');
        const words = spec.words;
        return {
          id: l.id,
          kind: spec.trigger === 'note' && !l.pluck ? 'rune' : 'lantern',
          name: l.label.charAt(0).toUpperCase() + l.label.slice(1),
          state: lit
            ? (words?.lit ?? (spec.trigger === 'note' ? 'glowing' : 'lit'))
            : words
              ? `${words.dark} (${how.replace(/\.$/, '')})`
              : `dark (${how} to light it)`,
          puzzle: spec.id,
        };
      });
      if (spec.choice && allLit(spec, world)) {
        const chosen = world.flags[spec.choice.flag];
        out.push({
          id: `${spec.id}-choice`,
          kind: 'lantern',
          name: spec.choice.name ?? 'The bridge ending',
          state:
            typeof chosen === 'string'
              ? spec.choice.chosenState
                ? spec.choice.chosenState.replaceAll('{chord}', chordName(chosen))
                : `keeps ${chordName(chosen)} (play the other ending to change it)`
              : spec.choice.prompt,
          puzzle: spec.id,
        });
      }
      return out;
    }
    case 'lock':
      return [{ id: spec.id, kind: 'lantern', name: spec.name, state: isSolved(world, spec.id) ? 'open' : `closed; it opens for a chord that ${spec.property}`, puzzle: spec.id }];
    case 'bass-steps': {
      if (isSolved(world, spec.id)) {
        return [{ id: spec.id, kind: 'lantern', name: spec.name, state: `all risen: the bass walked ${spec.labels.join(', ')}`, puzzle: spec.id }];
      }
      const risen = Math.min(stepsRisen(world, spec.id), spec.order.length);
      const next = spec.voicings?.[risen];
      const stones = spec.labels.map((l, i) => `${l} ${i < risen ? 'risen' : 'sunk'}`).join(', ');
      const level = hintLevel(world, spec.id);
      const state =
        `${spec.optional ? 'optional; ' : ''}listening for the bass notes ${spec.labels.join(', ')} in order (${stones})` +
        (next ? `. Next: ${spec.labels[risen]}, the lowest note of ${chordName(next)}` : '') +
        (level > 0 ? ` (hint ${level} of 3 shown)` : '');
      return [{ id: spec.id, kind: 'lantern', name: spec.name, state, puzzle: spec.id }];
    }
    case 'weave': {
      const route = weaveRoute(world, spec.id);
      const kept = keptRoute(world, spec.id);
      const woven = route.length ? `woven so far: ${route.map(chordName).join(', ')}` : 'empty: walk stones by playing them to weave a song';
      const keep =
        route.length >= spec.min
          ? kept.join(',') === route.join(',')
            ? '. This song is kept in the songbook'
            : '. Keep it at the signpost (pluck the A string twice)'
          : route.length
            ? `. ${spec.min - route.length} more stone${spec.min - route.length === 1 ? '' : 's'} to make a song`
            : '';
      return [{ id: spec.id, kind: 'lantern', name: spec.name, state: `${woven}${keep}`, puzzle: spec.id }];
    }
  }
}

/** Builds the Where-am-I model. `reach` is layout.reachable() for the same world and settings. */
export function describeWorld(world: WorldState, reach: readonly Reachable[], aimed: string | null): WhereModel {
  const def = ISLANDS[world.lumen.island];
  const here = world.lumen.stone;
  const v = here ? getVoicing(here) : undefined;
  const fromVoicing = v ?? null;
  const stones: StoneLine[] = reach.map((r) => {
    const to = getVoicing(r.stone)!;
    const key = r.kind === 'sky' && r.exitId ? skyBridgeKey(r.exitId) : bridgeKey(world.lumen.island, here, r.stone);
    const enc = encodeBridge(fromVoicing, to);
    return {
      id: r.stone,
      name: r.kind === 'sky' ? `${to.displayName} on ${ISLANDS[r.island].name}` : to.displayName,
      kind: r.kind,
      description: `${r.kind === 'sky' ? 'Sky-bridge. ' : ''}${enc.description}`,
      built: world.built.includes(key),
    };
  });
  const things: ThingView[] = def.puzzles.flatMap((p) => puzzleThings(p, world));
  for (const { exit, open } of exitsHere(world)) {
    things.push({
      id: exit.id,
      kind: exit.kind === 'sky' ? 'sky-bridge' : 'mist',
      name: exit.label,
      state: exit.kind === 'mist' ? 'always open: walk around' : open ? 'raised' : 'lowered (solve this island to raise it; the mist path is always open)',
    });
  }
  for (const c of world.companions) {
    const echo = ALL_PUZZLES.find((p) => p.kind === 'echo' && p.creature === c);
    things.push({ id: `companion-${c}`, kind: 'companion', name: echo ? echo.name : c, state: 'follows you' });
  }
  const aimedName = aimed ? chordName(aimed) : null;
  const actions = [
    aimedName ? `Enter, Go or a strum of ${aimedName} crosses to it.` : 'Arrow keys or a tap aim at a stone; then Enter, Go, or playing its chord crosses.',
    here ? `Space strums ${chordName(here)}.` : 'Touch or pluck each open string to light a rune.',
    'H hears the aimed stone or the nearest creature. B steps back. M opens the map. I opens this panel.',
  ];
  return {
    island: def.name,
    place: `${def.name}, ${placeWords(world)}`,
    chord: v ? `${v.displayName}. ${v.description ?? ''}`.trim() : here === null && world.lumen.island === 'arch' ? 'No chord yet: the six open strings.' : null,
    stones,
    things,
    actions,
  };
}
