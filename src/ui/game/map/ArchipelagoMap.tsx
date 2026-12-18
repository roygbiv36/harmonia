import type { CSSProperties } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useApp } from '../../../app';
import type { GameMove } from '../../../app/types';
import { getVoicing } from '../../../catalog';
import type { Handedness } from '../../../persistence/types';
import {
  HEARD_CROSS_MIN_MARGIN,
  ISLANDS,
  ISLAND_IDS,
  createGestureDetector,
  type IslandId,
  type LumenPlace,
  type WorldState,
} from '../../../game';
import { cx } from '../../components';
import { MiniFingering } from '../MiniFingering';
import { skyArc, standPos } from '../geometry';
import { MAP_CHORDS, islandForChord, mapIslands } from './model';

/** How long the map stays open by itself while Lumen crosses a sky-bridge (the walk takes 900 ms, then a breath). */
export const SKY_MAP_MS = 1700;

/**
 * True while Lumen is on a sky-bridge (GAME-DESIGN §9: the map zooms out automatically during sky travel), from the move
 * until shortly after it lands. A sky move already in state when the scene mounts does not reopen it.
 */
export function useSkyTravelMap(move: GameMove | null): boolean {
  const seq = move?.via === 'sky' ? move.seq : null;
  const first = useRef(seq);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (seq === null || seq === first.current) return undefined;
    setOn(true);
    const t = setTimeout(() => setOn(false), SKY_MAP_MS);
    return () => clearTimeout(t);
  }, [seq]);
  return on;
}

export interface MapGuitarOptions {
  open: boolean;
  onTravel: (island: IslandId) => void;
  onClose: () => void;
  /** Words for the screen reader and the map's caption (help, uncertain strums). */
  onWords: (text: string) => void;
}

/** The double-plucked string that closes the map (B, as on the songbook's back board). */
export const MAP_CLOSE_STRING = 4;

/**
 * Guitar travel on the map: while it is open the listener expects only the eight travel chords (the world does not move
 * Lumen meanwhile), a clear identification of one of them travels there, B plucked twice closes the map, high E twice
 * explains, low E twice repeats the choices. Uncertain strums never travel.
 */
export function useMapGuitar({ open, onTravel, onClose, onWords }: MapGuitarOptions): void {
  const { actions } = useApp();
  const ref = useRef({ onTravel, onClose, onWords });
  ref.current = { onTravel, onClose, onWords };
  const detector = useMemo(() => createGestureDetector(), []);
  useEffect(() => {
    if (!open) return undefined;
    detector.reset();
    actions.setListenFocus({ expectation: null, candidates: ISLAND_IDS.map((id) => MAP_CHORDS[id]) });
    const off = actions.subscribeListen((e) => {
      if (e.type === 'chord') {
        if (e.kind !== 'strum') return;
        detector.strum(e.time);
        const id =
          e.identified && e.identified.best !== 'unknown' && e.identified.margin >= HEARD_CROSS_MIN_MARGIN
            ? e.identified.best
            : e.verdict === 'match'
              ? e.expectedId
              : null;
        const island = islandForChord(id);
        if (island) ref.current.onTravel(island);
        else ref.current.onWords('Lumen tilts its head: strum again. Each island shows the chord that travels there.');
        return;
      }
      if (e.type !== 'note') return;
      const g = detector.note(e.midi, e.time);
      if (!g) return;
      if (g.kind === 'choose' && g.string === MAP_CLOSE_STRING) ref.current.onClose();
      else if (g.kind === 'help' || g.kind === 'hear') {
        ref.current.onWords('Play the chord carved on an island to travel there by the mist. Pluck the B string twice to return to Lumen.');
      }
    });
    return () => {
      off();
      actions.setListenFocus(null);
    };
  }, [open, actions, detector]);
}

/** Small icons on a map label (decorative; the label's name says the same). */
function Pips({ lit, of }: { lit: number; of: number }): ReactElement | null {
  if (!of) return null;
  return (
    <span aria-hidden="true" className="flex items-center gap-[2px]">
      {Array.from({ length: Math.min(of, 6) }, (_, i) => (
        <span key={i} className={cx('size-[6px] rounded-full', i < lit ? 'bg-amber-bright shadow-[0_0_4px_#f3d595]' : 'border border-[#7a4f22]/70')} />
      ))}
    </span>
  );
}

export interface MapMarkersProps {
  world: WorldState;
  live: boolean;
  handedness: Handedness;
  onTravel: (island: IslandId) => void;
  /** Hide the travel chords (the map is passing by on a sky-bridge). */
  passing?: boolean;
}

/**
 * The archipelago map's labels, drawn over the zoomed-out world: one parchment tag per island (journey number and name,
 * lanterns lit, companions, the home camp, and the chord carved on it — play it to travel there), the sky-bridges not yet
 * raised as faint dotted arcs, and Lumen's island ringed in amber. Semantically it is a list of islands, in journey order,
 * each a button whose name says its state and how to travel (the map's list equivalent).
 */
/** A marker's visible title ("7. Loom"), which its summary starts with. */
function mapTitle(m: { order?: number | null; name: string }): string {
  return `${m.order ? `${m.order}. ` : ''}${m.name.replace(/^The /, '')}`;
}

export function MapMarkers({ world, live, handedness, onTravel, passing = false }: MapMarkersProps): ReactElement {
  const islands = useMemo(() => mapIslands(world), [world]);
  // Cards hang inward from the archipelago's edges, so on a phone the outermost ones stay on screen.
  const xs = islands.map((m) => ISLANDS[m.id].center.x);
  const minX = Math.min(...xs);
  const spanX = Math.max(...xs) - minX || 1;
  // The northernmost island's card sits on it (higher than the others), clear of its two neighbours' cards.
  const minY = Math.min(...islands.map((m) => ISLANDS[m.id].center.y));
  const lowered = islands.flatMap((m) =>
    m.sky
      .filter((s) => !s.raised)
      .map((s) => {
        const exit = ISLANDS[m.id].exits.find((e) => e.id === s.id)!;
        const from: LumenPlace = { island: m.id, stone: exit.from };
        const dest = ISLANDS[s.to];
        const b = dest.kind === 'authored' && exit.landing ? standPos(world, { island: s.to, stone: exit.landing }) : dest.center;
        return { id: s.id, d: skyArc(standPos(world, from), b) };
      }),
  );
  return (
    <>
      <svg aria-hidden="true" className="pointer-events-none absolute overflow-visible" style={{ left: 0, top: 0, width: 1, height: 1 }} data-testid="map-lowered">
        {lowered.map((l) => (
          <path key={l.id} d={l.d} fill="none" stroke="#ede6d6" strokeOpacity={0.28} strokeWidth={6} strokeDasharray="2 22" strokeLinecap="round" data-lowered={l.id} />
        ))}
      </svg>
      <nav aria-label="Archipelago map" data-testid="archipelago-map">
        <ul className="contents">
          {islands.map((m) => {
            const def = ISLANDS[m.id];
            const v = getVoicing(m.chord);
            return (
              <li key={m.id} className="contents">
                <div
                  className="absolute"
                  style={(() => {
                    const f = (def.center.x - minX) / spanX;
                    const hang = f < 0.15 ? 14 : f > 0.85 ? 86 : 50;
                    return {
                      left: def.center.x,
                      top: def.center.y + (def.center.y === minY ? -10 : 110),
                      transform: `translate(-${hang}%, -50%) scale(var(--inv))`,
                      transformOrigin: `${hang}% 50%`,
                      zIndex: m.here ? 6 : 5,
                    } as CSSProperties;
                  })()}
                >
                  <button
                    type="button"
                    aria-current={m.here ? 'location' : undefined}
                    className={cx(
                      'relative flex min-h-11 max-w-[6.75rem] flex-col items-center gap-0.5 rounded-lg border px-1.5 py-1 text-center leading-tight sm:max-w-[10rem] sm:px-2',
                      'bg-[linear-gradient(180deg,#f6ead0,#e8d6b0)] text-night shadow-[0_3px_10px_rgb(7_13_24/0.65)] hover:brightness-105',
                      m.here ? 'border-amber ring-2 ring-amber-bright/80 ring-offset-2 ring-offset-night' : 'border-[#7a4f22]/60',
                    )}
                    onClick={() => onTravel(m.id)}
                    data-island={m.id}
                    data-done={m.done}
                    data-chord={m.chord}
                  >
                    {m.here ? (
                      <span aria-hidden="true" className="absolute -top-3 rounded-full bg-amber px-1.5 whitespace-nowrap text-[11px] font-semibold text-night shadow">
                        Lumen is here
                      </span>
                    ) : null}
                    {/* The button's name is its visible title plus the rest of the summary for screen readers. */}
                    <span className="font-display text-[13px] font-bold sm:text-[15px]">
                      {mapTitle(m)}
                      <span className="sr-only">{m.summary.slice(mapTitle(m).length)}</span>
                      {m.done ? (
                        <span aria-hidden="true" className="ml-1 text-[#7a4f22]">
                          ✓
                        </span>
                      ) : null}
                    </span>
                    <span aria-hidden="true" className="flex items-center gap-1.5 text-[11px] text-[#4a3520] sm:text-[12px]">
                      {!m.here && m.visited && !m.done ? <span>visited</span> : null}
                      <Pips lit={m.lanterns.lit} of={m.lanterns.of} />
                      {m.sky.length ? <span title="sky-bridge">{m.sky.some((s) => s.raised) ? '⌒' : '⋯'}</span> : null}
                      {m.companions.length ? <span>●{m.companions.length > 1 ? m.companions.length : ''}</span> : null}
                      {m.home ? <span>⌂</span> : null}
                    </span>
                    {!m.here && !passing && v ? (
                      <span aria-hidden="true" className="flex items-center gap-1 rounded-md bg-night/85 py-0.5 pr-1.5 pl-1 text-[12px] font-semibold whitespace-nowrap text-amber-bright">
                        <MiniFingering voicing={v} handedness={handedness} className="w-5" />
                        {live ? `play ${m.chordName}` : m.chordName}
                      </span>
                    ) : null}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}

/** The B-string board that closes the map (shown while listening), as a caption for the HUD. */
export function mapCaption(live: boolean): string {
  return live
    ? 'Play an island’s chord to travel there by the mist. Pluck the B string twice to return to Lumen.'
    : 'Tap an island to travel there by the mist. Every island is always open.';
}
