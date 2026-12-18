# Harmonia: the game (owner direction, 2026-12-17)

> Owner: "it needs to be like an actual game, not something you click around on."

The redesign gave us an illustrated world, but it still behaves like an app: screens, menus, cards and
buttons. This document turns it into a **game you play with your guitar**: a continuous world, a
character you guide, places that react, puzzles you solve by playing, and a world that changes because
of what you played. The project rules still bind.

**Binding constraints**, from PRODUCT.md, CURRICULUM.md, CREATIVE-DIRECTION.md and AGENTS.md:
- No points, streaks, lives, leaderboards or time pressure.
- No confetti.
- No forced lessons: every puzzle can be bypassed.
- No auto-play without intent.
- No soundtrack competing with the guitar.
- Musical correctness first.
- Original content only.
- Accessibility and touch are acceptance criteria.
- The manual and touch path stays.

The reference points are Monument Valley, Amanita Design and Alto: exploration-puzzle games where
progress *is* the world changing. They are not score games.

## 1. Fantasy and core loop

You are guiding **Lumen**, a small lantern-bearer, across a drifting archipelago whose bridges were
made of sound and have gone quiet. **Your guitar is the controller.** Every chord you play is a place
Lumen can stand. Every change of chord is a bridge Lumen can cross.

The core loop is hear → see → play → change → compare, made physical:
1. **Hear.** Places, creatures and mechanisms *sing* chords, on request or when you approach them.
2. **See.** The instrument (the controller) shows the shape of the stone Lumen is aiming at. The
   bridge's planks show which fingers move, and its rails show which strings keep ringing.
3. **Play.** You strum, by listening (primary) or on the on-screen strings (fallback).
4. **Change.** A matching strum builds the bridge, and Lumen walks across. The world reacts.
5. **Compare.** Lumen can step back. Puzzles contrast two chords that differ by one finger.

## 2. The world: one continuous space, no screens

- **The archipelago is the app.** There is no separate Explore, Journey or Library screen. One
  pannable diorama holds seven islands, the regions from R1 and R3. A smooth camera follows Lumen.
  Pinch, scroll or press the map key to zoom out to the whole archipelago; this replaces the atlas.
  Zooming back in returns to Lumen.
- **Chord stones.** Each island holds standing stones, one per voicing used there. The stone Lumen
  stands on is the current chord. Its neighbors (from `rankNeighbors`, the same filters and
  determinism) are nearby stones, joined by **ghost bridges** that become solid when played.
- **Bridges encode the transition.** One plank lights per finger that moves, and the rails glow for
  retained common tones. The bridge's length or sag follows the transition cost. This is the
  constellation path from R2, made into terrain.
- **Islands connect.** Solving an island's central puzzle raises the sky-bridge to the next island,
  but the mist path ("walk around") is always available. Nothing is locked, so PRODUCT.md's bypass
  rule is kept.
- **Persistent world state.** Lit lanterns, raised bridges, companions found, plants grown and
  Lumen's position all survive reloads, through an IndexedDB migration. Returning shows the world
  exactly as you left it.

## 3. Verbs: what you do

| Verb | Input (listening / touch / keyboard) | Effect |
|---|---|---|
| Strum the current chord | Strum / swipe the strings / Space | Lumen's lantern flares; the stone resonates; nearby mechanisms tuned to it respond |
| Aim at a neighbor stone | Look at it, or tap it, or press arrow keys | The instrument previews its shape; a ghost bridge appears; "Hear it" sings the chord |
| Play the neighbor chord | Strum it / swipe / Enter | The bridge solidifies (planks = moved fingers) and Lumen walks over. This commits the transition |
| Step back | Play the previous chord / Back key | Lumen returns, for comparing |
| Ask to hear | Tap a creature or mechanism / H | It sings its chord. Nothing auto-plays |
| Answer | Play a chord after something sang | Echo puzzles: a match makes the creature respond |

Listening verdicts from L2 drive everything. `uncertain` gives "Lumen tilts their head: strum
again", never failure. When the listener can't hear, touch and keyboard do exactly the same things.

## 4. Puzzle and mechanism kit (declarative, reusable)

Each puzzle is data: triggers on played or heard chord events, conditions over musical properties
computed by `src/domain`, and effects on world flags. All of it is unit-testable without the UI.
- **Echo creatures (Hummers).** A small creature sings a chord when asked. You answer with the same
  chord, and it brightens and follows Lumen as a companion. Hints build up progressively: hear it
  again, show the string changes, then show the shape. This is ear training without pressure.
  Companions trail Lumen and glow when you play "their" chord later.
- **Resonance locks.** A gate opens for any chord with a stated *property*, such as "keeps the high E
  ringing open", "has B in the bass" or "moves only one finger from here". Several chords solve each
  one, so the player explores rather than memorising.
- **Lantern sets.** A row of lanterns, each tuned to a chord, lights when that chord is heard. This
  is the Dsus2/D/Dsus4 bridge.
- **Stepping stones by bass.** Stones rise in the order of the bass notes played (G → B → E).
  Height maps to pitch.
- **One-finger mist maze.** Only one-finger bridges hold in the mist. Find a route from Em to a
  target stone. The routes come from the real neighbor graph, so the puzzle is exactly the harmony.
- **Instruments in the world.** A telescope aligns between Cmaj7 and C (listen to B → C). The Loom
  weaves the route you walk into a phrase that Lumen carries as a song.
- **Choices with consequences.** Home and departure: choose Em or G as home, and your camp is built
  on that island. It changes the world's look and is not judged.

## 5. The seven islands (the curriculum, now as places)

1. **The Listening Arch.** Wake the arch by plucking open strings: each lights a rune. Play Em, and
   the first bridge forms. The first Hummer sings Em7; answering it is the first-60-seconds moment
   (Em → Em7, lift one finger).
2. **Lantern Bridge.** Light the Dsus2, D and Dsus4 lanterns. Choose which ending the bridge keeps.
   The one-finger and two-finger truth is shown on the planks.
3. **The Color Garden.** Flowers open for Am, Am7 and A. A resonance lock wants "a chord with one
   finger lifted from Am", which is Am7. Never Am → Asus2 as a one-finger move.
4. **Twin Hearths.** Em and G islets. Choose home, and the camp is built there.
5. **The Observatory.** Align the telescope by playing Cmaj7 then C. The B → C note opens the sky.
6. **The Falling Stones.** Raise the stones with bass G → B → E. The optional F# path uses the
   verified-or-flagged D/F# shapes, with honest copy.
7. **The Loom.** Walk a route of 3–4 stones. The loom weaves it into a song in Lumen's songbook.
   The songbook replaces the Library, and you can replay it, rename it and play it along.

The free-roam island (Moss Hollow, the R2 scene) is the hub. Every chord in the catalog has a stone
somewhere, so free exploration of the whole harmonic graph is always possible.

## 6. Game feel

- Lumen and the camera move with eased, physical motion. Walking a bridge takes 500–900 ms and
  never blocks input: a new strum queues or redirects.
- Strings vibrate and the world's lights pulse on the audio clock, using `audibleLead()` and the
  listener's event times. Sound effects come only from the guitar synth: stones resonate with the
  chord's own notes. No music bed.
- Responses are immediate (under 100 ms visual acknowledgement of a strum), even before the verdict
  arrives.
- Under reduced motion, the camera cuts, Lumen fades between stones, and highlights are static.

## 7. Accessibility equivalents

- **"Where am I" panel.** A semantic version of the world: the current island and stone, reachable
  stones with their transition descriptions, nearby things (creatures, locks, lanterns) with their
  states, and the actions available. All of it is reachable by keyboard.
- **Keyboard.** Arrows aim, Enter plays or moves, H hears, M opens the map, Space strums.
- **Announcements.** Live announcements for every world reaction.
- **Visuals.** Targets ≥44 px, AA contrast, no meaning carried by colour alone, no horizontal
  overflow at 320 px.

## 8. Build order

- **G1, vertical slice.** The world engine: camera, Lumen, stones and bridges from the domain,
  traversal by playing (listening, touch, keyboard), the puzzle kit and world state with
  persistence. Islands 1–2 and the Moss Hollow hub fully playable, replacing Explore as the home.
- **G2 and G3, content**, built in parallel: islands 3–5, then islands 6–7 with the songbook, the
  zoomed-out map, and the removal of the leftover screen UI.
- **G4, polish and verification.** An independent critic, game feel, performance, accessibility and
  docs.

## 9. Guitar-only play (owner requirement, 2026-12-17)

> Owner: "it should be entirely playable with just the guitar."

The whole game must be completable with the guitar as the only input after the session starts. That
means no taps, clicks or keys, and it covers moving, hearing, puzzles, choices, hints, island travel
and bypassing. Touch and keyboard remain equivalent alternatives, because accessibility requires
them, but they are never required.

- **One unavoidable tap, then you play.** Browsers allow microphone capture and audio playback only
  after a user gesture, so each session starts with one tap or key press ("Tap anywhere, then pick
  up your guitar"). Nothing after that needs the screen.
- **You never aim; you play.** Every reachable stone shows its chord as a mini fingering engraved on
  the stone, readable from the screen. Playing that chord crosses. The stone Lumen came from is
  always reachable and visible, so you step back by playing the previous chord.
- **Asking to hear.** A creature or mechanism sings its chord once when Lumen arrives beside it.
  Arriving by playing counts as intent, so this is not auto-play on navigation. To hear it again,
  use the hear gesture.
- **Gesture vocabulary.** Gestures are built from double-plucks: the same open string plucked twice
  within about 1.5 s. Single notes are detected far more reliably than chords, and single plucks stay
  free for puzzles such as the rune strings.
  - Double-pluck the low E: hear it again. The current creature, mechanism or target chord sings.
  - Double-pluck the high E: "Lumen, help". The next hint level appears, and the target sings.
  - **Signposts** sit at forks, such as the mist path, the sky-bridge, "keep this song" and the tuner
    offer. Each choice is carved with a string glyph (A, D, G or B). Double-pluck that string to
    choose it. Signposts are diegetic objects in the world, not menus.
- **Hints arrive by themselves.** After repeated not-yet or uncertain attempts at the same target,
  the next hint level appears unasked. Nothing gets locked or punished.
- **Choices are chords.** Home and departure, the bridge ending, and the lantern order are all chosen
  by playing the chord of the choice.
- **Travel.** Every journey happens by playing:
  - when a sky-bridge rises, its far bridgehead stone shows a chord, and playing it carries Lumen
    across;
  - a mist path is taken through its signpost;
  - the map zooms out automatically while Lumen is on a sky-bridge.
- **Acceptance test.** An e2e run starts with one tap, then completes the first two islands and
  crosses to the next using only scripted listener events (strums, chords, notes). There are no
  further clicks or keys. Gesture detection is unit tested, including the double-pluck window, and
  checked so that it never fires in the middle of a chord.
