/**
 * World persistence helpers (ADR 0017): validation of the stored record (never trusted on read) and the migration that
 * builds a first world from progress made before the game existed (lesson completions become island flags).
 */
import { getVoicing } from '../catalog';
import { bridgeKey } from './bridges';
import { ARCH_BRIDGE_FLAG, ARCH_HUMMER_ID, ARCH_RUNES_ID, ISLANDS, ISLAND_IDS, LANTERN_SET_ID, islandForLesson } from './islands';
import { applyEffects, solvedFlag } from './puzzles/engine';
import type { Effect } from './puzzles/types';
import { createWorld } from './world';
import type { FlagValue, IslandId, LumenPlace, Point, WorldState } from './types';

/** Flag set when an island's discovery has been completed (by the old discovery scene or in the world). */
export const doneFlag = (islandId: IslandId): string => `done.${islandId}`;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isIsland = (x: unknown): x is IslandId => typeof x === 'string' && (ISLAND_IDS as readonly string[]).includes(x);
const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);

function validPlace(raw: unknown, discovered: Record<string, Point>): LumenPlace | null {
  if (!isObj(raw) || !isIsland(raw.island)) return null;
  const def = ISLANDS[raw.island];
  const stone = raw.stone;
  if (stone === null) return def.landing.stone === null || def.kind === 'legacy' ? { island: raw.island, stone: null } : null;
  if (typeof stone !== 'string' || !getVoicing(stone)) return null;
  if (def.kind === 'hub') return discovered[stone] ? { island: 'moss', stone } : null;
  if (def.kind === 'authored') return def.stones.some((s) => s.id === stone) ? { island: raw.island, stone } : null;
  return null;
}

/**
 * A stored world record, validated. Unknown fields are dropped, unknown stones and islands are ignored, and a record
 * that cannot be trusted at all returns null (the caller then migrates from progress instead).
 */
export function sanitizeWorld(raw: unknown): WorldState | null {
  if (!isObj(raw) || raw.version !== 1) return null;
  const base = createWorld({ introDone: raw.introDone === true });
  const discovered: Record<string, Point> = {};
  if (isObj(raw.discovered)) {
    for (const [id, p] of Object.entries(raw.discovered)) {
      if (getVoicing(id) && isObj(p) && Number.isFinite(p.x) && Number.isFinite(p.y)) discovered[id] = { x: Number(p.x), y: Number(p.y) };
    }
  }
  if (Object.keys(discovered).length === 0) Object.assign(discovered, base.discovered);
  const flags: Record<string, FlagValue> = {};
  if (isObj(raw.flags)) {
    for (const [k, v] of Object.entries(raw.flags)) {
      if (typeof v === 'boolean' || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) flags[k] = v;
    }
  }
  const lumen = validPlace(raw.lumen, discovered) ?? base.lumen;
  const hubStone = typeof raw.hubStone === 'string' && discovered[raw.hubStone] ? raw.hubStone : (Object.keys(discovered)[0] ?? base.hubStone);
  return {
    version: 1,
    lumen,
    hubStone,
    flags,
    companions: [...new Set(strings(raw.companions))],
    lanterns: [...new Set(strings(raw.lanterns))],
    home: typeof raw.home === 'string' && getVoicing(raw.home) ? raw.home : null,
    discovered,
    visitedStones: [...new Set(strings(raw.visitedStones))],
    built: [...new Set(strings(raw.built))],
    visited: [...new Set(strings(raw.visited).filter(isIsland))],
    introDone: raw.introDone === true,
  };
}

export interface LegacyProgress {
  exercises: readonly { exerciseId: string; completedAt: string | null }[];
  /** settings.onboardingDone: the learner had already finished or skipped the first-run storyboard. */
  onboardingDone: boolean;
}

/**
 * The first world for a learner who used Harmonia before the game (or a fresh one): completed discoveries become island
 * flags, so nothing they did is lost. Saved phrases are untouched (they live in their own store).
 * - The first discovery (open strings, then Em) lights the arch runes and builds its first bridge.
 * - The second (Dsus2 / D / Dsus4) lights the three lanterns and marks the puzzle solved. The old scene did not record
 *   which ending was chosen, so no ending is invented: the learner can choose it by playing.
 * - Every completed discovery sets `done.<island>`.
 * Returning learners (onboardingDone) start in Moss Hollow, as they used to start in free exploration.
 */
export function seedWorld(progress: LegacyProgress): WorldState {
  let w = createWorld({ introDone: progress.onboardingDone });
  const completed = new Set(progress.exercises.filter((e) => e.completedAt !== null).map((e) => e.exerciseId));
  const flags: Record<string, FlagValue> = { ...w.flags };
  const lanterns = [...w.lanterns];
  const built = [...w.built];
  const visited = new Set<IslandId>(w.visited);
  for (const lessonId of completed) {
    const islandId = islandForLesson(lessonId);
    if (!islandId) continue;
    flags[doneFlag(islandId)] = true;
    visited.add(islandId);
  }
  if (completed.has('d1-first-sound')) {
    for (let i = 0; i < 6; i += 1) lanterns.push(`rune-${i}`);
    flags[solvedFlag(ARCH_RUNES_ID)] = true;
    flags['arch.awake'] = true;
    flags[ARCH_BRIDGE_FLAG] = true;
    built.push(bridgeKey('arch', null, 'em-open'));
  }
  if (completed.has('d2-one-finger')) {
    lanterns.push('lantern-dsus2', 'lantern-d', 'lantern-dsus4');
    flags[solvedFlag(LANTERN_SET_ID)] = true;
    flags['lantern.skybridge'] = true;
  }
  // Islands authored after G1 (registered in islands/registry.ts): a completed discovery solves the island's required
  // puzzles and applies their effects (raised sky-bridges, done flags). Optional side paths stay to be found.
  const effects: Effect[] = [];
  for (const lessonId of completed) {
    const islandId = islandForLesson(lessonId);
    if (!islandId || islandId === 'arch' || islandId === 'lantern' || ISLANDS[islandId].kind !== 'authored') continue;
    for (const p of ISLANDS[islandId].puzzles) {
      if (p.optional) continue;
      flags[solvedFlag(p.id)] = true;
      effects.push(...p.onSolve);
    }
  }
  w = { ...w, flags, lanterns: [...new Set(lanterns)], built: [...new Set(built)], visited: [...visited] };
  return applyEffects(w, effects);
}

/** The ids of the puzzles a world has solved (for the map and the Where-am-I panel). */
export function solvedPuzzles(world: WorldState): string[] {
  const authored = ISLAND_IDS.flatMap((id) => (id === 'arch' || id === 'lantern' ? [] : ISLANDS[id].puzzles.map((p) => p.id)));
  return [ARCH_RUNES_ID, ARCH_HUMMER_ID, LANTERN_SET_ID, ...authored].filter((id) => world.flags[solvedFlag(id)] === true);
}
