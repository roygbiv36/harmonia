# ADR 0020: The Falling Stones, the Loom and the archipelago map (G3)

Status: Accepted (G3). The owner waived approval check-ins (memory: no approval check-ins), so these decisions were
taken without review and are recorded here for review. Listening stays beta (ADR 0015/0016); real-guitar accuracy is
**not yet measured**. Every guitar action below also works by touch and keyboard.

## Decisions

1. **The Falling Stones (lesson 6) is a `bass-steps` puzzle.** The stones G (320003), G/B (x20003) and Em rise in that
   order.
   - Each stone's height comes from the domain: the bass MIDI note of its sounding notes (`bassNote`), measured from a
     chasm floor at D2 (38). That gives B2 47 > G2 43 > F#2 42 > E2 40, so the heights are never hand-placed.
   - The spec gained optional `voicings`, templated `hints`, `quietFor` and `quiet`.
   - Hints escalate in three steps: the bass name and where it lies, the finger change, then the full shape. A wrong
     stone answers "not yet" in words and counts as a miss, so hints arrive by themselves after two misses.
   - The optional F# path is a separate, optional, quiet `bass-steps` puzzle: G → D/F# (`dfs-partial` is the easier
     shape) → Em. The main puzzle stays quiet for F# (`quietFor`).
   - Its copy says plainly that neither D/F# shape has been checked on a real guitar.
2. **The Loom (lesson 7) is a new `weave` puzzle kind.**
   - The route is the stones walked on the island (3–4, sliding). Stepping back and walking a different last stone
     changes the ending.
   - Keeping the song (the A signpost, double-pluck A) saves a real `Sequence` through `repositories.sequences`, then
     sets `loom-weave.kept` and solves the lesson. The lesson's completion drives the first-phrase marker through the
     existing `phrase-saved` award.
   - The song id is deterministic from the route (`loom-<fnv>-<n>`), so keeping the same song twice does not make a
     copy.
3. **The Loom's sky-bridgehead is C, not G.** The bridgehead must not also be a stone on the source island, or
   `findReachable` would pick the local stone. G is a Falling Stones stone, so the bridge lands on the Loom's C. The
   observatory's sky-bridge to the stones (G2) needs the same rule: its landing must be a stone that is not on the
   observatory.
4. **Signposts gained `keep`, `songbook` and `map`.**
   - On an island with a weave puzzle, A keeps the song and D opens the songbook.
   - On the hub (Moss Hollow), the last string (B) opens the map.
   - The map makes every island reachable by guitar: no island is locked behind a signpost the player cannot reach.
5. **Overlays own the listener while open.** The songbook and the map set a listen focus, and `worldListening()` returns
   false whenever a scene focus is set. Chords played while the book is open never move Lumen.
6. **Map travel by chord.** Each island carries one open chord, so the map can be travelled by playing it:
   - Moss Hollow: E
   - Listening Arch: Em
   - Lantern Bridge: D
   - Color Garden: Am
   - Twin Hearths: G
   - Quiet Observatory: C
   - Falling Stones: A
   - Loom: Dsus2

   A strum that is a clear identification (margin ≥ `HEARD_CROSS_MIN_MARGIN`) or a match travels by the mist.
   Anything less tilts Lumen's head. Double-plucking B rolls the map up. The map also opens by itself for 1.7 s while
   Lumen crosses a sky-bridge.
7. **Back yields to a local stone after travel between islands.** When Lumen arrived from another island and a stone of
   the same chord is in reach here, a heard strum of that chord walks to the local stone instead of stepping back
   (`backChord` in `src/app/world.ts`). Otherwise, reaching the Loom from Moss Hollow's Em would make the Loom's Em
   stone unreachable by guitar. Back by touch or key is unchanged.
8. **Save migration.** `seedWorld` solves the required puzzles of completed lessons on authored islands and applies
   their `onSolve` effects, so lessons 6 and 7 finished before G3 show as raised stones, a woven tapestry and lowered
   bridges. Save data recorded "lesson complete" before islands existed; those records now stand for these flags.

## Consequences

- Falling Stones and the Loom are fully playable with the guitar alone. `tests/e2e/g3-islands.spec.ts` checks this
  with the scripted listener, allowing one tap and no further clicks or keys.
- The Library and phrase scenes are gone (ADR 0022 covers the songbook). Their app actions remain.
- Open: neither D/F# shape has been tried on a real guitar. Nor has a real strum's identification margin for Dsus2
  against D on the map, so these chord pairs may need distinct alternatives after device tests
  (docs/testing/MANUAL_TESTS.md).
