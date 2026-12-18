/**
 * The game world in the app layer (ADR 0017). The pure world (src/game) decides what happens; this controller makes it
 * happen: sound (only after an explicit gesture, never over a heard strum), the current chord (Lumen's stone is
 * AppState.currentId, so the instrument, practice and the phrase follow the world), announcements, and persistence.
 *
 * Inputs: listening (heard strums and plucks), touch and keyboard all arrive as GameCommands (src/game/input.ts).
 */
import { getVoicing } from '../catalog';
import { preferredRootName } from '../domain/notes';
import { STANDARD_TUNING, pitchClassOf } from '../domain/pitch';
import type { Voicing } from '../domain/types';
import {
  ALL_PUZZLES,
  ARCH_HUMMER_ID,
  HEARD_CROSS_MIN_MARGIN,
  ISLANDS,
  STRING_GLYPH,
  createGestureDetector,
  currentTarget,
  onwardExits,
  bridgeheadChord,
  openStringOf,
  puzzleById,
  signposts,
  signpostsListen,
  targetKey,
  OPEN_STRINGS,
  ask,
  commandForHeard,
  cross,
  encodeBridge,
  ensureWorld,
  placeLumen,
  placePos,
  playHere,
  playNote,
  reachable,
  sanitizeWorld,
  seedWorld,
  skipIntro,
  travelTo,
  walkMist,
  followChord,
  type GameCommand,
  type Gesture,
  type IslandId,
  type LayoutSettings,
  type LumenPlace,
  type Reaction,
  type StepResult,
  type WorldState,
  type LanternSetSpec,
  type LanternSpec,
  type WeaveSpec,
  keepWeave,
  weaveRoute,
} from '../game';
import type { Settings, WorldRecord } from '../persistence/types';
import { neighborFiltersFromSettings } from './selectors';
import { UNCERTAIN_TEXT, verdictText } from './listenFeedback';
import type { AppAction } from './reducer';
import type { AppServices, AppState, HeardChord, ListenFocus } from './types';

/** "E2"-style name for a MIDI note (as actions.midiNoteName; kept here to avoid an import cycle). */
function noteName(midi: number): string {
  return `${preferredRootName(pitchClassOf(midi))}${Math.floor(midi / 12) - 1}`;
}

export interface WorldDeps {
  getState(): AppState;
  dispatch(action: AppAction): void;
  services(): AppServices | null;
  announce(message: string): void;
  /** Make a chord current without sound (Lumen's stone). */
  selectQuietly(id: string): Promise<void>;
  /** Strum a voicing after an explicit gesture (unlocks audio; resolves once started). */
  strum(v: Voicing, message: string): Promise<void>;
  /** One string of a shape after an explicit gesture (null = the open string). */
  pluck(stringIndex: number, voicingId: string | null): Promise<void>;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  /** Resolves when the chord the world just played has (mostly) rung out, so a creature's answer does not cut it off. */
  settle?(): Promise<void>;
  /** Open a discovery scene for an island that is not walkable yet (islands 3–7 in G1). */
  openDiscovery(lessonId: string): Promise<void>;
  /** G2: an island's discovery was completed in the world (detected when the solving chord or note was heard). */
  completeLesson?(lessonId: string, evidence: 'self-report' | 'detected'): Promise<void>;
  /**
   * G3: save a woven route as a song in the songbook (the same voicing ids, idempotent: the same route is the same song).
   * Resolves with the song's id and name, and whether it was newly saved; null when it could not be saved.
   */
  keepSong?(route: readonly string[]): Promise<{ id: string; name: string; created: boolean } | null>;
}

export interface WorldController {
  command(c: GameCommand): Promise<void>;
  heard(h: HeardChord): void;
  /** A plucked note heard at listener time `time` (s): runes, and the double-pluck gestures (GAME-DESIGN §9). */
  heardNote(midi: number, time?: number): void;
  /** A guitar gesture (or its on-screen equivalent): hear it again, Lumen help, or choose a signpost's option. */
  gesture(g: Gesture): Promise<void>;
  ask(target: string): Promise<void>;
  hint(target: string): Promise<void>;
  travel(exitId: string): Promise<void>;
  visit(island: IslandId): Promise<void>;
  skipIntro(): Promise<void>;
  /** The current chord changed outside the world (Library, a phrase, an easier shape): Lumen follows. */
  follow(): void;
  /** Settings that shape the hub changed: discover stones around Lumen again. */
  refresh(): void;
  /** Replay the introduction: the arch starts over. */
  replay(world: WorldState): void;
  /** A discovery finished: its island is marked done. */
  lessonDone(lessonId: string): void;
  /** G3: keep the Loom's woven route as a song (the "Keep this song" signpost, by guitar or by tap). */
  keepSong(): Promise<void>;
  /** Load (or seed from kept progress) the saved world. */
  load(s: AppServices, seed: { exercises: { exerciseId: string; completedAt: string | null }[]; onboardingDone: boolean }, settings: Settings): Promise<WorldState>;
  /** True while the world itself is changing the current chord (follow() is ignored). */
  readonly busy: boolean;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : 0;
}

/** Layout settings (neighbor filters, tonal centre) from the learner's settings. */
export function layoutSettings(settings: Settings): LayoutSettings {
  return { filters: neighborFiltersFromSettings(settings), tonalCenterPc: settings.tonalCenterPc };
}

function name(id: string | null): string {
  return id ? (getVoicing(id)?.displayName ?? id) : 'the open strings';
}

/** Words for what the world did (first the move, then what answered). */
export function reactionWords(reactions: readonly Reaction[]): string {
  const runes = reactions.filter((r) => r.kind === 'rune-lit').length;
  const out: string[] = [];
  for (const r of reactions) {
    if (r.kind === 'bridge-built') continue;
    if (r.kind === 'rune-lit' && runes > 1) {
      if (!out.includes('RUNES')) out.push('RUNES');
      continue;
    }
    out.push(r.text);
  }
  // "6 runes light. All six runes glow." says it twice: a reaction that already speaks of the runes replaces the count.
  const runesSaid = out.some((t) => t !== 'RUNES' && /\brunes?\b/i.test(t));
  return out
    .map((t) => (t === 'RUNES' ? (runesSaid ? '' : `${runes} runes light.`) : t))
    .filter(Boolean)
    .join(' ');
}

/**
 * What the listener should expect in the world (ADR 0016 focus): the aimed stone, else Lumen's chord (or, from a
 * chordless landing, its one bridge), with Lumen's chord and the reachable stones as identification candidates.
 */
export function worldListenFocus(state: AppState): ListenFocus {
  const world = state.world;
  const reach = reachable(world, layoutSettings(state.settings)).map((r) => r.stone);
  const here = world.lumen.stone;
  const expectation = state.game.aim ?? here ?? reach[0] ?? null;
  // Guitar-only play: the stone Lumen came from (playing it steps back) and an onward sky-bridge's bridgehead chord.
  const previous = previousStone(state);
  const onward = onwardExits(world).flatMap((e) => bridgeheadChord(e) ?? []);
  const candidates = [...new Set([...(here ? [here] : []), ...reach, ...(previous ? [previous] : []), ...onward])].slice(0, 8);
  return { expectation, candidates };
}

/** The stone Lumen came from (the top of the step-back trail), when it is a stone. */
export function previousStone(state: AppState): string | null {
  const prev = state.game.trail[state.game.trail.length - 1];
  return prev?.stone ?? null;
}

/**
 * G3: the chord that steps back, for heard strums. When Lumen came from another island and a stone of the same chord is
 * in reach here (arriving at the Loom from Moss Hollow's Em, where Em is a loom stone), playing it walks here instead
 * of leaving: the island's own stone wins. Touch and keys still step back with Back.
 */
function backChord(state: AppState, reach: readonly { stone: string }[]): string | null {
  const prev = state.game.trail[state.game.trail.length - 1];
  if (!prev?.stone) return null;
  if (prev.island !== state.world.lumen.island && reach.some((r) => r.stone === prev.stone)) return null;
  return prev.stone;
}

/** Not-yet or uncertain attempts at the same target before the next hint arrives unasked (GAME-DESIGN §9). */
export const MISSES_BEFORE_HINT = 2;

const STRING_NAMES = ['low E', 'A', 'D', 'G', 'B', 'high E'] as const;

/** A lantern (flower, hearth, star …) of any island's set, with its set. */
function lanternById(id: string): { set: LanternSetSpec | null; lantern: LanternSpec | null } {
  for (const p of ALL_PUZZLES) {
    if (p.kind !== 'lanterns') continue;
    const lantern = p.lanterns.find((l) => l.id === id);
    if (lantern) return { set: p, lantern };
  }
  return { set: null, lantern: null };
}

export function createWorldController(deps: WorldDeps): WorldController {
  const { getState, dispatch, announce } = deps;
  const gestures = createGestureDetector();
  let misses = { key: null as string | null, count: 0 };
  /** Hint levels asked so far per lantern this session (G2: lantern hints escalate, 1–3). */
  const lanternHints = new Map<string, number>();
  const nextLanternHint = (id: string): number => {
    const level = Math.min(3, (lanternHints.get(id) ?? 0) + 1);
    lanternHints.set(id, level);
    return level;
  };
  let busy = false;
  let saving: Promise<void> = Promise.resolve();
  /** G3: stepping stones that already hummed on arrival this session (`puzzle:label`). */
  const stepsSung = new Set<string>();

  const settings = (): LayoutSettings => layoutSettings(getState().settings);

  function save(world: WorldState): void {
    const s = deps.services();
    if (!s) return;
    saving = saving
      .then(() => s.repositories.world.save(world as unknown as WorldRecord))
      .catch(() => {
        // best effort: the world keeps working for this session
      });
  }

  /** Apply a world step: reactions that finish the intro, state, the current chord, persistence. */
  async function apply(r: StepResult, opts: { select?: boolean; source?: 'heard' | 'touch' | 'key' } = {}): Promise<void> {
    let world = r.world;
    // G2: a puzzle that completes its island's discovery records it, detected when heard on the guitar.
    for (const x of r.reactions) {
      if (x.kind !== 'solved') continue;
      const spec = puzzleById(x.target);
      const lessonId = spec?.completesLesson ? ISLANDS[spec.island].lessonId : undefined;
      if (lessonId && deps.completeLesson) void deps.completeLesson(lessonId, opts.source === 'heard' ? 'detected' : 'self-report');
    }
    if (!world.introDone && r.reactions.some((x) => x.kind === 'solved' && x.target === ARCH_HUMMER_ID)) {
      world = { ...world, introDone: true };
      if (!getState().settings.onboardingDone) void deps.updateSettings({ onboardingDone: true });
    }
    if (world === getState().world && r.reactions.length === 0 && !r.moved) return;
    dispatch({ type: 'WORLD', world, move: r.moved ? { ...r.moved, at: now() } : null, reactions: r.reactions, at: now() });
    const stone = world.lumen.stone;
    if (opts.select !== false && stone && stone !== getState().currentId) {
      busy = true;
      try {
        await deps.selectQuietly(stone);
      } finally {
        busy = false;
      }
    }
    save(world);
  }

  function context(state: AppState) {
    const world = state.world;
    const reach = reachable(world, settings());
    return {
      current: world.lumen.stone,
      aimed: state.game.aim,
      reachable: reach.map((x) => ({ stone: x.stone, pos: x.pos })),
      lumenPos: placePos(world, world.lumen),
      previous: backChord(state, reach),
    };
  }

  async function sing(reactions: readonly Reaction[]): Promise<void> {
    const song = reactions.find((r) => r.kind === 'sing');
    if (!song || song.kind !== 'sing') return;
    if (song.pluck) {
      await deps.pluck(song.pluck.string, song.pluck.voicingId);
    } else if (song.voicingId) {
      const v = getVoicing(song.voicingId);
      if (v) await deps.strum(v, song.text);
    } else if (song.openString !== undefined) {
      await deps.pluck(song.openString, null);
    }
  }

  async function crossTo(stone: string, source: 'heard' | 'touch' | 'key'): Promise<void> {
    const state = getState();
    const r = cross(state.world, stone, source, settings());
    if (!r.moved) return;
    const to = getVoicing(stone);
    if (!to) return;
    const from = state.world.lumen.stone ? (getVoicing(state.world.lumen.stone) ?? null) : null;
    const bridge = encodeBridge(from, to);
    const said = reactionWords(r.reactions);
    const where = r.moved.via === 'sky' ? ` Lumen crosses the sky-bridge to ${ISLANDS[r.moved.to.island].name}.` : ' Lumen crosses.';
    const message =
      source === 'heard'
        ? `Sounds like ${to.displayName}.${where} ${said}`.trim()
        : `${to.displayName}: ${bridge.description}.${where} ${said}`.trim();
    // Sound starts first (called synchronously, inside the tap or key press; a heard strum already sounded on the
    // guitar), and Lumen sets off at once rather than after the audio and bookkeeping settle.
    const sound = source !== 'heard' ? deps.strum(to, `Playing ${to.displayName}`) : Promise.resolve();
    await apply(r, { source });
    announce(message);
    await sound;
    await arrivalSong(source);
  }

  /**
   * A creature sings once when Lumen arrives beside it (GAME-DESIGN §9): arriving by playing is the learner's intent, so
   * this is not auto-play on navigation (ADR 0017).
   */
  async function arrivalSong(source: 'heard' | 'touch' | 'key'): Promise<void> {
    const beside = (): string | null => {
      const world = getState().world;
      const t = currentTarget(world);
      // G2: an island whose mechanisms sing on arrival (a dark hearth, the telescope's ring, a star) answers the same way.
      if (t && (t.kind === 'lantern' || t.kind === 'note') && ISLANDS[world.lumen.island].singsOnArrival && world.lumen.stone) return t.lantern;
      // G3: the next stepping stone to rise hums once (once per stone: arriving again does not repeat it).
      if (t?.kind === 'steps') return t.voicingId && !stepsSung.has(`${t.puzzle}:${t.label}`) ? t.puzzle : null;
      if (!t || t.kind !== 'echo') return null;
      const spec = puzzleById(t.puzzle);
      if (!spec || spec.kind !== 'echo') return null;
      const stone = world.lumen.stone;
      return spec.earshot.includes(stone) || spec.perch === stone ? t.creature : null;
    };
    if (!beside()) return;
    if (source !== 'heard') await deps.settle?.(); // the crossing chord rings first
    const creature = beside(); // still there (the learner may have moved on meanwhile)
    if (!creature) return;
    const st = currentTarget(getState().world);
    if (st?.kind === 'steps') stepsSung.add(`${st.puzzle}:${st.label}`);
    await askTarget('request', creature);
  }

  async function strumHere(source: 'heard' | 'touch' | 'key'): Promise<void> {
    const state = getState();
    const stone = state.world.lumen.stone;
    if (stone === null) {
      // The threshold: the six open strings ring and every rune wakes.
      const sound = source !== 'heard' ? deps.strum(OPEN_STRINGS, 'Playing the six open strings') : Promise.resolve();
      let world = state.world;
      const reactions: Reaction[] = [];
      for (const [i, midi] of STANDARD_TUNING.openMidi.entries()) {
        const step = playNote(world, midi, i, source);
        world = step.world;
        reactions.push(...step.reactions);
      }
      dispatch({ type: 'GAME_FLARE', at: now(), heard: source === 'heard' });
      await apply({ world, reactions, moved: null });
      announce(reactions.length ? reactionWords(reactions) : 'The open strings ring. The bridge listens for Em.');
      await sound;
      return;
    }
    const v = getVoicing(stone);
    if (!v) return;
    const sound = source !== 'heard' ? deps.strum(v, `Playing ${v.displayName}`) : Promise.resolve();
    dispatch({ type: 'GAME_FLARE', at: now(), heard: source === 'heard' });
    const r = playHere(state.world, stone, source);
    await apply(r, { source });
    const said = reactionWords(r.reactions);
    // On screen the strum already said "Playing Em"; only what the world did in answer is added.
    if (source === 'heard') announce(`Sounds like ${v.displayName}. The lantern flares. ${said}`.trim());
    else if (said) announce(said);
    await sound;
  }

  async function stepBack(source: 'heard' | 'touch' | 'key' = 'touch'): Promise<void> {
    const state = getState();
    const trail = state.game.trail;
    const prev = trail[trail.length - 1];
    if (!prev) {
      announce('Nothing to step back to yet.');
      return;
    }
    const from = state.world.lumen;
    const world = placeLumen(state.world, prev, settings());
    const v = prev.stone ? getVoicing(prev.stone) : undefined;
    const message = source === 'heard' && v ? `Sounds like ${v.displayName}. Back to ${placeName(prev)}.` : `Back to ${placeName(prev)}.`;
    const sound = v && source !== 'heard' ? deps.strum(v, message) : Promise.resolve();
    await apply({ world, reactions: [], moved: { from, to: prev, via: 'back', bridge: null, cost: 0 } });
    announce(message);
    await sound;
    await arrivalSong(source);
  }

  function placeName(p: LumenPlace): string {
    const island = ISLANDS[p.island].name;
    return p.stone ? `${name(p.stone)} on ${island}` : `the threshold of ${island}`;
  }

  async function command(c: GameCommand): Promise<void> {
    const state = getState();
    switch (c.kind) {
      case 'aim': {
        if (c.stone !== null && !context(state).reachable.some((r) => r.stone === c.stone)) return;
        dispatch({ type: 'GAME_AIM', stone: c.stone });
        if (c.stone) {
          const to = getVoicing(c.stone);
          const from = state.world.lumen.stone ? (getVoicing(state.world.lumen.stone) ?? null) : null;
          if (to) announce(`Aiming at ${to.displayName}: ${encodeBridge(from, to).description}. Play it, or choose Go.`);
        }
        return;
      }
      case 'cancel':
        dispatch({ type: 'GAME_AIM', stone: null });
        announce('Aim cleared.');
        return;
      case 'cross':
        await crossTo(c.stone, c.source);
        return;
      case 'strum':
        await strumHere(c.source);
        return;
      case 'tilt':
        dispatch({ type: 'GAME_TILT' });
        announce(UNCERTAIN_TEXT);
        return;
      case 'hear': {
        const target = state.game.aim ?? state.world.lumen.stone;
        const v = target ? getVoicing(target) : OPEN_STRINGS;
        if (v) await deps.strum(v, `Hear ${v.displayName}`);
        return;
      }
      case 'back':
        await stepBack();
        return;
      case 'ask':
        await askTarget('request', c.target);
        return;
      case 'note': {
        let sound: Promise<void> = Promise.resolve();
        if (c.source !== 'heard' && c.string !== null) {
          // The open string when that is the note (a rune, or the threshold); else the string of the shape on screen.
          const stone = state.world.lumen.stone;
          const open = STANDARD_TUNING.openMidi[c.string] === c.midi;
          sound = deps.pluck(c.string, c.shape !== undefined ? c.shape : open || stone === null ? null : (state.game.aim ?? stone));
        }
        const r = playNote(getState().world, c.midi, c.string, c.source);
        await apply(r, { select: false, source: c.source });
        const said = reactionWords(r.reactions);
        if (said) announce(said);
        else if (c.source !== 'heard' && c.string !== null) announce(`Playing string ${6 - c.string}, ${noteName(c.midi)}`);
        await sound;
        return;
      }
      default:
        return; // map, where, describe and none are handled by the scene (or need the heard verdict)
    }
  }

  function heard(h: HeardChord): void {
    gestures.strum(h.time); // a strum cancels a half-made double-pluck: gestures never fire mid-chord
    const state = getState();
    // A sky-bridge onward to a discovery island: playing its far bridgehead chord carries Lumen across.
    const clear = h.identifiedId !== null && h.margin >= HEARD_CROSS_MIN_MARGIN;
    for (const exit of onwardExits(state.world)) {
      const chord = bridgeheadChord(exit);
      if (chord && chord !== state.world.lumen.stone && ((clear && h.identifiedId === chord) || (h.verdict === 'match' && h.expectedId === chord))) {
        announce(`Sounds like ${name(chord)}.`);
        void travel(exit.id);
        return;
      }
    }
    const c = commandForHeard(h, context(state));
    if (c.kind === 'describe') {
      if (state.world.lumen.stone === null) {
        void strumHere('heard'); // any strum at the threshold rings the open strings: the runes wake
        return;
      }
      const from = state.game.aim && h.expectedId === state.game.aim ? (getVoicing(state.world.lumen.stone) ?? null) : null;
      announce(verdictText(h.verdict, h.perString, h.expectedId, from));
      void missed();
      return;
    }
    if (c.kind === 'back') {
      void stepBack('heard');
      return;
    }
    if (c.kind === 'tilt') {
      void command(c).then(missed);
      return;
    }
    const before = state.game.reactions?.seq ?? 0;
    void command(c).then(() => {
      const r = getState().game.reactions;
      if (r && r.seq !== before && r.list.some((x) => x.kind === 'not-yet' && (x.target === echoCreature() || x.target === stepsPuzzle()))) return missed();
      return undefined;
    });
  }

  function echoCreature(): string | null {
    const t = currentTarget(getState().world);
    return t?.kind === 'echo' ? t.creature : null;
  }

  /** G3: the stepping-stones puzzle waiting where Lumen stands (its "not yet" counts toward an unasked hint). */
  function stepsPuzzle(): string | null {
    const t = currentTarget(getState().world);
    return t?.kind === 'steps' ? t.puzzle : null;
  }

  /** A not-yet or uncertain attempt at the current target: after a couple, Lumen offers the next hint unasked. */
  async function missed(): Promise<void> {
    const key = targetKey(currentTarget(getState().world));
    if (key === null) return;
    if (misses.key !== key) misses = { key, count: 0 };
    misses.count += 1;
    if (misses.count < MISSES_BEFORE_HINT) return;
    misses.count = 0;
    await help(true);
  }

  function heardNote(midi: number, time?: number): void {
    const state = getState();
    const string = openStringOf(midi);
    // A pluck a puzzle takes (a dark rune lighting) is the puzzle's, never half of a gesture.
    const consumed = playNote(state.world, midi, string, 'heard').reactions.length > 0;
    void command({ kind: 'note', midi, string: null, source: 'heard' });
    if (consumed) {
      gestures.reset();
      return;
    }
    const g = gestures.note(midi, time ?? now() / 1000);
    if (g) void gesture(g);
  }

  async function gesture(g: Gesture): Promise<void> {
    const string = g.kind === 'hear' ? 0 : g.kind === 'help' ? 5 : g.string;
    if (g.kind === 'choose') {
      await choose(g.string);
      return;
    }
    dispatch({ type: 'GAME_GESTURE', kind: g.kind, string, sign: null });
    if (g.kind === 'hear') await hearAgain();
    else await help(false);
  }

  /** "Hear it again": the creature, mechanism or target chord sings (the aimed stone first, else Lumen's chord). */
  async function hearAgain(): Promise<void> {
    const state = getState();
    const t = currentTarget(state.world);
    if (!state.game.aim && t) {
      if (t.kind === 'echo') return askTarget('request', t.creature);
      if (t.kind === 'lantern' || t.kind === 'rune' || t.kind === 'note') return askTarget('request', t.lantern);
      // G3: the next stone hums its chord.
      if (t.kind === 'steps') return askTarget('request', t.puzzle);
    }
    // G3: on the Loom, the song woven so far plays chord by chord (also once it is kept).
    const weave = ISLANDS[state.world.lumen.island].puzzles.find((p) => p.kind === 'weave');
    if (!state.game.aim && weave) {
      const route = weaveRoute(state.world, weave.id);
      if (route.length > 0) return singRoute(route);
    }
    await command({ kind: 'hear' });
  }

  /** G3: the Loom sings the woven route (each chord rings out before the next). */
  async function singRoute(route: readonly string[]): Promise<void> {
    announce(`The loom plays your song: ${route.map(name).join(', ')}.`);
    for (const id of route) {
      const v = getVoicing(id);
      if (!v) continue;
      await deps.strum(v, `Playing ${v.displayName}`);
      await deps.settle?.();
    }
  }

  /**
   * G3: keep the Loom's woven route as a song in the songbook (a real saved sequence with the same voicing ids). A song of
   * at least three stones solves the Loom, which completes lesson 7. Keeping the same route again changes nothing.
   */
  async function keepSong(): Promise<void> {
    const world = getState().world;
    const spec = ISLANDS[world.lumen.island].puzzles.find((p): p is WeaveSpec => p.kind === 'weave');
    if (!spec) return;
    const route = weaveRoute(world, spec.id);
    if (route.length < spec.min) {
      const more = spec.min - route.length;
      announce(`The loom needs ${more} more stone${more === 1 ? '' : 's'} before there is a song to keep. Walk them by playing their chords.`);
      return;
    }
    const saved = await deps.keepSong?.(route);
    if (!saved) return;
    const r = { ...keepWeave(spec, getState().world), moved: null };
    await apply(r, { select: false });
    announce(
      saved.created
        ? `“${saved.name}” is kept in Lumen’s songbook. ${reactionWords(r.reactions)}`.trim()
        : `This song is already in Lumen’s songbook, as “${saved.name}”.`,
    );
  }

  /** "Lumen, help": the next hint level appears and the target sings. */
  async function help(auto: boolean): Promise<void> {
    const state = getState();
    const world = state.world;
    const t = currentTarget(world);
    const lead = auto ? 'Lumen helps. ' : '';
    if (t?.kind === 'echo') {
      const r = ask(world, 'hint', t.creature);
      const reactions = [...r.reactions];
      if (!reactions.some((x) => x.kind === 'sing')) {
        reactions.unshift({ kind: 'sing', target: t.creature, voicingId: t.voicingId, text: '' });
      }
      const sound = sing(reactions);
      await apply({ world: r.world, reactions, moved: null }, { select: false });
      announce(`${lead}${reactionWords(reactions)}`.trim());
      await sound;
      return;
    }
    if (t?.kind === 'lantern') {
      const v = getVoicing(t.voicingId);
      const from = world.lumen.stone ? (getVoicing(world.lumen.stone) ?? null) : null;
      const { set, lantern } = lanternById(t.lantern);
      const label = lantern?.label ?? 'lantern';
      const dark = set?.words?.dark ?? 'dark';
      const level = nextLanternHint(t.lantern);
      const words = v
        ? `The ${label} is still ${dark}: it listens for ${v.displayName}. From ${from ? from.displayName : 'here'}, ${encodeBridge(from, v).description}.${level >= 2 && v.description ? ` Its shape: ${v.description}` : ''}`
        : '';
      const reactions: Reaction[] = [
        { kind: 'sing', target: t.lantern, voicingId: t.voicingId, text: '' },
        { kind: 'hint', target: t.lantern, level: 1, text: words },
      ];
      const sound = sing(reactions);
      dispatch({ type: 'WORLD', world, reactions, at: now() });
      announce(`${lead}${words}`.trim());
      await sound;
      return;
    }
    if (t?.kind === 'note') {
      const { lantern } = lanternById(t.lantern);
      const text = lantern?.hint ?? `Pluck the ${STRING_NAMES[t.pluck.string]} string.`;
      const reactions: Reaction[] = [
        { kind: 'sing', target: t.lantern, pluck: t.pluck, text: '' },
        { kind: 'hint', target: t.lantern, level: nextLanternHint(t.lantern), text },
      ];
      const sound = sing(reactions);
      dispatch({ type: 'WORLD', world, reactions, at: now() });
      announce(`${lead}${text}`);
      await sound;
      return;
    }
    if (t?.kind === 'rune') {
      const text = `The rune of the ${STRING_NAMES[t.openString]} string is still dark. Pluck that open string, or strum all six.`;
      const reactions: Reaction[] = [
        { kind: 'sing', target: t.lantern, openString: t.openString, text: '' },
        { kind: 'hint', target: t.lantern, level: 1, text },
      ];
      const sound = sing(reactions);
      dispatch({ type: 'WORLD', world, reactions, at: now() });
      announce(`${lead}${text}`);
      await sound;
      return;
    }
    // G3: the stepping stones and the Loom keep their hint levels in the world (the engine words them from the domain).
    if (t?.kind === 'steps' || t?.kind === 'weave') {
      const r = ask(world, 'hint', t.puzzle);
      const sound = sing(r.reactions);
      await apply(r, { select: false });
      announce(`${lead}${reactionWords(r.reactions)}`.trim());
      await sound;
      return;
    }
    if (t?.kind === 'choice') {
      const spec = puzzleById(t.puzzle);
      const text = spec?.kind === 'lanterns' && spec.choice ? spec.choice.prompt : `Play ${t.options.map(name).join(' or ')}.`;
      dispatch({ type: 'WORLD', world, reactions: [{ kind: 'hint', target: t.puzzle, level: 1, text }], at: now() });
      announce(`${lead}${text}`);
      return;
    }
    const signs = signposts(world, { tuner: tunerOffered(state) });
    const words = [
      'Play the chord engraved on a stone to cross to it.',
      previousStone(state) ? `Play ${name(previousStone(state))} to step back.` : '',
      signs.length && signpostsListen(world) ? 'To follow a signpost, pluck its string twice.' : '',
    ]
      .filter(Boolean)
      .join(' ');
    dispatch({ type: 'WORLD', world, reactions: [{ kind: 'hint', target: 'lumen', level: 1, text: words }], at: now() });
    announce(`${lead}${words}`);
  }

  function tunerOffered(state: AppState): boolean {
    return state.listening.tunerOffer && state.listening.status === 'live';
  }

  /** A signpost choice by double-plucking its carved string (A, D, G or B). */
  async function choose(string: 1 | 2 | 3 | 4): Promise<void> {
    const state = getState();
    if (!signpostsListen(state.world)) return; // plucks are rune input here
    const option = signposts(state.world, { tuner: tunerOffered(state) }).find((o) => o.string === string);
    dispatch({ type: 'GAME_GESTURE', kind: 'choose', string, sign: option?.id ?? null });
    if (!option) {
      announce(`No signpost here is carved with the ${STRING_GLYPH[string]} string.`);
      return;
    }
    if (option.kind === 'tuner') {
      announce('Opening the tuner.');
      return; // the scene opens the tuner when it sees this gesture
    }
    if (option.kind === 'songbook') {
      announce('Lumen opens the songbook.');
      return; // the scene opens the songbook when it sees this gesture
    }
    if (option.kind === 'map') {
      announce('Lumen unrolls the map of the archipelago. Play an island’s chord to travel there.');
      return; // the scene opens the map when it sees this gesture
    }
    if (option.kind === 'keep') {
      await keepSong();
      return;
    }
    await travel(option.id);
  }

  async function askTarget(kind: 'request' | 'hint', target: string): Promise<void> {
    const r = ask(getState().world, kind, target);
    if (r.reactions.length === 0) return;
    const sound = sing(r.reactions);
    await apply(r, { select: false });
    announce(reactionWords(r.reactions));
    await sound;
  }

  async function goTo(r: StepResult, label: string): Promise<void> {
    if (!r.moved) return;
    await apply(r);
    announce(`Lumen walks the mist to ${label}.`);
    await arrivalSong('touch'); // G3: a mechanism beside the arrival (the next stepping stone) hums once
  }

  async function travel(exitId: string): Promise<void> {
    const state = getState();
    const def = ISLANDS[state.world.lumen.island];
    const exit = def.exits.find((e) => e.id === exitId);
    if (!exit) return;
    const dest = ISLANDS[exit.to];
    if (dest.kind === 'legacy') {
      if (dest.lessonId) await deps.openDiscovery(dest.lessonId);
      return;
    }
    if (exit.kind === 'sky') {
      const target = reachable(state.world, settings()).find((x) => x.exitId === exit.id);
      if (target) await crossTo(target.stone, 'touch');
      return;
    }
    await goTo(walkMist(state.world, exitId, settings()), dest.name);
  }

  async function visit(island: IslandId): Promise<void> {
    const dest = ISLANDS[island];
    if (dest.kind === 'legacy') {
      if (dest.lessonId) await deps.openDiscovery(dest.lessonId);
      return;
    }
    if (island === getState().world.lumen.island) {
      announce(`Lumen is already on ${dest.name}.`);
      return;
    }
    await goTo(travelTo(getState().world, island, settings()), dest.name);
  }

  return {
    command,
    heard,
    heardNote,
    gesture,
    keepSong,
    ask: (t) => askTarget('request', t),
    hint: (t) => askTarget('hint', t),
    travel,
    visit,
    async skipIntro() {
      const r = skipIntro(getState().world, settings());
      await apply(r);
      if (!getState().settings.onboardingDone) await deps.updateSettings({ onboardingDone: true });
      announce(`Lumen walks the mist to ${ISLANDS.moss.name}. Every chord has a stone here.`);
    },
    follow() {
      if (busy) return;
      const state = getState();
      if (state.world.lumen.stone === state.currentId) return;
      const r = followChord(state.world, state.currentId, settings());
      if (!r.moved) return;
      dispatch({ type: 'WORLD', world: r.world, move: { ...r.moved, at: now() }, at: now() });
      save(r.world);
    },
    refresh() {
      const w = getState().world;
      const next = ensureWorld(w, settings());
      if (next === w) return;
      dispatch({ type: 'WORLD', world: next });
      save(next);
    },
    replay(world) {
      dispatch({ type: 'WORLD', world });
      save(world);
    },
    lessonDone(lessonId) {
      const island = (Object.keys(ISLANDS) as IslandId[]).find((id) => ISLANDS[id].lessonId === lessonId);
      if (!island) return;
      const flag = `done.${island}`;
      const w = getState().world;
      if (w.flags[flag]) return;
      const next = { ...w, flags: { ...w.flags, [flag]: true } };
      dispatch({ type: 'WORLD', world: next });
      save(next);
    },
    async load(s, seed, st) {
      let stored: unknown = null;
      try {
        stored = await s.repositories.world.get();
      } catch {
        stored = null;
      }
      const loaded = sanitizeWorld(stored);
      const world = ensureWorld(loaded ?? seedWorld(seed), layoutSettings(st));
      if (!loaded || world !== loaded) {
        try {
          await s.repositories.world.save(world as unknown as WorldRecord);
        } catch {
          // best effort
        }
      }
      return world;
    },
    get busy() {
      return busy;
    },
  };
}

