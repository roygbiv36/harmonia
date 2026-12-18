/**
 * The puzzle interpreter: pure functions from (spec, world, event) to (world, reactions). Puzzle state is stored in
 * persistent world flags, so a reload restores every lantern, step and companion exactly.
 *
 * Flag names (namespaced by puzzle id):
 *   `${id}.solved`        true once solved (never cleared by play: completion is idempotent)
 *   `${id}.sung`          an echo creature has sung at least once
 *   `${id}.hint`          an echo creature's hint level (0–3)
 *   `${id}.step`          bass steps risen so far
 *   `${id}.route`         the Loom: stones woven so far, comma-separated voicing ids
 *   `${id}.kept`          the Loom: the last route kept as a song (comma-separated)
 *   `${creature}.friend`  a befriended creature
 *   choice.flag           a lantern set's chosen option (any option is fine; it can be changed)
 */
import { getVoicing } from '../../catalog';
import { bassNote, preferredRootName, soundingNotes } from '../../domain';
import type { GameEvent, Reaction, WorldState } from '../types';
import { bassPcOf, evaluate, type ConditionContext } from './conditions';
import type { BassStepsSpec, EchoSpec, Effect, LanternSetSpec, LockSpec, PuzzleSpec, WeaveSpec } from './types';

export interface PuzzleResult {
  world: WorldState;
  reactions: Reaction[];
}

export const solvedFlag = (id: string): string => `${id}.solved`;
export const hintFlag = (id: string): string => `${id}.hint`;
export const sungFlag = (id: string): string => `${id}.sung`;
export const stepFlag = (id: string): string => `${id}.step`;
export const friendFlag = (creature: string): string => `${creature}.friend`;
export const routeFlag = (id: string): string => `${id}.route`;
export const keptFlag = (id: string): string => `${id}.kept`;

function idList(v: unknown): string[] {
  return typeof v === 'string' && v.length > 0 ? v.split(',').filter((x) => getVoicing(x) !== undefined) : [];
}

/** The Loom: the stones woven so far, in the order walked. */
export function weaveRoute(world: WorldState, id: string): string[] {
  return idList(world.flags[routeFlag(id)]);
}

/** The Loom: the route last kept as a song (empty when none). */
export function keptRoute(world: WorldState, id: string): string[] {
  return idList(world.flags[keptFlag(id)]);
}

export function isSolved(world: WorldState, id: string): boolean {
  return world.flags[solvedFlag(id)] === true;
}

export function hintLevel(world: WorldState, id: string): number {
  const v = world.flags[hintFlag(id)];
  return typeof v === 'number' ? Math.max(0, Math.min(3, Math.trunc(v))) : 0;
}

export function stepsRisen(world: WorldState, id: string): number {
  const v = world.flags[stepFlag(id)];
  return typeof v === 'number' ? Math.max(0, Math.trunc(v)) : 0;
}

export function isLit(world: WorldState, lanternId: string): boolean {
  return world.lanterns.includes(lanternId);
}

export function isFriend(world: WorldState, creature: string): boolean {
  return world.companions.includes(creature);
}

function name(id: string): string {
  return getVoicing(id)?.displayName ?? id;
}

function setFlag(world: WorldState, flag: string, value: WorldState['flags'][string]): WorldState {
  return world.flags[flag] === value ? world : { ...world, flags: { ...world.flags, [flag]: value } };
}

/** Applies declarative effects. Idempotent: applying twice changes nothing more. */
export function applyEffects(world: WorldState, effects: readonly Effect[]): WorldState {
  let w = world;
  for (const e of effects) {
    switch (e.kind) {
      case 'setFlag':
        w = setFlag(w, e.flag, e.value);
        break;
      case 'befriend':
        if (!w.companions.includes(e.creature)) w = { ...w, companions: [...w.companions, e.creature] };
        w = setFlag(w, friendFlag(e.creature), true);
        break;
      case 'lightLantern':
        if (!w.lanterns.includes(e.lantern)) w = { ...w, lanterns: [...w.lanterns, e.lantern] };
        break;
    }
  }
  return w;
}

function solve(spec: PuzzleSpec, world: WorldState, reactions: Reaction[]): WorldState {
  if (isSolved(world, spec.id)) return world;
  const w = applyEffects(setFlag(world, solvedFlag(spec.id), true), spec.onSolve);
  reactions.push({ kind: 'solved', target: spec.id, text: spec.solvedText });
  return w;
}

function inEarshot(earshot: readonly (string | null)[], ctx: ConditionContext, extra?: string): boolean {
  return earshot.includes(ctx.stone) || (extra !== undefined && ctx.stone === extra);
}

// ------------------------------------------------------------------------------------------------ echo creature

function reduceEcho(spec: EchoSpec, world: WorldState, event: GameEvent, ctx: ConditionContext): PuzzleResult {
  const reactions: Reaction[] = [];
  const target = event.type === 'request' || event.type === 'hint' ? event.target : null;
  const mine = target === spec.creature || target === spec.id;
  if (event.type === 'request' && mine) {
    const w = setFlag(world, sungFlag(spec.id), true);
    reactions.push({
      kind: 'sing',
      target: spec.creature,
      voicingId: spec.sings,
      text: isFriend(world, spec.creature) ? `${spec.name} sings ${name(spec.sings)} with you.` : `${spec.name} sings. Answer it by playing the same chord.`,
    });
    return { world: w, reactions };
  }
  if (event.type === 'hint' && mine) {
    if (isFriend(world, spec.creature)) return { world, reactions };
    const level = Math.min(3, hintLevel(world, spec.id) + 1);
    let w = setFlag(world, hintFlag(spec.id), level);
    if (level === 1) {
      w = setFlag(w, sungFlag(spec.id), true);
      reactions.push({ kind: 'sing', target: spec.creature, voicingId: spec.sings, text: spec.hints[0] });
    }
    reactions.push({ kind: 'hint', target: spec.creature, level, text: spec.hints[level - 1]! });
    return { world: w, reactions };
  }
  if (event.type !== 'chord' || isFriend(world, spec.creature)) return { world, reactions };
  if (!inEarshot(spec.earshot, ctx, spec.perch)) return { world, reactions };
  if (event.voicingId === spec.sings) {
    let w = applyEffects(world, [{ kind: 'befriend', creature: spec.creature }]);
    reactions.push({
      kind: 'befriended',
      target: spec.creature,
      text: `${spec.name} heard its own song in your ${name(spec.sings)}. It brightens and follows you.`,
    });
    w = solve(spec, w, reactions);
    return { world: w, reactions };
  }
  if (world.flags[sungFlag(spec.id)] === true) {
    reactions.push({
      kind: 'not-yet',
      target: spec.creature,
      text: `${spec.name} listens to ${name(event.voicingId)} and waits. It sang ${name(spec.sings)}. A hint is there if you want one.`,
    });
  }
  return { world, reactions };
}

// ------------------------------------------------------------------------------------------------ lantern set

/** True when every lantern of the set is lit. */
export function allLit(spec: LanternSetSpec, world: WorldState): boolean {
  return spec.lanterns.every((l) => isLit(world, l.id));
}

function reduceLanterns(spec: LanternSetSpec, world: WorldState, event: GameEvent, ctx: ConditionContext): PuzzleResult {
  const reactions: Reaction[] = [];
  if (event.type === 'request') {
    const lantern = spec.lanterns.find((l) => l.id === event.target);
    if (!lantern) return { world, reactions };
    if (lantern.voicingId) reactions.push({ kind: 'sing', target: lantern.id, voicingId: lantern.voicingId, text: `The ${lantern.label} sings ${name(lantern.voicingId)}.` });
    else if (lantern.pluck) reactions.push({ kind: 'sing', target: lantern.id, pluck: lantern.pluck, text: `The ${lantern.label} rings.` });
    else if (lantern.openString !== undefined) reactions.push({ kind: 'sing', target: lantern.id, openString: lantern.openString, text: `The ${lantern.label} hums.` });
    return { world, reactions };
  }
  if (event.type !== spec.trigger) return { world, reactions };
  const litBefore = allLit(spec, world);
  let w = world;
  for (const l of spec.lanterns) {
    if (isLit(w, l.id) || !evaluate(l.match, event, ctx)) continue;
    w = applyEffects(w, [{ kind: 'lightLantern', lantern: l.id }]);
    reactions.push({
      kind: spec.trigger === 'note' && l.pluck === undefined ? 'rune-lit' : 'lantern-lit',
      target: l.id,
      text: `The ${l.label} ${spec.words?.lights ?? 'lights'}.`,
    });
  }
  if (!allLit(spec, w)) return { world: w, reactions };
  if (!spec.choice) {
    w = solve(spec, w, reactions);
    return { world: w, reactions };
  }
  if (!litBefore) {
    reactions.push({ kind: 'not-yet', target: spec.id, text: spec.choice.readyText ?? `Every lantern is lit. ${spec.choice.prompt}` });
    return { world: w, reactions };
  }
  if (event.type === 'chord' && spec.choice.options.includes(event.voicingId)) {
    const before = w.flags[spec.choice.flag];
    w = setFlag(w, spec.choice.flag, event.voicingId);
    if (spec.choice.setsHome && w.home !== event.voicingId) w = { ...w, home: event.voicingId };
    if (before !== event.voicingId) {
      const text = (spec.choice.chosenText ?? 'The bridge keeps {chord} as its ending.').replaceAll('{chord}', name(event.voicingId));
      reactions.push({ kind: 'choice', target: spec.id, value: event.voicingId, text });
    }
    w = solve(spec, w, reactions);
  }
  return { world: w, reactions };
}

// ------------------------------------------------------------------------------------------------ resonance lock

function reduceLock(spec: LockSpec, world: WorldState, event: GameEvent, ctx: ConditionContext): PuzzleResult {
  const reactions: Reaction[] = [];
  if (event.type !== 'chord' || isSolved(world, spec.id) || !inEarshot(spec.earshot, ctx)) return { world, reactions };
  if (evaluate(spec.condition, event, ctx)) {
    const text = spec.openText ? spec.openText.replaceAll('{chord}', name(event.voicingId)) : `${name(event.voicingId)} ${spec.property}: ${spec.name} opens.`;
    reactions.push({ kind: 'lock-open', target: spec.id, text });
    return { world: solve(spec, world, reactions), reactions };
  }
  // Only a change played from where Lumen stands is an attempt: re-strumming the same chord, or the chord that carried
  // Lumen onto the island, leaves the lock quietly waiting.
  if (event.fromId === event.voicingId || event.fromId !== ctx.stone) return { world, reactions };
  reactions.push({ kind: 'not-yet', target: spec.id, text: `${spec.name} stays still. It opens for a chord that ${spec.property}.` });
  return { world, reactions };
}

// ------------------------------------------------------------------------------------------------ bass steps

const STRING_WORDS = ['low E', 'A', 'D', 'G', 'B', 'high E'] as const;

/** Words for where a voicing's lowest note is played, computed from its frets and fingers. */
export function bassWords(voicingId: string): string {
  const v = getVoicing(voicingId);
  const b = v ? bassNote(soundingNotes(v)) : null;
  if (!v || !b) return '';
  const where = STRING_WORDS[b.string] ?? `string ${6 - b.string}`;
  const finger = v.fingers[b.string];
  const how = b.fret === 0 ? `the open ${where} string` : `the ${where} string at fret ${b.fret}${finger ? `, under finger ${finger}` : ''}`;
  const silent = b.string > 0 ? ` Strings below it stay silent.` : '';
  return `${how}.${silent}`;
}

/** The whole shape in words ("finger 2 on the A string at fret 2; ..."), from the voicing's frets and fingers. */
export function shapeWords(voicingId: string): string {
  const v = getVoicing(voicingId);
  if (!v) return '';
  const parts: string[] = [];
  const open: string[] = [];
  const muted: string[] = [];
  v.frets.forEach((f, i) => {
    const s = STRING_WORDS[i]!;
    if (f === null) muted.push(s);
    else if (f === 0) open.push(s);
    else parts.push(`${v.fingers[i] ? `finger ${v.fingers[i]}` : 'a finger'} on the ${s} string at fret ${f}`);
  });
  if (open.length) parts.push(`${open.join(', ')} open`);
  if (muted.length) parts.push(`${muted.join(', ')} silent`);
  return parts.join('; ');
}

/** Fills a hint template: {chord}, {bass}, {bassWhere}, {shape}. */
function fillHint(text: string, voicingId: string | undefined, bass: string): string {
  const chord = voicingId ? name(voicingId) : '';
  return text
    .replaceAll('{chord}', chord)
    .replaceAll('{bass}', bass)
    .replaceAll('{bassWhere}', voicingId ? bassWords(voicingId) : '')
    .replaceAll('{shape}', voicingId ? shapeWords(voicingId) : '');
}

/** The step the stones listen for next (the last one once all have risen). */
export function nextStep(spec: BassStepsSpec, world: WorldState): number {
  return Math.min(stepsRisen(world, spec.id), spec.order.length - 1);
}

function reduceBassSteps(spec: BassStepsSpec, world: WorldState, event: GameEvent, ctx: ConditionContext): PuzzleResult {
  const reactions: Reaction[] = [];
  if ((event.type === 'request' || event.type === 'hint') && event.target === spec.id) {
    const index = isSolved(world, spec.id) ? 0 : nextStep(spec, world);
    const v = spec.voicings?.[index];
    const label = spec.labels[index] ?? '';
    if (event.type === 'request') {
      if (v) reactions.push({ kind: 'sing', target: spec.id, voicingId: v, text: `The ${label} stone hums ${name(v)}. Follow its lowest note: ${label}.` });
      return { world, reactions };
    }
    if (isSolved(world, spec.id)) return { world, reactions };
    const level = Math.min(3, hintLevel(world, spec.id) + 1);
    const w = setFlag(world, hintFlag(spec.id), level);
    if (v) reactions.push({ kind: 'sing', target: spec.id, voicingId: v, text: '' });
    const template = spec.hints?.[level - 1] ?? 'The next stone listens for {bass}: play {chord}.';
    reactions.push({ kind: 'hint', target: spec.id, level, text: fillHint(template, v, label) });
    return { world: w, reactions };
  }
  if (event.type !== 'chord' || isSolved(world, spec.id) || !inEarshot(spec.earshot, ctx)) return { world, reactions };
  const v = getVoicing(event.voicingId);
  const bass = v ? bassPcOf(v) : null;
  if (bass === null) return { world, reactions };
  const risen = stepsRisen(world, spec.id);
  const want = spec.order[risen];
  let w = world;
  const rise = (index: number): void => {
    w = setFlag(w, stepFlag(spec.id), index + 1);
    reactions.push({ kind: 'step-rise', target: spec.id, index, text: `The ${spec.labels[index] ?? ''} stone rises.` });
  };
  if (want !== undefined && bass === want) {
    rise(risen);
    if (risen + 1 >= spec.order.length) w = solve(spec, w, reactions);
  } else if (bass === spec.order[0]) {
    // Starting again from the first bass is always welcome; nothing is ever lost by a wrong note.
    if (risen > 0 && !spec.quiet) reactions.push({ kind: 'steps-reset', target: spec.id, text: 'The stones settle and the first one rises again.' });
    rise(0);
  } else if (!spec.quiet && !(spec.quietFor ?? []).includes(bass)) {
    reactions.push({
      kind: 'not-yet',
      target: spec.id,
      text: `That bass is ${preferredRootName(bass)}. The next stone listens for ${want !== undefined ? preferredRootName(want) : 'its note'}.`,
    });
  } else if (spec.quiet && risen > 0) {
    // A side path left: its stones settle without a word (the main path speaks).
    w = setFlag(w, stepFlag(spec.id), 0);
  }
  return { world: w, reactions };
}

// ------------------------------------------------------------------------------------------------ the loom

/**
 * The route Lumen walks over the Loom's stones. A crossing from stone A to stone B extends the route when A is its last
 * stone; when Lumen stepped back to an earlier stone A first, the route is cut back to A (so walking a different last
 * stone varies the ending); from the landing, or from a stone not on the route, a new route starts. Only the last
 * `max` stones are kept. Strumming the stone Lumen stands on weaves nothing.
 */
export function nextRoute(route: readonly string[], from: string | null, to: string, spec: Pick<WeaveSpec, 'stones' | 'max'>): string[] {
  if (!spec.stones.includes(to) || from === to) return [...route];
  let base: string[];
  if (from === null || !spec.stones.includes(from)) base = [];
  else {
    const at = route.lastIndexOf(from);
    base = at >= 0 ? route.slice(0, at + 1) : [from];
  }
  return [...base, to].slice(-spec.max);
}

function reduceWeave(spec: WeaveSpec, world: WorldState, event: GameEvent, ctx: ConditionContext): PuzzleResult {
  const reactions: Reaction[] = [];
  const route = weaveRoute(world, spec.id);
  if ((event.type === 'request' || event.type === 'hint') && event.target === spec.id) {
    const last = route[route.length - 1] ?? ctx.stone ?? undefined;
    if (event.type === 'request') {
      if (last) reactions.push({ kind: 'sing', target: spec.id, voicingId: last, text: `The loom hums ${name(last)}, the last thread of your song.` });
      return { world, reactions };
    }
    const level = Math.min(3, hintLevel(world, spec.id) + 1);
    const w = setFlag(world, hintFlag(spec.id), level);
    reactions.push({ kind: 'hint', target: spec.id, level, text: spec.hints[level - 1]! });
    return { world: w, reactions };
  }
  if (event.type !== 'chord' || ctx.stone === event.voicingId) return { world, reactions };
  const next = nextRoute(route, ctx.stone, event.voicingId, spec);
  if (next.join(',') === route.join(',')) return { world, reactions };
  const w = setFlag(world, routeFlag(spec.id), next.join(','));
  const names = next.map(name).join(', ');
  const text =
    next.length >= spec.min
      ? `The loom weaves ${names}. Keep this song at the signpost, or walk a different last stone to change its ending.`
      : `The loom takes a thread: ${names}. ${spec.min - next.length} more stone${spec.min - next.length === 1 ? '' : 's'} to make a song.`;
  reactions.push({ kind: 'woven', target: spec.id, route: next, text });
  return { world: w, reactions };
}

/**
 * Keeps the woven route as a song (the app saves it in the songbook first): records it as kept and solves the Loom when
 * it has at least `min` stones. Idempotent: keeping the same route twice changes nothing more.
 */
export function keepWeave(spec: WeaveSpec, world: WorldState): PuzzleResult {
  const route = weaveRoute(world, spec.id);
  const reactions: Reaction[] = [];
  if (route.length < spec.min) return { world, reactions };
  let w = setFlag(world, keptFlag(spec.id), route.join(','));
  w = solve(spec, w, reactions);
  return { world: w, reactions };
}

/** Feeds one event to one puzzle. */
export function reducePuzzle(spec: PuzzleSpec, world: WorldState, event: GameEvent, ctx: ConditionContext): PuzzleResult {
  switch (spec.kind) {
    case 'echo':
      return reduceEcho(spec, world, event, ctx);
    case 'lanterns':
      return reduceLanterns(spec, world, event, ctx);
    case 'lock':
      return reduceLock(spec, world, event, ctx);
    case 'bass-steps':
      return reduceBassSteps(spec, world, event, ctx);
    case 'weave':
      return reduceWeave(spec, world, event, ctx);
  }
}

/** Feeds one event to every puzzle in order; reactions are concatenated. */
export function reducePuzzles(specs: readonly PuzzleSpec[], world: WorldState, event: GameEvent, ctx: ConditionContext): PuzzleResult {
  let w = world;
  const reactions: Reaction[] = [];
  for (const spec of specs) {
    const r = reducePuzzle(spec, w, event, { ...ctx, world: w });
    w = r.world;
    reactions.push(...r.reactions);
  }
  return { world: w, reactions };
}
