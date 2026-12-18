# ADR 0017: The game world (G1)

Status: Accepted (G1 vertical slice). Listening stays beta (ADR 0015/0016). Real-guitar accuracy is NOT YET
MEASURED. Every world interaction works by touch and keyboard too.

## Context

The owner said: "it needs to be like an actual game, not something you click around on." docs/game/GAME-DESIGN.md
turns Harmonia into a game played with your guitar. You stand on the chord you are playing. Neighboring chords are
stones across bridges. Playing a neighbor builds the bridge, and Lumen walks it. G1 is the first playable slice:

- the world engine;
- bridges;
- Lumen;
- the puzzle kit;
- persistence;
- the Moss Hollow hub;
- island 1, the Listening Arch;
- island 2, Lantern Bridge.

The world replaces Explore as home.

The owner waived approval check-ins, which includes the visual-review release gate in CREATIVE-DIRECTION. Every
decision below was taken autonomously and is recorded here for review. A human visual review of the world is still
recommended before a public release. See "Waivers" below.

## Decision

### Layers

| Layer | Where | Rule |
| --- | --- | --- |
| World model | `src/game/**` | Pure TypeScript, no React. It holds the island definitions, stone layout, bridge encoding, puzzle kit, input mapping, persistence sanitizing and text descriptions. Every musical fact comes from `src/domain` (`analyzeTransition`, `rankNeighbors`, pitch classes) applied to catalog voicings. |
| World controller | `src/app/world.ts` | The only place where world state changes. Effects run in a fixed order. First, sound starts inside the gesture and is not awaited. Next, the pure step runs: `cross`, `playHere`, `playNote`, `ask`, `walkMist`, `travelTo` or `followChord`. Then `WORLD` is dispatched, the selected chord is synced, the controller announces, and the world is saved. |
| Scene | `src/ui/game/**` | `GameWorld` holds the slim HUD (place, chord, the Menu glyph), the controller, the strings on screen, Lumen's speech bubble, the world-placed buttons and the keys. `PauseMenu` holds everything else. `WorldView` holds the camera, Lumen and gestures. `WorldArt` is the memoised SVG diorama. `WherePanel` is the text alternative. |

The app state gains two parts:

- `state.world` (a persisted `WorldState`);
- `state.game`, which is transient: aim, reactions, the current move for walk animation, tilt, flare and the back trail.

The reducer stays pure.

### World state (IndexedDB v2)

`WorldState` version 1 holds:

- `lumen` (island and stone);
- `hubStone`;
- `flags`;
- `companions`;
- `lanterns`;
- `home`;
- `discovered` (Moss Hollow stone positions, placed once and deterministically);
- `visitedStones`;
- `built` (bridge keys);
- `visited`;
- `introDone`.

Migration v2 adds a `world` object store and keeps every v1 record. On first load with no world record:

- completed discoveries become island flags (`done.<island>`);
- discovery 1 lights the runes and builds the arch bridge;
- discovery 2 lights the three lanterns and solves the set. No ending is invented, because the old scene did not record one.

Saved phrases and practice evidence stay in their own stores and are untouched. Detected evidence stays separate from
self-reported evidence (ADR 0016). `sanitizeWorld` drops unknown voicings, islands and malformed fields, so a damaged
record never crashes the world.

### Bridges and travel

- Stones are catalog voicings. Lumen's stone is the chord shown on the controller and on the strings on screen.
- The reachable stones are `rankNeighbors` under the learner's Settings filters, up to 5, and these are the ghost bridges.
- Bridge drawing:
  - planks = fingers that move (`analyzeTransition().movementCount`);
  - beads = common tones;
  - sag = cost.
- A bridge is ghost until crossed, then solid (`built`).
- Crossing:
  - **Heard:** a verified match of the expected stone, or an identification with margin ≥ 0.15 (`HEARD_CROSS_MIN_MARGIN`, the engine's naming rule) that names a reachable stone, crosses immediately. `uncertain` tilts Lumen's head and never counts as an error.
  - **Touch:** tap a stone to aim (silent preview on the instrument and the aim card), then Go, or tap it again. Tap-again-to-cross is a G1 decision. It keeps one-handed phone play to two taps on the same target.
  - **Keys:** arrows aim, Enter crosses, Space strums, H hears, M toggles the map, Backspace or B steps back, I opens "Where am I", Escape cancels, Shift+arrows pan.
- Every crossing plays the destination chord on screen, unless it was heard. A heard chord never makes the app play over the learner, and the app's own sound mutes listening (ADR 0016).
- Walk timing: 500–900 ms, scaled by bridge length, eased with `easeInOut`, and never blocking. A new command finishes the previous walk at once.
- Reduced motion: Lumen fades, and the camera cuts.

### Guitar-only play (GAME-DESIGN §9, owner requirement 2026-12-17)

After one tap per session, the slice is completable with listener events alone. Touch and keys remain equivalent
alternatives; nothing requires them. The pure parts are in `src/game/gestures.ts` and `src/game/guitar.ts`; the
controller (`src/app/world.ts`) applies them.

- **The session's one tap.** While listening is not live, on first run or for a learner who turned listening on, the
  world shows "Tap anywhere, then pick up your guitar". Any tap in the game counts, and so does any key except Tab,
  Shift and Escape: a capture-phase handler on the game root opens the microphone and unlocks sound inside that
  gesture, and the tapped control still acts. The Menu glyph (and the pause menu), "Play on screen instead", the beta mark,
  "Skip intro" and "Close map" are exempt, so the learner can look at Settings or choose touch without opening the
  microphone. This is still
  "the microphone opens only after a tap" (ADR 0016). The tap is just no longer restricted to one button.
  **Consequence:** on first run, the first tap on the title screen opens the microphone and unlocks sound in the same
  gesture, so two `AudioContext`s exist from the first sound: the engine's playback context, and the listener's capture
  context (`src/audio/listen/capture.ts`). They are deliberately not shared. Capture runs at the device's input rate
  with no output routing, and the self-mute rule (ADR 0016) already keeps the two from hearing each other, so merging
  them would couple the sampled voice to the listener for no gain. The e2e "first sound in one tap" now starts from "Play on
  screen instead" (which never asks for the microphone) and expects exactly one context; the guitar-only specs cover
  the one-tap path. In emulated WebKit the listener creates its context, finds no capture support and reports
  listening unavailable.
- **No aiming.** Every stone in reach carries its fingering, engraved on the stone (`MiniFingering`): dots, open
  rings and muted crosses, mirrored for left-handed players. A heard chord that clearly names a reachable stone
  crosses, as before.
- **Stepping back.** The stone Lumen came from (the top of the step-back trail) is always reachable. If the neighbor
  filters would hide it, it is drawn anyway with its fingering (`data-role="back"`), and it is added to the
  listener's candidates. Playing it steps back: the trail pops, and the app plays nothing over the guitar.
- **The creature sings on arrival.** When Lumen arrives within earshot of an unsolved echo creature by crossing or
  stepping back (heard, touched or keyed), it sings its chord once. After an on-screen crossing it waits for that
  chord to ring out first, up to 900 ms. **Interpretation:** arriving by playing is the learner's intent to approach
  the creature, so this is a response to a musical action, not auto-play on navigation. Loading, mist walks and map
  travel never make anything sing. Nothing sounds on mount.
- **Double-pluck gestures** (`createGestureDetector`): the same open string plucked twice, 0.12–1.5 s apart, on the
  listener clock.
  - Low E: hear it again (the creature, the next dark lantern or rune, else the aimed or current chord).
  - High E: "Lumen, help". The next hint level appears and the target sings at every level. For lanterns the hint
    is the bridge words from where Lumen stands; for the ending it is the choice prompt.
  - A, D, G, B: choose that signpost option.

  Gestures never fire mid-chord: a heard strum cancels a half-made gesture and opens a 0.6 s quiet window, and any
  other note in between breaks the gesture. A pluck that a puzzle consumes (a dark rune lighting) never counts as
  half of a gesture.
- **Signposts** (`signposts()`) replace the mist-path row. Each option is carved with a string glyph and can be
  chosen by double-plucking that string or by a tap. Options, in order:
  1. the sky-bridge onward to a discovery island;
  2. the mist paths (in Moss Hollow, the four next islands not yet visited, in journey order; they are shown there
     only while listening, and by touch the seven paths stay on the map);
  3. the tuner offer, when listening has offered it and there is room.

  At most four options. **Interpretation:** while the arch runes are dark at the threshold, signposts ignore plucks,
  because a single pluck there is rune input. A strum wakes every rune, so a guitar-only player is never stuck.
  Signposts then listen again. Each sign's guitar instruction is its accessible description.
- **Onward by playing.** A sky-bridge to a discovery island has a far bridgehead chord: the first reference chord of
  that discovery (Am for the Color Garden). It is engraved on the signpost and added to the listener's candidates.
  Playing it crosses, which opens the discovery.
- **Hints arrive by themselves.** After two not-yet or uncertain attempts at the same target (`MISSES_BEFORE_HINT`),
  Lumen offers the next hint unasked ("Lumen helps. …"). The count resets when the target changes.
- **Framing for the guitar-only HUD:** the Hummer's "Hear it again" and "Hint" buttons live in Lumen's speech
  bubble, so they never cover the Hummer perched above Em. The runes are framed as `loose` interest: they are kept in
  view but do not force the spacing zoom floor. The Hummer is `far`, so the camera leans toward it when it cannot
  fit. Lumen's own stone clears the measured bottom HUD, unless that would push a sky-bridge's far
  stone off the top.
- **The camera** pulls back toward the map while Lumen walks a sky-bridge (`skyFrame`): both bridgeheads stay in view,
  never closer than the gameplay zoom nor further than the archipelago overview.
- **Teaching.** The gestures are taught where they first become useful, never in a manual:
  - the Hummer invitation: "Low E twice: hear it again. High E twice: Lumen helps.";
  - the signposts: a tiny carved caption, "pluck its string twice", on the first board (first few islands only);
  - the "Hear it again" and "Hint" buttons, which show "low E ×2" and "high E ×2";
  - a short acknowledgement after every gesture, for example "High E twice: Lumen, help".
- **Not in G1:** "keep this song" and "home and departure" (Twin Hearths) belong to islands that are still legacy
  discoveries. Their signposts and chord choices come with G2. Inside a legacy discovery scene, the R3 controls
  still need touch.

### Game presentation (lead review, 2026-12-17)

The lead's review of the first G1 build: "it needs to feel like a game, not an app with a game inside it." Decisions:

- **No app chrome in the world.** The bottom dock (Back, Hear, Play, Practice, Add, Notes), the phrase ribbon and
  the five-glyph top bar are gone from the world. One small pause glyph ("Menu", top right; Escape also opens it)
  opens a game-style pause menu (`src/ui/game/PauseMenu.tsx`, a modal `Sheet`): Resume, Map, Where am I, Enable or
  Mute sound, Listening (status, start or stop, the Beta label, the privacy line, the headphones tip), Tune my
  guitar, Strings on screen, Practice (the current chord, or "Practice X to Y" while aiming), Library (the songbook)
  and Phrase, note practice when enabled, Settings, and Skip intro on first run. Keyboard shortcuts are unchanged.
- **Add-to-phrase moved.** There is no global Add button. Chords are added in the phrase scene (its "Add X" adds
  the chord Lumen stands on); G3's Loom will own composition.
- **The world has the screen.** The fretboard is now a compact *controller*: the chord shape being asked for
  (a dark lantern's chord, the sky-bridge's far chord, the first bridge, or Lumen's stone), or the aimed stone's
  card (shape, bridge words, Go, Hear it, Compare, Cancel aim). It floats over the bottom of the world. The full
  neck ("Strings on screen", `#world-neck`) opens only in Play-on-screen mode, after a refused microphone, or when
  the player opens it; on phones it takes at most 30 % of the height (16 rem), so the world keeps 70 %; beside the world when
  wide or sideways (the world keeps 73 % at 1440 × 900). With the neck closed the world is the whole screen: a slim
  place line at the top, and the controller (74 px tall at 390 × 844, about 7 % of the screen's area).
- **A closer camera.** `playZoom = clamp(min(vw / 396, vh / 600), 0.5, 1.45)`. Lumen (67 world units) is 64 px tall
  on a 390 px phone and 96 px or more on desktop. Stones carry their engraved shape at about twice the old size
  (56 px wide). `frameScene` frames Lumen and the stones in reach first (strict floor 0.98 of the gameplay zoom);
  if they do not fit it may pull back to 0.8 (`MIN_FRAME_FRACTION`), and far interest (the Hummer, a sky-bridge's far
  end, signposts) is leaned toward only when the near points already fit. **Trade-off:** on Lantern Bridge at
  390 px all three stones need the stretch floor, so Lumen is about 52 px there; elsewhere it stays at 64 px.
- **Physical signposts.** Signpost options are wooden boards on a post planted on the island (the sky-bridge's
  beside Lumen, mist paths at the island's port), each carved with its string letter (A, D, G, B), a destination and
  ≋ for mist. The HUD chips are gone. A tiny caption, "pluck its string twice", teaches the gesture on the first
  islands.
- **Narration in the world.** Lumen speaks in a parchment speech bubble with its face: the invitation, reactions
  (a tilt, a gesture, a caption) and the Hummer's "Hear it again" and "Hint". The headphones tip is one of Lumen's
  lines, once per session (auto-dismissed after 12 s), and also lives in the pause menu's Listening section.
- **The listening mark.** "Listening · BETA" left the world: a small ear glyph beside Lumen's lantern glows with
  the input level while listening (dim while the app sings and listening self-mutes). The beta label and
  `LISTENING_LABEL` are on the title screen and in the pause menu's Listening section (ADR 0015/0016 still hold:
  the label is on every surface where listening is started or explained).
- **A title screen.** First run opens full-screen on the Listening Arch with HARMONIA in the display face, "Tap
  anywhere, then pick up your guitar" and a small "Play on screen instead". No card UI.
- **Juice**, every piece skipped under reduced motion and timed to the audio clock where it answers sound:
  resonance rings from Lumen's stone on a strum (two amber ellipses, started at the strum's `due` time), sparks
  running along the bridge planks as Lumen walks, the lantern flare, a 5 % camera push-in on crossing a bridge, and
  a spark as each rune ignites. They are Web Animations on a separate effects layer, not React state.
- **Practice** is in the pause menu (it cannot be folded into the world without a timer-free target loop that G2
  will design with the islands' quests).

### Camera and map

- **Framing (`frameScene`):** the camera fits Lumen, the reachable stones and (until it is befriended) the Hummer between the HUD's measured top and bottom. It zooms out to at most 60 % of the gameplay zoom. On a small phone it zooms in up to 60 % beyond the gameplay zoom, so that no two controls overlap. A sky-bridge's far stone is kept in view when it fits; otherwise the camera leans toward it as far as it can while Lumen stays on screen.
- **No overlapping controls:** the view clips (`overflow: clip`) rather than scrolling, and keyboard focus on an off-screen control pans the camera to it. Lantern Bridge's lanterns are buttons on their glass, in the world. While "Where am I" is open, the world's controls are `inert`, because the panel's list stands in for them.
- The framing numbers changed with the lead review; see "Game presentation" below.
- One world layer, moved by a CSS `translate3d … scale` written from `requestAnimationFrame`. React does not re-render per frame.
- The camera eases toward Lumen, leaning toward the reachable stones.
- Drag pans. After 4 s idle, the camera returns to Lumen.
- Pinch, ctrl-wheel or M zooms out to the archipelago map, which replaces the R3 atlas. Each island on the map is a button.
- HTML controls placed in world coordinates are counter-scaled by `--inv` so they stay at least 44 px.

### Puzzle kit (`src/game/puzzles`)

Puzzles are declarative `PuzzleSpec` data with these kinds:

- `echo`
- `lock`
- `lanterns`
- `bass-steps`

They react to `GameEvent`s:

- `chord` (with `source`: heard, touch or key);
- `note`;
- `request`;
- `hint`;
- `arrive`.

Conditions are musical properties computed from voicings:

- `voicing`
- `retainsOpen`
- `bass`
- `movedFingers`
- `containsPc`
- `openString`
- `notePc`
- `flag`
- `atStone`
- `all`, `any`, `not`

Effects:

- `setFlag`
- `befriend`
- `lightLantern`

`reducePuzzles(specs, world, event, ctx)` returns the new world plus `Reaction`s, which feed announcements, visuals and
requested songs. Every spec names a `bypass` mist exit, which is always visible and always open. Nothing locks the
world.

### Content in G1

| Island | Content |
| --- | --- |
| Moss Hollow (hub) | Em and its neighbors. Stones are discovered as they come into reach. |
| Listening Arch (island 1) | The first run. Six rune lanterns, one per open string, lit by plucks, string touches or one strum. Then Em raises the first bridge. Then the Hummer, an echo creature, sings Em7, and answering it befriends it. It then follows Lumen as a companion, and a sky-bridge rises from Em7 to Lantern Bridge. |
| Lantern Bridge (island 2) | Dsus2, D and Dsus4 lanterns. Then a choice of ending (Dsus2 or Dsus4; either is fine). Then a sky-bridge onward to the Color Garden. |
| Islands 3–7 | Legacy. Visiting one opens its R3 discovery scene, with "Back to the world". G2 and G3 will rebuild them as world islands. |

All examples are original. There is no song content.

### Integration

- The route is `'world'` and is home.
- In the world there is no top bar: the pause menu (the corner Menu glyph, or Escape) holds the Archipelago map,
  Library and Phrase. The other scenes keep their top bar with the map glyph and an explicit Back.
- Settings, Practice and the Tuner stay as overlays, opened from the pause menu.
- The R2 Explore scene and the R3 atlas remain in the code for now. They can still be reached by route, and their tests still run, but they are no longer in navigation. They will be deleted once G2 no longer needs their pieces.
- First run starts at the Listening Arch on a title screen (see "Game presentation"):
  - HARMONIA in the display face;
  - "Tap anywhere, then pick up your guitar" (the session's one tap; any tap in the game counts, see Guitar-only play);
  - "Play on screen instead", with the beta mark;
  - "Skip intro" in the corner.

  A returning learner (`onboardingDone`) starts in Moss Hollow.

### Island registries (for G2 and G3)

- `src/game/islands/registry.ts` (`REGISTERED_ISLANDS`): an authored island is data in `src/game/islands/<id>.ts`
  (an `IslandDef` with its `PuzzleSpec`s, `kind: 'authored'`), registered with one line. `islands.ts` merges the
  registry over its built-in entries, so `ISLANDS[id]` is the authored island everywhere. Island files import
  from `../islands` with `import type` only, so there is no import cycle.
- `src/ui/game/islands/registry.ts` (`ISLAND_MECHANISMS`): an island's in-world mechanisms are a React component
  (`IslandMechanisms`, props `world`, `game`, `run(command)`, `live`, `reducedMotion`) in
  `src/ui/game/islands/<id>/`, registered with one line. GameWorld draws it in the world layer while Lumen is on
  that island. `WorldAnchor` places its controls at world points, counter-scaled to stay 44 px.
- The `IslandDef` and `PuzzleSpec` types are unchanged.

### Accessibility

- The world is a `group` with `aria-roledescription="game world"` and a label saying where Lumen is.
- Every stone, rune, lantern, creature, island and signpost board is a real button with a full sentence name, for example "Em7: 1 finger moves (ring finger lifts from the D string), keeps E, G, B."
- The "Where am I" panel (I key, or the pause menu) lists the place, the chord, the nearby chords with Aim and Go buttons, the things around with their actions and hints, and the keys.
- Reactions are announced politely.
- Targets are at least 44 px.
- The world and the five legacy discoveries are axe-clean at moderate impact and above.
- There is no horizontal overflow at 320 px.

- Every control the lead review removed from the screen has an equivalent: strum (the controller's glyph, a tap
  on Lumen's stone, Space), cross (tap a stone twice, Go, Enter), step back (tap the stone Lumen came from, B), hear
  (the controller's "Hear it", tapping a creature or lantern, H), the map (pause menu, M, pinch), Where am I (pause
  menu, I), sound, listening and the tuner (pause menu).

## Waivers recorded

- **Visual-review gate (CREATIVE-DIRECTION):** waived by the owner's standing instruction. The agent produced and checked screenshots against the art bible instead (docs/game/g1/). A human review is still recommended.
- **Approval check-ins:** waived. The following were decided without approval:
  - tap-again-to-cross;
  - the 0.15 identification margin for heard crossings;
  - the guitar-only interpretations listed under "Guitar-only play" below;
  - the legacy treatment of islands 3–7;
  - keeping Explore and Atlas reachable only by route.

## Consequences

- Islands 1 and 2 replace discoveries 1 and 2 in play. Their discovery scenes are reachable only through the old atlas route, which is not in navigation.
- The world adds about 200 KB of SVG art (`public/art/game-kit.svg`, precached for offline use). WebKit ignores gradients inside externally referenced symbols, so the kit uses flat fills only.
- Real-guitar accuracy of heard crossings is not measured. The manual tests in docs/testing/MANUAL_TESTS.md section G cover it.

## G4 polish (2026-12-18)

The owner waived approval check-ins, so these were decided autonomously and are recorded here for review.

- **Static art is drawn from standalone symbol files.** WorldArt and the island sprites used to place hundreds of
  `<use href="sheet.svg#symbol">` elements. Each one cloned a shadow tree, and Chromium's layerization
  (`PaintArtifactCompositor::Update`) dominated every camera frame. `scripts/art/standalone-symbols.mjs` writes each
  symbol as its own file (`public/art/sym/<id>.svg`, plus colour variants for `currentColor` symbols). The world
  draws them with `<image>` (`src/ui/game/symbols.tsx`). The camera's counter-scale `--inv` moved from the world
  layer to the overlay, so a zoom no longer restyles the art. The numbers are in docs/game/G1-PERFORMANCE.md ("G4").
  Re-run the script after changing the game kit or an island sheet; `symbols.test.ts` fails if a file is missing or
  stale.
- **Edge pins.** A stone in reach (on Lumen's island), the stone Lumen came from (also across islands) and a
  signpost that the camera cannot frame are pinned to the nearest screen edge, inside the HUD margins
  (`WorldView.pinEdges`). They use the CSS `translate` property, so React's transforms are untouched. Stones get an
  amber chevron pointing to where they really are. A pin slides along its edge, then inward, to avoid:
  - other controls, Lumen and the island's own buttons;
  - notices marked `data-pin-avoid` (Lumen's tip, the moment toast).

  A signpost that is on screen but covers a stone or Lumen is nudged in the same way, with no arrow. On a crowded
  small screen, a signpost that finds no free spot stays where it stands rather than cover a control. Its paths
  still work by plucking the string carved on it.
- **The camera never pulls back below 92 % of the play zoom** (`MIN_FRAME_FRACTION`, was 80 %), so Lumen is at least
  about 60 px tall on a phone. Stones that still do not fit are pinned instead.
- **On phones, three or more signpost boards hang in two columns,** so a crowded island (the Loom) keeps its stones
  in view.
- **The moment chip is a toast above the controller,** no longer next to the island title, which it used to cover
  on desktop.
- **The pre-game scenes are gone.** The Explore, atlas, discovery, Library and Phrase scenes, their art and their
  generators (`journey-art.mjs`, `library-art.mjs`, `phrase-art.mjs`) were removed. Every route renders the world,
  and the library and phrase routes open the songbook. Their tests were ported to the game (listening UI, App
  shell) or dropped where the scene they tested no longer exists. Pure helpers that are used and tested were kept.
