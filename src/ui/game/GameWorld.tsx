import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import type { Voicing } from '../../domain';
import { layoutSettings, reactionWords, useApp } from '../../app';
import { getVoicing } from '../../catalog';
import { STANDARD_TUNING } from '../../domain';
import {
  HUMMER_CREATURE,
  exitOpen,
  ISLANDS,
  ISLAND_IDS,
  LANTERN_ENDING_FLAG,
  LANTERN_SET_ID,
  OPEN_STRINGS,
  allLit,
  commandForKey,
  commandForStoneTap,
  commandForStringTap,
  commandForSwipe,
  currentTarget,
  describeWorld,
  encodeBridge,
  fingerCountWords,
  plankWords,
  hintLevel,
  isFriend,
  isLit,
  isSolved,
  placePos,
  puzzleById,
  reachable,
  signposts,
  signpostsListen,
  stonesOn,
  STRING_GLYPH,
  toWorld,
  type SignOption,
  type GameCommand,
  type InputContext,
  type Point,
  type ThingView,
  type WorldState,
} from '../../game';
import { cx } from '../components';
import { isPlaybackActive } from '../shell/playback';
import { BRASS_BUTTON, GLASS_PANEL as SCENE_GLASS, GLYPH_BUTTON, QUIET_BUTTON } from '../world/classes';
import { Glyph } from '../world/Glyph';
import { SIDEWAYS_QUERY, WIDE_QUERY, useMediaQuery } from '../world/hooks';
import { Instrument } from '../world/Instrument';
import { ListeningBeta } from '../world/listen/ListenControls';
import { alsoHeardAs } from '../world/model/harmony';
import { MomentChip, SceneNotices } from '../world/overlays/Notices';
import { PaperGrain } from '../world/SceneBackdrop';
import type { MapDestination } from '../shell/ShellContext';
import { WherePanel } from './WherePanel';
import type { Interest } from './camera';
import { KIT, WorldArt, hummerPerch, lanternPost, runePos } from './WorldArt';
import { LANTERN_POST_GLASS } from './kitAnchors.generated';
import { PauseMenu } from './PauseMenu';
import { MapMarkers, mapCaption, useMapGuitar, useSkyTravelMap } from './map';
import { Songbook } from './songbook';
import { keptRoute, type IslandId } from '../../game';
import { LOOM_WEAVE_ID, songId } from '../../game/islands/loom';
import { WorldAnchor } from './WorldAnchor';
import { ISLAND_MECHANISMS } from './islands/registry';
import { WorldView, type WorldViewHandle } from './WorldView';
import { MiniFingering } from './MiniFingering';
import { useShell } from '../shell/ShellContext';

export interface GameWorldProps {
  destinations: MapDestination[];
  onOpenSettings: () => void;
}

const STRING_WORDS = ['low E', 'A', 'D', 'G', 'B', 'high E'] as const;

/**
 * Glass panels over the moving world, without the backdrop blur: a blur under the HUD re-renders on every camera frame
 * (measured on a 4× throttled Pixel 7 profile, docs/game/G1-PERFORMANCE.md). A denser fill keeps the contrast.
 */
const GLASS_PANEL = SCENE_GLASS.replace('backdrop-blur-sm', '').replace('bg-night/85', 'bg-night/90');

/** True for `ms` after `key` changes (a one-shot visual). */
function useRecent(key: number | null, ms: number): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (key === null || key === 0) return undefined;
    setOn(true);
    const t = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return on;
}

const Anchor = WorldAnchor;

/** What the world invites the learner to do next (first run and the two authored islands). */
export function invitationFor(world: WorldState, live: boolean, touch: boolean, signs: readonly SignOption[] = []): string | null {
  const { island, stone } = world.lumen;
  const sky = signs.find((o) => o.kind === 'sky');
  const runes = [0, 1, 2, 3, 4, 5].filter((i) => isLit(world, `rune-${i}`)).length;
  if (island === 'arch') {
    if (stone === null) {
      if (runes < 6) {
        if (live) return 'Pluck each open string, or strum all six.';
        if (touch) return 'Touch each string below, or swipe across all six.';
        return 'Strum your guitar.';
      }
      return live ? 'The runes are awake. Play Em to raise the first bridge: its shape is on the stone.' : 'The runes are awake. Tap the Em stone, then Go.';
    }
    if (!isFriend(world, HUMMER_CREATURE)) {
      if (!world.flags['arch-hummer.sung']) {
        return live ? 'Something sleeps by the high stone. Pluck the low E string twice to hear it sing.' : 'Something sleeps by the high stone. Tap the Hummer to hear it sing.';
      }
      return live
        ? 'Answer the Hummer: play what it sings. Low E twice: hear it again. High E twice: Lumen helps.'
        : 'Answer the Hummer: find the stone that sounds like its song.';
    }
    if (!world.visited.includes('lantern')) {
      return live ? 'The Hummer follows you. A sky-bridge has risen from Em7. Play D, the chord on its far end, to cross.' : 'The Hummer follows you. A sky-bridge has risen from Em7.';
    }
    return null;
  }
  if (island === 'lantern') {
    const spec = puzzleById(LANTERN_SET_ID);
    if (spec && spec.kind === 'lanterns' && !allLit(spec, world)) {
      return live ? 'Light the three lanterns: play D, Dsus2 and Dsus4. Each shape is on its stone.' : 'Light the three lanterns: play D, Dsus2 and Dsus4.';
    }
    if (!isSolved(world, LANTERN_SET_ID)) return 'Which ending does the bridge keep? Play Dsus2 or Dsus4.';
  }
  // G2: an authored island's own invitation (IslandDef.invitation).
  const own = ISLANDS[island].invitation?.(world, live);
  if (own) return own;
  if (live && sky) {
    const chord = sky.chord ? getVoicing(sky.chord)?.displayName : undefined;
    return `${sky.label} has risen.${chord ? ` Play ${chord}, the chord on its far end, to cross,` : ''} or pluck the ${STRING_GLYPH[sky.string]} string twice.`;
  }
  // G2: a raised sky-bridge from here to an island that is a place in the world: play its far bridgehead to cross.
  const out = ISLANDS[island].exits.find((e) => e.kind === 'sky' && e.from === stone && ISLANDS[e.to].kind === 'authored' && exitOpen(world, e));
  if (out) {
    const far = getVoicing(out.landing ?? ISLANDS[out.to].landing.stone ?? '')?.displayName;
    return live && far ? `${out.label} has risen. Play ${far}, the chord on its far end, to cross.` : `${out.label} has risen.`;
  }
  return null;
}

/**
 * The game world (G1, ADR 0017): one continuous diorama played with the guitar. Lumen stands on the current chord's
 * stone; ghost bridges lead to the neighbors (planks = moving fingers, beads = kept notes); playing a neighbor — heard,
 * touched or keyed — builds the bridge and Lumen walks it. The instrument is docked as the controller. Nothing sounds on
 * mount; the first touch turns sound on inside that gesture. Every thing in the world is also a button and a line in
 * "Where am I".
 */
export function GameWorld({ destinations, onOpenSettings }: GameWorldProps): ReactElement {
  const { state, actions } = useApp();
  const sideways = useMediaQuery(SIDEWAYS_QUERY);
  const wide = useMediaQuery(WIDE_QUERY) && !sideways;
  const world = state.world;
  const game = state.game;
  const here = world.lumen;
  const settings = useMemo(() => layoutSettings(state.settings), [state.settings]);
  const reach = useMemo(() => reachable(world, settings), [world, settings]);
  const current = here.stone ? (getVoicing(here.stone) ?? null) : null;
  const shown = current ?? OPEN_STRINGS;
  const aimed = game.aim ? (getVoicing(game.aim) ?? null) : null;
  const island = ISLANDS[here.island];
  const [mapOpen, setMapOpen] = useState(false);
  // G3: the archipelago map also opens by itself while Lumen crosses a sky-bridge; the songbook opens from the menu or
  // the Loom's signpost (D twice).
  const skyMap = useSkyTravelMap(game.move);
  const showMap = mapOpen || skyMap;
  const [songbook, setSongbook] = useState<{ open: boolean; song: string | null }>({ open: false, song: null });
  const [mapWords, setMapWords] = useState('');
  const [whereOpen, setWhereOpen] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // The full neck on screen: opened by the player, or by playing on screen (touch mode); otherwise a compact controller.
  const [neckChoice, setNeckChoice] = useState<boolean | null>(null);
  const viewHandle = useRef<WorldViewHandle | null>(null);
  const listening = state.listening;
  const live = listening.status === 'live';
  const touchMode = onScreen || listening.status === 'denied' || listening.status === 'unavailable';
  const neckOpen = neckChoice ?? touchMode;
  const audio = state.audio.status;
  const audioReady = audio === 'ready' || audio === 'playing';
  const unsupported = audio === 'unsupported';
  const sounding = state.playing.kind !== 'none' || state.audio.playing;
  const progressionActive = state.playing.kind === 'progression' || state.audio.paused;
  const firstRun = !world.introDone && here.island === 'arch';
  const shell = useShell();
  // Guitar-only play (GAME-DESIGN §9): signposts carved with string glyphs, chosen by double-plucking that string.
  const signs = useMemo(() => signposts(world, { tuner: live && listening.tunerOffer }), [world, live, listening.tunerOffer]);
  const signsListen = live && signpostsListen(world);
  const previous = game.trail[game.trail.length - 1] ?? null;
  const micBlocked = listening.status === 'denied' || listening.status === 'unavailable';
  // One unavoidable tap a session (browsers need a gesture for the microphone and for sound), then the guitar plays.
  const gate = !live && !onScreen && !micBlocked && (firstRun || state.settings.listening);
  const sessionStart = useRef(-Infinity);
  const startSession = useCallback(() => {
    const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (t - sessionStart.current < 2000) return; // one tap, one start (a key press also clicks a focused button)
    sessionStart.current = t;
    if (state.audio.status === 'locked') void actions.enableSound({ announce: false });
    void actions.startListening();
  }, [actions, state.audio.status]);
  useEffect(() => {
    if (!gate) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Tab' || e.key === 'Shift' || e.key === 'Escape' || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('[data-gate-exempt], header, [role="dialog"], input, textarea, select')) return;
      startSession();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [gate, startSession]);
  const onGateTap = (e: React.MouseEvent): void => {
    const t = e.target as HTMLElement | null;
    if (t?.closest?.('[data-gate-exempt], header, [role="dialog"]')) return; // (the pause menu is a portal of this tree)
    startSession();
  };
  const gestureSeq = game.gesture?.seq ?? 0;
  useEffect(() => {
    if (game.gesture?.sign === 'tuner') shell.openTuner?.();
    if (game.gesture?.sign === 'map') setMapOpen(true);
    if (game.gesture?.sign === 'songbook') {
      const kept = keptRoute(world, LOOM_WEAVE_ID);
      setMapOpen(false);
      setSongbook({ open: true, song: kept.length ? songId(kept) : null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gestureSeq]);
  const gestureNow = useRecent(game.gesture ? gestureSeq : null, 1800);

  const ctx: InputContext = useMemo(
    () => ({
      current: here.stone,
      aimed: game.aim,
      reachable: reach.map((r) => ({ stone: r.stone, pos: r.pos })),
      lumenPos: placePos(world, here),
    }),
    [here, game.aim, reach, world],
  );

  const run = useCallback((c: GameCommand) => void actions.worldCommand(c), [actions]);
  // An authored island's own mechanisms (src/ui/game/islands/registry.ts), drawn in the world layer.
  const Mechanisms = ISLAND_MECHANISMS[world.lumen.island] ?? null;
  const unlockFirst = useCallback(
    (unlock: boolean) => {
      if (unlock) void actions.enableSound({ announce: false });
    },
    [actions],
  );

  // ------------------------------------------------------------------ keyboard (docs/game/GAME-DESIGN.md §3)
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const mapRef = useRef(mapOpen);
  mapRef.current = mapOpen;
  const whereRef = useRef(whereOpen);
  whereRef.current = whereOpen;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [data-keys="own"]')) return;
      const onButton = Boolean(t?.closest?.('button, a, summary'));
      if (onButton && (e.key === 'Enter' || e.key === ' ')) return; // the focused button acts
      const key = e.key;
      if (key === 'Escape') {
        if (whereRef.current) {
          e.preventDefault();
          setWhereOpen(false);
          return;
        }
        if (mapRef.current) {
          e.preventDefault();
          setMapOpen(false);
          return;
        }
        if (!ctxRef.current.aimed) {
          e.preventDefault();
          setMenuOpen(true);
          return;
        }
      }
      if (e.shiftKey && key.startsWith('Arrow')) {
        e.preventDefault();
        const d = 60;
        viewHandle.current?.pan(key === 'ArrowLeft' ? -d : key === 'ArrowRight' ? d : 0, key === 'ArrowUp' ? -d : key === 'ArrowDown' ? d : 0);
        return;
      }
      if (mapRef.current && key.startsWith('Arrow')) return;
      const c = commandForKey({ key, shiftKey: e.shiftKey }, ctxRef.current);
      if (c.kind === 'none') return;
      e.preventDefault();
      if (c.kind === 'map') setMapOpen((m) => !m);
      else if (c.kind === 'where') setWhereOpen((w) => !w);
      else run(c);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [run]);

  // ------------------------------------------------------------------ reactions (one-shot visuals)
  const reactions = game.reactions;
  const singing = useMemo(() => {
    const s = reactions?.list.find((r) => r.kind === 'sing');
    return s ? s.target : null;
  }, [reactions]);
  const singNow = useRecent(singing ? (reactions?.seq ?? null) : null, 2400);
  const caption = useMemo(() => (reactions ? reactionWords(reactions.list) : ''), [reactions]);
  const captionNow = useRecent(caption ? (reactions?.seq ?? null) : null, 5200);
  const tiltNow = useRecent(game.tilt, 2400);

  // ------------------------------------------------------------------ the world's words
  const model = useMemo(() => describeWorld(world, reach, game.aim), [world, reach, game.aim]);
  const invitation = invitationFor(world, live, touchMode, signs);
  const description = `${model.place}. ${reach.length ? `${reach.length} stone${reach.length === 1 ? '' : 's'} in reach.` : ''}`;

  const onThing = (t: ThingView): void => {
    if (t.kind === 'creature') void actions.worldAsk(t.id);
    else if (t.kind === 'lantern') void actions.worldAsk(t.id);
    else if (t.kind === 'rune') {
      const i = Number(t.id.replace('rune-', ''));
      const midi = STANDARD_TUNING.openMidi[i];
      if (midi !== undefined) run({ kind: 'note', midi, string: i, source: 'touch' });
    } else if (t.kind === 'mist' || t.kind === 'sky-bridge') void actions.worldTravel(t.id);
  };

  // The HUD's footprint at the top and bottom of the view, so the camera frames the world between them.
  const hudTopRef = useRef<HTMLDivElement>(null);
  const hudBottomRef = useRef<HTMLDivElement>(null);
  const [hudPad, setHudPad] = useState<{ top: number; bottom: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const els = [hudTopRef.current, hudBottomRef.current].filter((e): e is HTMLDivElement => e !== null);
    if (els.length === 0 || typeof ResizeObserver === 'undefined') return undefined;
    const measure = (): void => {
      const top = (hudTopRef.current?.offsetHeight ?? 0) + 20;
      const bottom = (hudBottomRef.current?.offsetHeight ?? 0) + 20;
      setHudPad((p) => (p && Math.abs(p.top - top) < 4 && Math.abs(p.bottom - bottom) < 4 ? p : { top, bottom }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    for (const e of els) ro.observe(e);
    return () => ro.disconnect();
  }, []);


  // ------------------------------------------------------------------ world overlay (buttons in world coordinates)
  const reachIds = new Set(reach.map((r) => r.stone));
  const stoneButtons = useMemo(() => {
    const list = stonesOn(world, here.island).filter((s) => s.id === here.stone || reachIds.has(s.id));
    // Sky-bridge destinations live on another island.
    for (const r of reach) if (r.island !== here.island) list.push({ id: r.stone, island: r.island, pos: r.pos, islet: null, stone: 'a' });
    // The stone Lumen came from is always reachable: playing it (or tapping it) steps back.
    if (previous?.stone && previous.stone !== here.stone && !reachIds.has(previous.stone)) {
      const at = stonesOn(world, previous.island).find((x) => x.id === previous.stone);
      if (at) list.push(at);
    }
    // Lumen's stone first, then the reachable ones in their ranked order.
    const order = (id: string) => (id === here.stone ? -1 : reach.findIndex((r) => r.stone === id));
    return list.sort((a, b) => order(a.id) - order(b.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, here, reach, previous]);
  const farStones = useMemo(
    () =>
      ISLAND_IDS.flatMap((id) => stonesOn(world, id)).filter(
        (s) => !(s.island === here.island && (s.id === here.stone || reachIds.has(s.id))) && !(previous && s.island === previous.island && s.id === previous.stone),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [world, here, reach, previous],
  );

  const stoneName = (id: string): string => {
    const v = getVoicing(id);
    if (!v) return id;
    if (id === here.stone) return `${v.displayName}: Lumen is here. Tap to strum it.`;
    const enc = encodeBridge(current, v);
    const r = reach.find((x) => x.stone === id);
    if (!r && previous?.stone === id) return `${v.displayName}: where Lumen came from. Play it, or tap, to step back.`;
    const sky = r?.kind === 'sky' ? ` on ${ISLANDS[r.island].name}, across the sky-bridge` : '';
    return game.aim === id
      ? `${v.displayName}${sky}: aimed. ${enc.description}. Tap again to cross.`
      : `${v.displayName}${sky}: ${enc.description}. Tap to aim.`;
  };

  // ------------------------------------------------------------------ signposts (wooden, standing on the island)
  // The way onward stands beside the stone it leaves from; the mist paths (and the tuner offer) at the island's port.
  const showSigns = !mapOpen && !gate && signs.length > 0 && (island.kind !== 'hub' || live);
  // A sky-bridge to another island's stone rises far out of frame at the close gameplay zoom: a board beside Lumen
  // names it and carries its chord (play it, or tap the board, to cross).
  const skyStones = useMemo(() => (mapOpen || gate ? [] : reach.filter((r) => r.island !== here.island)), [mapOpen, gate, reach, here.island]);
  const signPlaces = useMemo(() => {
    const out: { key: string; at: Point; signs: SignOption[]; hang?: Hang; lift?: number }[] = [];
    const sky = showSigns ? signs.filter((o) => o.kind === 'sky') : [];
    const rest = showSigns ? signs.filter((o) => o.kind !== 'sky') : [];
    const lp = placePos(world, here);
    if (sky.length || skyStones.length) out.push({ key: 'sky', at: { x: lp.x + 50, y: lp.y + 10 }, signs: sky, hang: 'right' });
    if (rest.length) {
      const spot = SIGN_SPOT[here.island] ?? { ...ISLANDS[here.island].port, hang: 'center' as const };
      const at = toWorld(here.island, spot);
      out.push({ key: 'port', at: { x: at.x, y: at.y - 2 }, signs: rest, hang: spot.hang, lift: 'lift' in spot ? spot.lift : undefined });
    }
    return out;
  }, [signs, showSigns, world, here, skyStones.length]);
  const signposts_ = signPlaces.length ? (
    <nav aria-label="Signposts" className="contents" data-testid="mist-paths" data-listen={signsListen}>
      {/* How to choose each sign by guitar (descriptions, outside the buttons so their names match their text). */}
      {signs.map((o) => {
        const chord = o.chord ? (getVoicing(o.chord) ?? null) : null;
        return (
          <span key={`how-${o.id}`} id={`sign-${o.string}`} className="sr-only">
            {live ? `Pluck the ${STRING_GLYPH[o.string]} string twice${chord ? `, or play ${chord.displayName}` : ''}.` : ''}
          </span>
        );
      })}
      {signPlaces.map((pl, k) => (
        <Signpost
          key={pl.key}
          at={pl.at}
          hang={pl.hang ?? 'center'}
          lift={pl.lift}
          caption={k === 0 && pl.signs.length > 0 && signsListen && world.visited.length <= 3 ? 'pluck its string twice' : undefined}
        >
          {pl.key === 'sky'
            ? skyStones.map((r) => {
                const v = getVoicing(r.stone);
                if (!v) return null;
                return (
                  <button
                    key={`sky-${r.island}-${r.stone}`}
                    type="button"
                    className={cx(
                      'flex min-h-11 items-center gap-1.5 rounded-md border border-amber/80 bg-[linear-gradient(180deg,#8a5d38,#64401f)] py-1 pr-2 pl-1.5 text-left font-display text-[15px] leading-tight font-semibold whitespace-nowrap text-[#fff4dc]',
                      'shadow-[0_2px_6px_rgb(7_13_24/0.6),inset_0_1px_0_rgb(255_255_255/0.15)] hover:brightness-110',
                    )}
                    aria-label={`${v.displayName}: sky-bridge to ${ISLANDS[r.island].name}`}
                    title={live ? `Play ${v.displayName} to cross` : `Cross to ${v.displayName}`}
                    onClick={() => {
                      unlockFirst(!audioReady && audio === 'locked');
                      run({ kind: 'cross', stone: r.stone, source: 'touch' });
                    }}
                    data-sky-stone={r.stone}
                  >
                    <MiniFingering voicing={v} handedness={state.settings.handedness} className="w-8" />
                    <span>
                      {v.displayName}
                      <span className="text-[#e9d3a8]">: </span>
                      sky-bridge to {ISLANDS[r.island].name}
                    </span>
                  </button>
                );
              })
            : null}
          {pl.signs.map((o) => {
            const chord = o.chord ? (getVoicing(o.chord) ?? null) : null;
            const short = o.kind === 'tuner' ? 'Tune' : o.kind === 'sky' || !o.to ? o.label : ISLANDS[o.to].name.replace(/^The /, '');
            return (
              <button
                key={o.id}
                type="button"
                className={cx(
                  'flex min-h-11 items-center gap-1.5 rounded-md border py-1 pr-2 pl-1.5 text-left font-display text-[15px] leading-tight font-semibold whitespace-nowrap',
                  'shadow-[0_2px_6px_rgb(7_13_24/0.6),inset_0_1px_0_rgb(255_255_255/0.15)] hover:brightness-110',
                  o.kind === 'sky' ? 'border-amber/80 bg-[linear-gradient(180deg,#8a5d38,#64401f)] text-[#fff4dc]' : 'border-[#2e1d10] bg-[linear-gradient(180deg,#7a5232,#563820)] text-[#fbf0dc]',
                )}
                aria-label={o.label}
                aria-describedby={`sign-${o.string}`}
                onClick={() =>
                  o.kind === 'tuner'
                    ? shell.openTuner?.()
                    : o.kind === 'map'
                      ? setMapOpen(true)
                      : o.kind === 'keep' || o.kind === 'songbook'
                      ? void actions.worldGesture({ kind: 'choose', string: o.string }) // G3: the Loom's boards
                      : void actions.worldTravel(o.id)
                }
                data-sign={STRING_GLYPH[o.string]}
                data-mist={o.kind === 'mist' ? o.id : undefined}
                data-sky={o.kind === 'sky' ? o.id : undefined}
              >
                {/* The carved string glyph is drawn by CSS (not text), so each board's name stays its visible words. */}
                <span
                  aria-hidden="true"
                  data-glyph={STRING_GLYPH[o.string]}
                  className="grid size-7 shrink-0 place-items-center rounded-full border border-[#2e1d10] bg-[#24160b] text-[15px] text-amber-bright shadow-[inset_0_1px_3px_rgb(0_0_0/0.7)] before:content-[attr(data-glyph)]"
                />
                {chord ? <MiniFingering voicing={chord} handedness={state.settings.handedness} className="w-7" /> : null}
                {o.kind === 'mist' ? <span aria-hidden="true" className="text-[#e9d3a8]">≋</span> : null}
                {short}
              </button>
            );
          })}
        </Signpost>
      ))}
    </nav>
  ) : null;

  // ------------------------------------------------------------------ rune sparks (a short burst as each rune ignites)
  const litKey = [0, 1, 2, 3, 4, 5].map((i) => (isLit(world, `rune-${i}`) ? '1' : '0')).join('');
  const prevLit = useRef(litKey);
  const [sparks, setSparks] = useState<{ key: string; rune: number }[]>([]);
  useEffect(() => {
    const before = prevLit.current;
    prevLit.current = litKey;
    if (state.reducedMotion) return;
    const fresh = [...litKey].map((c, i) => (c === '1' && before[i] !== '1' ? i : -1)).filter((i) => i >= 0);
    if (fresh.length === 0) return;
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setSparks((list) => [...list, ...fresh.map((i) => ({ key: `${stamp}-${i}`, rune: i }))]);
    setTimeout(() => setSparks((list) => list.filter((x) => !x.key.startsWith(`${stamp}-`))), 800);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [litKey]);

  const travelFromMap = (id: IslandId): void => {
    setMapOpen(false);
    setMapWords('');
    if (id !== here.island) void actions.worldVisit(id);
  };
  useMapGuitar({ open: mapOpen && live, onTravel: travelFromMap, onClose: () => setMapOpen(false), onWords: setMapWords });
  const overlay = showMap ? (
    <MapMarkers world={world} live={live} handedness={state.settings.handedness} onTravel={travelFromMap} passing={skyMap && !mapOpen} />
  ) : (
    <>
      {farStones.map((s) => {
        const v = getVoicing(s.id);
        return v ? (
          <Anchor key={`far-${s.island}-${s.id}`} at={{ x: s.pos.x - 8, y: s.pos.y + 24 }}>
            <span aria-hidden="true" className="pointer-events-none rounded-full bg-night/55 px-2 py-0.5 font-display text-[13px] text-ivory-dim">
              {v.displayName}
            </span>
          </Anchor>
        ) : null;
      })}
      {stoneButtons.map((s) => {
        const v = getVoicing(s.id);
        if (!v) return null;
        const isHere = s.id === here.stone && s.island === here.island;
        const isAim = game.aim === s.id;
        const isBack = !isHere && !reachIds.has(s.id) && previous?.stone === s.id;
        return (
          // Stones in reach on this island, and the stone Lumen came from (even on another island), are pinned to the
          // screen edge when the camera cannot frame them (a sky-bridge's far stone has its board beside Lumen instead).
          <Anchor key={`stone-${s.island}-${s.id}`} at={{ x: s.pos.x - 8, y: s.pos.y - 6 }} z={isAim ? 4 : 3} pin={!isHere && (s.island === here.island || isBack)}>
            <button
              type="button"
              className="group flex flex-col items-center gap-0.5 rounded-2xl px-1 pt-1 pb-0.5"
              aria-label={stoneName(s.id)}
              aria-pressed={isAim ? true : undefined}
              onClick={() => {
                if (isBack) {
                  unlockFirst(!audioReady && audio === 'locked');
                  run({ kind: 'back' });
                  return;
                }
                const c = commandForStoneTap(s.id, ctxRef.current);
                if (c.kind === 'strum' || c.kind === 'cross') unlockFirst(!audioReady && audio === 'locked');
                run(c);
              }}
              data-stone={s.id}
              data-role={isHere ? 'current' : isAim ? 'aimed' : isBack ? 'back' : 'reach'}
            >
              {/* The chord's fingering is engraved on every stone Lumen can reach: play it on the guitar to cross. */}
              <span
                aria-hidden="true"
                className={cx(
                  'flex items-center justify-center rounded-lg',
                  isHere ? 'size-11' : 'min-h-11 min-w-11',
                  isAim ? 'ring-2 ring-amber-bright/80' : 'group-hover:ring-2 group-hover:ring-ivory/40',
                )}
              >
                {isHere ? null : <MiniFingering voicing={v} handedness={state.settings.handedness} className={cx('w-14', isBack && 'opacity-80')} />}
              </span>
              <span
                className={cx(
                  'rounded-full px-2.5 py-0.5 font-display text-[16px] leading-tight font-semibold whitespace-nowrap [text-shadow:0_1px_3px_rgb(7_13_24)]',
                  isHere ? 'bg-amber text-night [text-shadow:none]' : isAim ? 'border border-amber-bright bg-night/85 text-amber-bright' : 'border border-brass/50 bg-night/75 text-ivory',
                )}
              >
                {v.displayName}
              </span>
            </button>
          </Anchor>
        );
      })}
      {/* Rune buttons while the arch is asleep or Lumen is at its threshold (afterwards they are art, and in Where am I). */}
      {here.island === 'arch' && (here.stone === null || !world.flags['arch.awake'])
        ? [0, 1, 2, 3, 4, 5].map((i) => {
            const lit = isLit(world, `rune-${i}`);
            return (
              <Anchor key={`rune-${i}`} at={runePos(i)} z={2}>
                <button
                  type="button"
                  className="size-11 rounded-full"
                  aria-label={`Rune of the ${STRING_WORDS[i]} string: ${lit ? 'glowing' : 'dark'}. Pluck the open ${STRING_WORDS[i]} string.`}
                  onClick={() => {
                    unlockFirst(!audioReady && audio === 'locked');
                    run({ kind: 'note', midi: STANDARD_TUNING.openMidi[i]!, string: i, source: 'touch' });
                  }}
                  data-rune={i}
                  data-lit={lit}
                />
              </Anchor>
            );
          })
        : null}
      {here.island === 'arch' && !isFriend(world, HUMMER_CREATURE) ? (
        <Anchor at={{ x: hummerPerch().x, y: hummerPerch().y - 16 }} z={2}>
          <button
            type="button"
            className="relative size-12 rounded-full hover:ring-2 hover:ring-ivory/40"
            aria-label={`The Hummer: ${world.flags['arch-hummer.sung'] ? 'awake. Ask it to sing again' : 'asleep. Ask it to sing'}.`}
            onClick={() => {
              unlockFirst(!audioReady && audio === 'locked');
              void actions.worldAsk(HUMMER_CREATURE);
            }}
            data-creature={HUMMER_CREATURE}
          >
            {singNow && singing === HUMMER_CREATURE ? <SungNotes /> : null}
          </button>
        </Anchor>
      ) : null}
      {/* Lantern Bridge's lanterns: tap one to hear its chord. */}
      {here.island === 'lantern' && !isSolved(world, LANTERN_SET_ID)
        ? ISLANDS.lantern.stones.map((st) => {
            const id = `lantern-${st.id.replace('-open', '')}`;
            const lit = isLit(world, id);
            const name = getVoicing(st.id)?.displayName ?? st.id;
            const post = lanternPost(st.id);
            return (
              <Anchor key={id} at={{ x: post.x + LANTERN_POST_GLASS.x * 1.05, y: post.y + LANTERN_POST_GLASS.y * 1.05 }} z={2}>
                <button
                  type="button"
                  className="relative size-11 rounded-full hover:ring-2 hover:ring-ivory/40"
                  aria-label={`${name} lantern: ${lit ? 'lit' : 'dark'}. Hear its chord.`}
                  onClick={() => {
                    unlockFirst(!audioReady && audio === 'locked');
                    void actions.worldAsk(id);
                  }}
                  data-lantern={id}
                  data-lit={lit}
                >
                  {singNow && singing === id ? <SungNotes /> : null}
                </button>
              </Anchor>
            );
          })
        : null}
      {sparks.map((sp) => (
        <Anchor key={sp.key} at={runePos(sp.rune)} z={1}>
          <span aria-hidden="true" className="pointer-events-none block size-14 rounded-full bg-[radial-gradient(circle,rgb(255_240_205)_0%,rgb(243_213_149/0.75)_28%,transparent_68%)] calm:hidden lively:animate-rune-spark" />
        </Anchor>
      ))}
      {signposts_}
      {Mechanisms ? <Mechanisms world={world} game={game} run={run} live={live} reducedMotion={state.reducedMotion} /> : null}
    </>
  );

  // ------------------------------------------------------------------ HUD over the viewport
  const gestureWords = (() => {
    const g = game.gesture;
    if (!g) return '';
    if (g.kind === 'hear') return 'Low E twice: hear it again';
    if (g.kind === 'help') return 'High E twice: Lumen, help';
    const o = signs.find((x) => x.id === g.sign);
    const glyph = STRING_GLYPH[g.string as 1 | 2 | 3 | 4] ?? '';
    return o ? `${glyph} twice: ${o.label}` : `${glyph} twice: no signpost carries that string here`;
  })();

  // Lumen's dialogue options while the Hummer waits for an answer (touch alternatives to the low E / high E gestures).
  const hummerOptions =
    here.island === 'arch' && world.flags['arch-hummer.sung'] && !isFriend(world, HUMMER_CREATURE) ? (
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        <button type="button" className={PAPER_BUTTON} onClick={() => void actions.worldAsk(HUMMER_CREATURE)}>
          <Glyph name="sound-on" className="size-4 text-[#7a4f22]" /> Hear it again
          {live ? <span aria-hidden="true" className="text-[12px] text-[#5b4630]">· low E ×2</span> : null}
        </button>
        <button
          type="button"
          className={PAPER_BUTTON}
          onClick={() => void actions.worldHint(HUMMER_CREATURE)}
          aria-label={`Hint (${Math.min(3, hintLevel(world, 'arch-hummer') + 1)} of 3)`}
        >
          Hint
          {live ? <span aria-hidden="true" className="text-[12px] text-[#5b4630]">· high E ×2</span> : null}
        </button>
      </div>
    ) : null;

  // The headphones tip, once, as Lumen's own line (it never covers the world as a toast).
  const tipNow = listening.tip && live;
  useEffect(() => {
    if (!tipNow) return undefined;
    const t = setTimeout(() => actions.dismissListenNotice('tip'), 12000);
    return () => clearTimeout(t);
  }, [tipNow, actions]);

  const title = gate && firstRun;
  const runesAsleep = here.island === 'arch' && here.stone === null && litKey !== '111111';
  const transient =
    !aimed && tiltNow ? (
      <p aria-hidden="true" className="text-[14px] leading-snug text-[#3b2d1f]" data-testid="world-tilt">
        Lumen tilts its head: strum again?
      </p>
    ) : gestureNow && gestureWords ? (
      <p aria-hidden="true" className="text-[14px] leading-snug font-semibold text-[#7a4f22]" data-testid="world-gesture">
        {gestureWords}
      </p>
    ) : !aimed && captionNow && caption ? (
      <p aria-hidden="true" className="text-[14px] leading-snug text-[#3b2d1f]" data-testid="world-caption">
        {caption}
      </p>
    ) : null;
  const says = !title && !whereOpen && !mapOpen && (invitation || transient || hummerOptions || tipNow);
  // While a stone is aimed the aimed stone and its card matter most: Lumen's line steps aside (still read out), so a
  // short phone with the strings open keeps the aimed stone in view.
  const bubble = says && aimed ? (
    invitation ? (
      <p className="sr-only" data-testid="world-invitation">
        {invitation}
      </p>
    ) : null
  ) : says ? (
    <div className="pointer-events-auto flex max-w-[min(30rem,100%)] items-start gap-2 lg:max-w-[34rem] rounded-2xl rounded-tl-sm bg-[#f1e7d0]/95 py-2 pr-3 pl-2 text-night shadow-[0_6px_24px_rgb(7_13_24/0.55)]" data-testid="lumen-says">
      <LumenFace />
      <div className="min-w-0 flex-1">
        {invitation ? (
          // While Lumen reacts (a fresh line), the standing invitation steps aside visually (one line at a time).
          <p className={cx('font-display text-[17px] leading-snug text-night italic sm:text-[19px] lg:text-[21px]', transient && 'sr-only')} data-testid="world-invitation">
            {invitation}
          </p>
        ) : null}
        {transient}
        {hummerOptions}
        {tipNow ? (
          <p className="mt-1 flex items-start gap-1 text-[13px] leading-snug text-[#3b2d1f]" data-testid="listen-tip">
            <span className="flex-1">Psst: headphones help. I stop listening while the world sings.</span>
            <button type="button" className="-my-2 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-[#7a4f22] hover:bg-night/10" aria-label="Dismiss" onClick={() => actions.dismissListenNotice('tip')}>
              <Glyph name="close" className="size-4" />
            </button>
          </p>
        ) : null}
      </div>
    </div>
  ) : null;

  // ------------------------------------------------------------------ the controller (what to play next)
  const instrumentHint =
    here.island === 'arch' && hintLevel(world, 'arch-hummer') >= 2 && here.stone === 'em-open' && !isFriend(world, HUMMER_CREATURE)
      ? (getVoicing('em7-open') ?? null)
      : null;
  const target = useMemo(() => currentTarget(world), [world]);
  const skySign = signs.find((o) => o.kind === 'sky');
  const ask: { voicing: Voicing; caption: string } = (() => {
    if (instrumentHint) return { voicing: instrumentHint, caption: 'Lumen’s hint: try' };
    if (target?.kind === 'lantern') {
      const v = getVoicing(target.voicingId);
      const set = ISLANDS[here.island].puzzles.find((p) => p.kind === 'lanterns' && p.lanterns.some((l) => l.id === target.lantern));
      const words = set?.kind === 'lanterns' ? set.words?.ask : undefined;
      if (v) return { voicing: v, caption: words ?? 'Light its lantern: play' };
    }
    if (skySign?.chord) {
      const v = getVoicing(skySign.chord);
      if (v) return { voicing: v, caption: 'Cross the sky-bridge: play' };
    }
    // A raised sky-bridge to another island's stone (its board stands beside Lumen): play that stone's chord.
    const skyStone = reach.find((r) => r.kind === 'sky' && r.island !== here.island);
    if (skyStone) {
      const v = getVoicing(skyStone.stone);
      if (v) return { voicing: v, caption: 'Cross the sky-bridge: play' };
    }
    if (!current && litKey === '111111' && reach[0]) {
      const v = getVoicing(reach[0].stone);
      if (v) return { voicing: v, caption: 'Raise the first bridge: play' };
    }
    if (current) return { voicing: current, caption: 'Lumen stands on' };
    return { voicing: OPEN_STRINGS, caption: 'Pluck or strum the' };
  })();
  const playbackActive = isPlaybackActive(state);
  // Stop appears for longer sounds (compare and phrases); otherwise the controller strums what Lumen stands on.
  const stopMode = playbackActive && (progressionActive || state.playing.kind === 'compare');
  const neckToggle = (
    <button
      type="button"
      className={GLYPH_BUTTON}
      aria-expanded={neckOpen}
      aria-controls="world-neck"
      aria-label="Strings on screen"
      title="Strings on screen"
      onClick={() => setNeckChoice(!neckOpen)}
      data-testid="neck-toggle"
    >
      <Glyph name="practice" />
    </button>
  );
  const alsoAs = alsoHeardAs(ask.voicing);
  const strumButton = (
    <button
      type="button"
      className={cx(GLYPH_BUTTON, 'border border-brass/50')}
      disabled={unsupported}
      aria-label={`Strum ${shown.displayName}`}
      title={`Strum ${shown.displayName} (Space)`}
      onClick={() => {
        unlockFirst(!audioReady && audio === 'locked');
        run(commandForSwipe(ctxRef.current));
      }}
      data-testid="world-strum"
    >
      <Glyph name="play" />
    </button>
  );
  const controller = aimed ? (
    <section aria-label="Controller" className={cx(GLASS_PANEL, 'pointer-events-auto w-[min(28rem,100%)] px-2.5 py-2')} data-testid="aim-card" data-aim={aimed.displayName}>
      <div className="flex items-center gap-2.5">
        <MiniFingering voicing={aimed} handedness={state.settings.handedness} className="w-[52px] shrink-0" />
        <div className="min-w-0 flex-1">
          <AimWords from={current} to={aimed} />
          {live ? <p className="text-[13px] text-ivory-dim">Play it on your guitar to cross.</p> : null}
        </div>
      </div>
      <div className="mt-1 flex items-center gap-1">
        <button
          type="button"
          className={cx(BRASS_BUTTON, 'text-sm')}
          onClick={() => {
            unlockFirst(!audioReady && audio === 'locked');
            run({ kind: 'cross', stone: aimed.id, source: 'touch' });
          }}
          data-testid="aim-go"
        >
          Go
        </button>
        <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/50 px-2.5 text-sm')} onClick={() => run({ kind: 'hear' })}>
          <Glyph name="sound-on" className="size-4 text-amber" /> Hear it
        </button>
        {current && !unsupported ? (
          stopMode ? (
            <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/50 px-2.5 text-sm')} onClick={actions.stop} data-testid="world-stop">
              <Glyph name="stop" className="size-4 text-amber" /> Stop
            </button>
          ) : (
            <button type="button" className={cx(QUIET_BUTTON, 'px-2 text-sm')} onClick={() => void actions.compare(current.id, aimed.id)} aria-label={`Compare with ${aimed.displayName}`}>
              Compare
            </button>
          )
        ) : null}
        <button type="button" className={cx(QUIET_BUTTON, 'ml-auto px-2 text-sm text-ivory-dim')} onClick={() => run({ kind: 'cancel' })} aria-label="Cancel aim">
          Cancel
        </button>
      </div>
    </section>
  ) : (
    <section aria-label="Controller" className={cx(GLASS_PANEL, 'pointer-events-auto flex w-[min(24rem,100%)] items-center gap-2.5 py-1.5 pr-1.5 pl-2.5 lg:w-[28rem] lg:py-2')} data-testid="controller" data-ask={ask.voicing.id}>
      <MiniFingering voicing={ask.voicing} handedness={state.settings.handedness} className="w-[46px] shrink-0 lg:w-[60px]" />
      <p className="min-w-0 flex-1 leading-tight">
        <span className="block text-[12px] text-ivory-dim">{ask.caption}</span>
        <span className="font-display text-[23px] leading-none font-semibold text-ivory lg:text-[28px]">{ask.voicing.displayName}</span>
        {/* Ambiguity is shown, not hidden (Dsus2 is also heard as Asus4/D). */}
        {alsoAs.length ? <span className="block text-[12px] text-ivory-dim">Also heard as {alsoAs.join(', ')}</span> : null}
      </p>
      {stopMode ? (
        <button type="button" className={cx(BRASS_BUTTON, 'px-3 text-sm')} onClick={actions.stop} data-testid="world-stop">
          <Glyph name="stop" className="size-4" /> Stop
        </button>
      ) : ask.voicing.id === shown.id ? (
        strumButton
      ) : null}
      {neckToggle}
    </section>
  );

  const hud = (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col pt-[max(env(safe-area-inset-top),0.5rem)] pr-[max(env(safe-area-inset-right),0.5rem)] pb-[max(env(safe-area-inset-bottom),0.5rem)] pl-[max(env(safe-area-inset-left),0.5rem)]">
      <div className={cx('flex min-h-0 flex-col gap-1.5', whereOpen && 'flex-1')} ref={hudTopRef}>
        <div className="flex items-start gap-1.5">
          <div className={cx('relative flex min-h-11 min-w-0 flex-1 flex-col justify-center', title && 'invisible')}>
            <p className="font-display text-[15px] leading-tight font-semibold tracking-wide text-ivory/90 [text-shadow:0_1px_6px_rgb(7_13_24)] lg:text-[19px]" data-testid="chapter-label">
              {mapOpen ? 'The archipelago' : island.name}
            </p>
            <p className={cx('font-display text-[19px] leading-tight text-amber-bright [text-shadow:0_1px_6px_rgb(7_13_24)] lg:text-[25px]', mapOpen && 'sr-only')} aria-live="off">
              <span className="sr-only">Lumen stands on </span>
              <span id="world-current-chord" data-testid="world-current-chord">
                {current ? current.displayName : 'Open strings'}
              </span>
            </p>
            {mapOpen ? (
              <p className="max-w-[22rem] text-[13px] leading-snug text-ivory [text-shadow:0_1px_6px_rgb(7_13_24)]" aria-live="polite" data-testid="map-caption">
                {mapWords || mapCaption(live)}
              </p>
            ) : null}
          </div>
          <div className="pointer-events-auto flex shrink-0 items-center gap-1">
            {firstRun && !mapOpen ? (
              <button
                data-gate-exempt=""
                type="button"
                className={cx(QUIET_BUTTON, 'bg-night/50 px-3 text-sm text-ivory-dim underline decoration-brass/50 underline-offset-4')}
                onClick={() => void actions.worldSkipIntro()}
              >
                Skip intro
              </button>
            ) : null}
            {mapOpen ? (
              <button type="button" data-gate-exempt="" className={cx(BRASS_BUTTON, 'text-sm')} onClick={() => setMapOpen(false)}>
                Close map
              </button>
            ) : null}
            <button
              type="button"
              data-gate-exempt=""
              className={cx(GLYPH_BUTTON, 'bg-night/55 shadow-[0_2px_10px_rgb(7_13_24/0.5)]')}
              aria-label="Menu"
              aria-haspopup="dialog"
              title="Menu (Esc)"
              onClick={() => setMenuOpen(true)}
              data-testid="menu-button"
            >
              <Glyph name="pause" />
            </button>
          </div>
        </div>
        <SceneNotices listenTip={false} />
        {whereOpen ? (
          <WherePanel
            model={model}
            aimed={game.aim}
            onClose={() => setWhereOpen(false)}
            onAim={(id) => run({ kind: 'aim', stone: id })}
            onGo={(id) => {
              unlockFirst(!audioReady && audio === 'locked');
              run({ kind: 'cross', stone: id, source: 'touch' });
            }}
            onThing={onThing}
            onHint={(id) => void actions.worldHint(id)}
          />
        ) : null}
        {bubble}
      </div>
      {whereOpen ? null : <div className="flex-1" />}
      <div className="relative flex flex-col items-center gap-1.5" ref={hudBottomRef}>
        {/* A moment (first sound, shared notes…) rises above the controller like a found badge, never over the title. */}
        <div className="pointer-events-none absolute bottom-full left-1/2 mb-2 h-11 w-[min(22rem,100%)] -translate-x-1/2">
          <MomentChip align="center" />
        </div>
        {!mapOpen && !whereOpen && !gate && (aimed || !neckOpen) ? controller : null}
      </div>
      {gate && !mapOpen && !whereOpen ? (
        // The session's one tap (any tap in the game counts; the button is its visible, focusable form). The first
        // start is a title screen: the world, the name, one line and a quiet way to play on screen instead.
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-between px-4 pt-[18%] pb-[max(env(safe-area-inset-bottom),9%)]" data-testid="listen-invite">
          {title ? (
            <p className="font-display text-[clamp(2.6rem,13vw,5.5rem)] leading-none font-semibold tracking-[0.18em] text-ivory uppercase [text-shadow:0_2px_24px_rgb(7_13_24),0_0_42px_rgb(243_213_149/0.3)]" data-testid="title">
              Harmonia
            </p>
          ) : (
            <span />
          )}
          <div className="pointer-events-auto flex flex-col items-center gap-0.5 text-center">
            <button
              type="button"
              className="min-h-12 max-w-[22rem] rounded-full px-5 font-display text-[22px] leading-tight text-balance text-ivory italic [text-shadow:0_1px_10px_rgb(7_13_24)] hover:text-amber-bright disabled:opacity-70 sm:max-w-none sm:text-[26px]"
              disabled={listening.status === 'starting'}
              onClick={startSession}
              data-testid="session-gate"
            >
              {listening.status === 'starting' ? 'Opening the microphone…' : listening.status === 'paused' ? 'Tap anywhere to listen again' : 'Tap anywhere, then pick up your guitar'}
            </button>
            <div className="flex items-center gap-1" data-gate-exempt="">
              <button type="button" className={cx(QUIET_BUTTON, 'text-sm text-ivory-dim [text-shadow:0_1px_6px_rgb(7_13_24)]')} onClick={() => setOnScreen(true)}>
                Play on screen instead
              </button>
              <ListeningBeta />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );

  // What the camera keeps in frame with Lumen: the reachable stones (a sky-bridge's far end too), the signposts and,
  // until it is befriended, the Hummer.
  const interest = useMemo(
    // Far points are leaned toward in order, the last one winning: signposts first, then the Hummer, then the stones
    // in reach (a sky-bridge's far stone matters most).
    (): Interest[] => [
      // A signpost's boards reach about 100 px either side of its post (or 190 px to one side), and up its post.
      ...signPlaces.flatMap((p) =>
        (p.hang === 'right' ? [0, 190] : p.hang === 'left' ? [-190, 0] : [-100, 100]).map((dx) => ({
          x: p.at.x + dx,
          y: p.at.y - (p.lift ?? 0) - p.signs.length * 48 - 28,
          far: true,
          loose: true,
        })),
      ),
      // At the threshold the rune buttons are controls too: keep them in frame, clear of the HUD.
      ...(here.island === 'arch' && (here.stone === null || !world.flags['arch.awake'])
        ? [0, 1, 2, 3, 4, 5].map((i) => ({ ...runePos(i), loose: true }))
        : []),
      ...(here.island === 'arch' && !isFriend(world, HUMMER_CREATURE) && here.stone ? [{ ...hummerPerch(), far: true }] : []),
      ...stoneButtons.filter((st) => st.id === previous?.stone && st.island === here.island && !reachIds.has(st.id)).map((st) => st.pos),
      // G3: an island's own landmarks (the Loom's tapestry): leaned toward, the stones in reach still win.
      ...(island.interest?.(world) ?? []).map((p) => ({ ...toWorld(here.island, p), far: true, loose: true })),
      // At the arch's threshold the runes come first: the Em stone is only leaned toward until they all glow.
      ...reach.map((r) => ({ ...r.pos, far: r.island !== here.island || runesAsleep })),
    ],
    [reach, here, world, stoneButtons, previous, signPlaces, runesAsleep, island],
  );

  const view = (
    <WorldView
      world={world}
      game={game}
      pulse={state.pulse}
      reducedMotion={state.reducedMotion}
      mapOpen={showMap}
      onMapChange={setMapOpen}
      art={<WorldArt world={world} reach={reach} aim={game.aim} singing={singNow ? singing : null} />}
      overlay={
        // With "Where am I" open, its list stands in for the world's controls (which it covers on a phone).
        <div className="contents" inert={whereOpen}>
          {overlay}
        </div>
      }
      hud={hud}
      handle={viewHandle}
      label={`${description} Drag to look around.`}
      interest={interest}
      pad={hudPad}
      listen={{ live, level: listening.level, muted: listening.selfMuted }}
    />
  );

  const side = wide || sideways;
  const practice = current
    ? {
        label: aimed ? `Practice ${current.displayName} to ${aimed.displayName}` : `Practice ${current.displayName}`,
        open: () => actions.openPractice(aimed ? { voicingId: aimed.id, fromVoicingId: current.id } : { voicingId: current.id }),
      }
    : null;

  return (
    <div
      className="relative isolate flex h-full min-h-0 flex-col overflow-clip bg-night text-ivory"
      data-testid="game-world"
      data-island={here.island}
      data-gate={gate ? 'tap' : undefined}
      data-listening={live && listening.selfMuted ? 'self-muted' : listening.status}
      data-neck={neckOpen ? 'open' : 'compact'}
      onClickCapture={gate ? onGateTap : undefined}
    >
      <main className={cx('relative flex min-h-0 flex-1', side ? 'flex-row' : 'flex-col')}>
        <h1 className="sr-only">{island.name}</h1>
        <div className="relative min-h-[14rem] min-w-0 flex-1">{view}</div>
        {neckOpen ? (
          <section
            id="world-neck"
            aria-label="Instrument"
            data-keys="own"
            className={cx(
              'relative z-20 flex shrink-0 flex-col border-brass/30 bg-night/95',
              side ? 'w-[min(24rem,34vw)] border-l py-2' : 'h-[min(30%,16rem)] border-t pt-1 pb-[max(env(safe-area-inset-bottom),0.25rem)]',
            )}
          >
            <div className="absolute top-1 right-1 z-10">{neckToggle}</div>
            {stopMode ? null : <div className="absolute top-1 left-1 z-10">{strumButton}</div>}
            <div className={cx('relative min-h-0 w-full flex-1', side ? '' : 'mx-auto max-w-[26rem] px-1 md:max-w-[32rem]')}>
              <Instrument
                voicing={shown}
                preview={aimed}
                previous={null}
                hint={instrumentHint}
                orientation={sideways ? 'landscape' : 'portrait'}
                handedness={state.settings.handedness}
                showLabels={state.settings.showStringLabels}
                showNotes={state.settings.showPitchNames}
                pulse={state.pulse}
                sounding={sounding}
                reducedMotion={state.reducedMotion}
                audioReady={audioReady}
                heard={live && listening.lastHeard ? { seq: listening.lastHeard.seq, perString: listening.lastHeard.perString } : null}
                onString={(i, unlock) => {
                  unlockFirst(unlock);
                  run(commandForStringTap(i, ctxRef.current));
                }}
                onStrum={(unlock) => {
                  unlockFirst(unlock);
                  run(commandForSwipe(ctxRef.current));
                }}
                maxLane={side ? 56 : undefined}
              />
            </div>
          </section>
        ) : null}
      </main>
      <PaperGrain />
      <PauseMenu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onMap={() => setMapOpen(true)}
        onWhere={() => setWhereOpen(true)}
        onSettings={onOpenSettings}
        onTuner={() => shell.openTuner?.()}
        practice={practice}
        neckOpen={neckOpen}
        onNeck={setNeckChoice}
        destinations={destinations}
        onSkipIntro={firstRun ? () => void actions.worldSkipIntro() : undefined}
        onSongbook={() => {
          setMapOpen(false);
          setSongbook({ open: true, song: null });
        }}
      />
      <Songbook open={songbook.open} initialSongId={songbook.song} onClose={() => setSongbook({ open: false, song: null })} />
    </div>
  );
}

/** Buttons on Lumen's parchment speech bubble. */
const PAPER_BUTTON =
  'inline-flex min-h-11 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#7a4f22]/45 px-3 text-sm font-medium text-night hover:bg-night/10';

/** Lumen's face beside its words (decorative). */
function LumenFace(): ReactElement {
  return (
    <svg aria-hidden="true" viewBox="-21 -68 42 40" className="mt-0.5 size-9 shrink-0 rounded-full bg-[#183049]">
      <use href={`${KIT}#lumen-idle`} x={-32 * 1} y={-64} width={64} height={72} />
    </svg>
  );
}

type Hang = 'left' | 'center' | 'right';

/**
 * Where each island's signpost stands (local units) and which way its boards hang from the post; by default at the
 * island's port, boards centred.
 */
const SIGN_SPOT: Partial<Record<keyof typeof ISLANDS, Point & { hang: Hang; lift?: number }>> = {
  // A tall post on the D islet: its boards stand in the open sky between the two lantern islands.
  lantern: { x: 60, y: 80, hang: 'center', lift: 120 },
  // On the island's front lip below Lumen, boards reaching right: clear of every rune and in frame on a phone.
  arch: { x: -5, y: 165, hang: 'right' },
};

/** A wooden signpost standing on the island (counter-scaled so its boards stay readable, 44 px tall targets). */
function Signpost({ at, children, caption, hang, lift = 0 }: { at: Point; children: ReactNode; caption?: string; hang: Hang; lift?: number }): ReactElement {
  const post = hang === 'center' ? 'left-1/2 -translate-x-1/2' : hang === 'right' ? 'left-3.5 -translate-x-1/2' : 'right-3.5 translate-x-1/2';
  const shift = hang === 'center' ? '-50%' : hang === 'right' ? '-14px' : 'calc(14px - 100%)';
  const origin = hang === 'center' ? '50% 100%' : hang === 'right' ? '14px 100%' : 'calc(100% - 14px) 100%';
  return (
    <div
      className="pointer-events-none absolute"
      style={{ left: at.x, top: at.y, transform: `translate(${shift}, -100%) scale(var(--inv))`, transformOrigin: origin, zIndex: 3 } as CSSProperties}
      data-signpost=""
      // Its boards carry the strings to pluck: pinned to the screen edge when the camera cannot frame them (no arrow:
      // the boards name where they lead).
      data-pin=""
    >
      <div className={cx('relative flex flex-col', hang === 'center' ? 'items-center' : hang === 'right' ? 'items-start' : 'items-end')} style={{ paddingBottom: 28 + lift }}>
        <span aria-hidden="true" className={cx('absolute top-2 bottom-0 w-2.5 rounded-b-sm bg-[linear-gradient(90deg,#3d2716,#7a5232_45%,#4a2f1c)] shadow-[0_2px_4px_rgb(7_13_24/0.6)]', post)} />
        <span aria-hidden="true" className={cx('absolute bottom-0 h-2 w-8 rounded-[50%] bg-[#050a14]/50', post)} />
        {/* Only the boards take taps: the post never covers a stone behind it. On a phone, three or more boards hang in
            two columns, so a crowded island (the Loom) keeps its stones in view. */}
        <div className="pointer-events-auto relative flex flex-col items-stretch gap-1 max-[479px]:has-[>:nth-child(3)]:grid max-[479px]:has-[>:nth-child(3)]:grid-cols-[auto_auto]">
          {children}
        </div>
        {caption ? (
          <span className={cx('absolute -top-7 rounded bg-night/80 px-1.5 py-0.5 text-[12px] whitespace-nowrap text-ivory', post)} data-testid="sign-caption">
            {caption}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** The aimed crossing in brief (count of moving fingers, kept notes), with the full plank words for screen readers. */
function AimWords({ from, to }: { from: Voicing | null; to: Voicing }): ReactElement {
  const enc = encodeBridge(from, to);
  return (
    <p className="text-[15px] leading-snug">
      <span className="font-display text-lg font-semibold text-amber-bright">{to.displayName}</span>
      <span className="text-ivory-dim">
        {' · '}
        {fingerCountWords(enc.planks.length)}
        {enc.commonTones.length ? ` · keeps ${enc.commonTones.join(' ')}` : ''}
      </span>
      <span className="sr-only">. {enc.description}.</span>
      <span aria-hidden="true" className="block text-[13px] text-ivory-dim">
        {enc.planks.map((p) => plankWords(p)).join('; ')}
      </span>
    </p>
  );
}

/** Notes drifting up while a creature or lantern sings (decorative). */
function SungNotes(): ReactElement {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute -top-2 left-1/2 flex -translate-x-1/2 gap-1 text-amber-bright">
      <span className="lively:animate-rise">♪</span>
      <span className="lively:animate-rise [animation-delay:300ms]">♫</span>
      <span className="lively:animate-rise [animation-delay:600ms]">♪</span>
    </span>
  );
}

export { LANTERN_ENDING_FLAG };
