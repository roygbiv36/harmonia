/**
 * Authored islands registered by the content agents (G2: garden, hearths, observatory; G3: stones, loom).
 *
 * Each island lives in `src/game/islands/<id>.ts` and exports an `IslandDef` (with its `PuzzleSpec`s). Register it
 * here with one line; `src/game/islands.ts` merges these over the legacy entries, so `ISLANDS[id]` returns the
 * authored definition everywhere (world, persistence, signposts, the map).
 *
 * Rules (so this file never creates an import cycle with islands.ts):
 * - island files import from '../islands' and '../puzzles/types' with `import type` only;
 * - constants an island needs (puzzle ids, flags) live in its own file;
 * - set `kind: 'authored'` so the world plays the island instead of opening its legacy discovery scene.
 */
import type { IslandDef } from '../islands';
import type { IslandId } from '../types';
import { GARDEN } from './garden';
import { HEARTHS } from './hearths';
import { OBSERVATORY } from './observatory';
import { STONES } from './stones';
import { LOOM } from './loom';

export const REGISTERED_ISLANDS: Partial<Record<IslandId, IslandDef>> = {
  garden: GARDEN,
  hearths: HEARTHS,
  observatory: OBSERVATORY,
  stones: STONES,
  loom: LOOM,
};
