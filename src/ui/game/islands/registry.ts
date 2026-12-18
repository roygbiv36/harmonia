/**
 * In-world mechanism renderers for authored islands (G2: garden, hearths, observatory; G3: stones, loom).
 *
 * Each island's renderer lives in `src/ui/game/islands/<id>/` and default-exports (or exports) an `IslandMechanisms`
 * component; register it here with one line. GameWorld renders the registered component inside the world layer
 * (world coordinates, alongside the stones) whenever Lumen is on that island.
 *
 * Conventions for a renderer:
 * - position controls with `<WorldAnchor at={toWorld(world.lumen.island, p)}>` (counter-scaled, 44 px targets);
 * - change the world only through `run(command)`; sound and persistence happen in the controller;
 * - every control is a real button with a full-sentence accessible name, and has a guitar equivalent
 *   (GAME-DESIGN §9) through the island's PuzzleSpecs, not through the renderer;
 * - skip animation when `reducedMotion` is true.
 */
import type { ComponentType } from 'react';
import type { GameTransient } from '../../../app/types';
import type { GameCommand, IslandId, WorldState } from '../../../game';
import { GardenMechanisms } from './garden/GardenMechanisms';
import { GardenScenery } from './garden/GardenScenery';
import { HearthsMechanisms } from './hearths/HearthsMechanisms';
import { HearthsScenery } from './hearths/HearthsScenery';
import { ObservatoryMechanisms } from './observatory/ObservatoryMechanisms';
import { ObservatoryScenery } from './observatory/ObservatoryScenery';
import { LoomArt } from './loom/LoomArt';
import { LoomMechanisms } from './loom/LoomMechanisms';
import { StonesArt } from './stones/StonesArt';
import { StonesMechanisms } from './stones/StonesMechanisms';

export interface IslandMechanismsProps {
  /** The persisted world (Lumen's place, lit lanterns, solved puzzles, flags). */
  world: WorldState;
  /** Transient game state: the aimed stone, reactions, the current move. */
  game: GameTransient;
  /** Apply a world command (aim, cross, strum, note, ask, …) exactly as touch, keys and listening do. */
  run: (command: GameCommand) => void;
  /** True while listening to the guitar is live. */
  live: boolean;
  reducedMotion: boolean;
}

export type IslandMechanisms = ComponentType<IslandMechanismsProps>;

/**
 * G2: an island's static scenery, drawn inside WorldArt's SVG (world coordinates, decorative, aria-hidden) whether or
 * not Lumen is there, so the island looks the same from afar and on the map: its landmass, landmark and the persistent
 * results of play (an open gate, a camp, an open dome). An island with scenery no longer shows its legacy atlas
 * painting. Interactive controls belong in its IslandMechanisms.
 */
export interface IslandSceneryProps {
  world: WorldState;
  /** A creature or mechanism singing right now (its id), or null. */
  singing: string | null;
}

export type IslandScenery = ComponentType<IslandSceneryProps>;

export const ISLAND_SCENERY: Partial<Record<IslandId, IslandScenery>> = {
  garden: GardenScenery,
  hearths: HearthsScenery,
  observatory: ObservatoryScenery,
  stones: StonesArt,
  loom: LoomArt,
};

export const ISLAND_MECHANISMS: Partial<Record<IslandId, IslandMechanisms>> = {
  garden: GardenMechanisms,
  hearths: HearthsMechanisms,
  observatory: ObservatoryMechanisms,
  stones: StonesMechanisms,
  loom: LoomMechanisms,
};
