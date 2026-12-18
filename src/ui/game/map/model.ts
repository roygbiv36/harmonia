/**
 * The archipelago map's model (pure): what each island shows when the world is zoomed out — its journey number, whether
 * Lumen is there, whether it is done, its sky-bridges (raised or not), its lit lanterns, the companions found there, the
 * home camp — and the chord carved on it: playing that chord on the guitar while the map is open travels there by the
 * mist (nothing is locked: every island is always reachable this way).
 */
import { getVoicing } from '../../../catalog';
import { ISLANDS, ISLAND_IDS, exitOpen, isSolved, type IslandId, type WorldState } from '../../../game';

/**
 * The travel chord carved on each island. Chosen so their pitch-class sets differ (the listener tells them apart within
 * this small candidate set), each one a chord met on or near that island.
 */
export const MAP_CHORDS: Readonly<Record<IslandId, string>> = {
  moss: 'e-open',
  arch: 'em-open',
  lantern: 'd-open',
  garden: 'am-open',
  hearths: 'g-open',
  observatory: 'c-open',
  stones: 'a-open',
  loom: 'dsus2-open',
};

/** The island a travel chord leads to, or null. */
export function islandForChord(voicingId: string | null): IslandId | null {
  if (!voicingId) return null;
  return ISLAND_IDS.find((id) => MAP_CHORDS[id] === voicingId) ?? null;
}

export interface MapIsland {
  id: IslandId;
  name: string;
  order: number | null;
  here: boolean;
  visited: boolean;
  done: boolean;
  /** Sky-bridges leaving this island: raised or still lowered. */
  sky: { id: string; to: IslandId; raised: boolean }[];
  /** Lanterns (and runes) lit on this island, of how many. */
  lanterns: { lit: number; of: number };
  /** Companions befriended on this island (creature ids). */
  companions: string[];
  /** The home camp stands here (the chord chosen as home), or null. */
  home: string | null;
  chord: string;
  chordName: string;
  /** One sentence for the screen reader: the island's state and how to travel there. */
  summary: string;
}

/** Islands with a done flag or every required puzzle solved. */
export function islandDone(world: WorldState, id: IslandId): boolean {
  if (world.flags[`done.${id}`]) return true;
  const required = ISLANDS[id].puzzles.filter((p) => !p.optional);
  return required.length > 0 && required.every((p) => isSolved(world, p.id));
}

function homeIsland(world: WorldState): IslandId | null {
  if (!world.home) return null;
  // The camp is built on Twin Hearths (G2); an unauthored Hearths still shows it there.
  return 'hearths';
}

export function mapIslands(world: WorldState): MapIsland[] {
  const home = homeIsland(world);
  return ISLAND_IDS.map((id) => {
    const def = ISLANDS[id];
    const here = world.lumen.island === id;
    const done = islandDone(world, id);
    const sky = def.exits.filter((e) => e.kind === 'sky').map((e) => ({ id: e.id, to: e.to, raised: exitOpen(world, e) }));
    let of = 0;
    let lit = 0;
    const companions: string[] = [];
    for (const p of def.puzzles) {
      if (p.kind === 'lanterns') {
        of += p.lanterns.length;
        lit += p.lanterns.filter((l) => world.lanterns.includes(l.id)).length;
      }
      if (p.kind === 'echo' && world.companions.includes(p.creature)) companions.push(p.creature);
    }
    const chord = MAP_CHORDS[id];
    const chordName = getVoicing(chord)?.displayName ?? chord;
    const raised = sky.filter((s) => s.raised).length;
    const parts = [
      here ? 'Lumen is here' : world.visited.includes(id) ? 'visited' : 'not visited yet',
      done ? 'done' : '',
      of ? `${lit} of ${of} lanterns lit` : '',
      sky.length ? (raised ? `sky-bridge onward raised` : 'sky-bridge onward still lowered (the mist path is always open)') : '',
      companions.length ? `${companions.length} companion${companions.length === 1 ? '' : 's'} found here` : '',
      home === id ? `home camp (${getVoicing(world.home!)?.displayName ?? ''})` : '',
    ].filter(Boolean);
    const travel = here ? '' : ` Play ${chordName}, or tap, to travel there by the mist.`;
    return {
      id,
      name: def.name,
      order: def.order,
      here,
      visited: world.visited.includes(id),
      done,
      sky,
      lanterns: { lit, of },
      companions,
      home: home === id ? world.home : null,
      chord,
      chordName,
      summary: `${def.order ? `${def.order}. ` : ''}${def.name.replace(/^The /, '')}: ${parts.join('; ')}.${travel}`,
    };
  });
}
