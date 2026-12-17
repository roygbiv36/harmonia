# ADR 0013: Phrase scene, Library atlas, overlays and the world shell (redesign R3b)

Status: Accepted (provisional; the open questions below need owner or real-device input)

## Context
R3 replaces the remaining card screens with places in one illustrated world (docs/CREATIVE-DIRECTION.md,
docs/ART-BIBLE.md, docs/redesign/R1-ART-DIRECTION.md). This ADR covers the part built as R3b: the phrase scene, the
Library, the overlays (Settings, Practice, Note practice, notices) and the navigation shell. ADR 0012 covers the
Journey atlas and the discovery places.

## Decisions
1. **Routes and back history.** `Route` gained `'phrase'`. `AppState.routeHistory` (at most 12 entries) records the
   places visited. `navigate(to)` pushes the current route, or cuts the history back if `to` is already in it.
   `navigateBack()` pops it, or returns to Explore when it is empty. Both stop any sound. Every non-Explore scene
   has an explicit "Back to {place}" in its top bar. The map glyph lists the four places (plus Note practice when
   the experimental microphone is on). There is no tab bar.
2. **Shell without props.** Scenes take no props. `ShellContext` (src/ui/shell) gives them `openSettings`,
   `destinations`, `back` and `notices`. `SceneTopBar` renders the bar, "Stop sound" while anything plays, and the
   shared notices. Outside the app (unit tests) the context is a no-op and shows no notices.
3. **Phrase scene replaces the phrase sheet.** Explore's ribbon navigates to `'phrase'`. The orbit's chords are an
   ordered list of real buttons ("G, 4 beats, position 2 of 4, 3 fingers move from the chord before"). Arrow keys
   move between them. Selecting one opens an inline editor: Move earlier/later, Fewer/More beats (1–8), Hear,
   Remove. The pointer arm, the beat lights and the traversed arc are driven only by `state.playing.entryIndex` and
   `state.playing.beat` from the engine's beat events. The arm's CSS transition only smooths between two beats and
   is off under reduced motion. `setEntryBeats(key, beats)` was added to the app layer. Save uses an inline name
   form. `loadSequence(id, { route })` gained an optional route (`null` stays in place), so the phrase scene and
   the Library can open or play a phrase without leaving the current place. The default is still Explore.
4. **Library keeps "Play from shapes".** A product success criterion is reproducing a phrase without reading chord
   names. Each plate keeps a disclosure with large diagrams and "Hide chord names" (on by default). While it is
   open with names hidden, the plate's small shape chips hide their names too.
5. **(Superseded in part by ADR 0014: Discovery notices became the transient "Moment" chip in the top bar; the other notices fold into the bar on short screens.)** **Notices sit in flow under the top bar, not floating.** The brief asked for notices that never push the layout
   down. Floating slips covered real controls: Skip intro, the legend, the top chord of the orbit, and the open
   strings on desktop. That fails WCAG 2.4.11 and blocked first use in private-mode Safari, where storage is
   session-only. Accessibility outranks visual simplicity (AGENTS.md), so notices sit just under the top bar and
   each scene's flexible region absorbs their height. **Open question:** a compact in-bar notice chip may suit
   the art better.
6. **Playback controls.** There is no floating playback bar over the instrument. Explore: the dock's Play becomes
   Stop, and Pause/Resume sits on the ribbon. Phrase: a brass Play/Stop plus Pause/Resume. Every other scene:
   "Stop sound" in the top bar.
7. **Settings → "Replay the introduction".** `replayIntroduction()` stops sound, returns to Explore on the start
   chord, resets the storyboard and stores `onboardingDone: false`.
8. **Sheet tone (core UI change).** `Sheet` gained additive `tone: 'glass'` and `ornament` props for the R1 overlay
   look. The default `surface` tone is unchanged. Focus trap, Escape and focus restore are shared.
9. **Practice transition layout.** Portrait stacks From over To so each diagram stays legible on a phone, as the
   previous sheet did. Landscape sets them side by side.

## Open questions
- Whether the Explore no-neighbor dock should list the excluded shapes and their reasons again. The legacy Explore
  screen did; R2's `EmptyDock` offers only Easier shape and Broaden filters. This is not changed here.
- Real-device check of the phrase scene's beat lights against audio latency on iOS Safari (docs/AUDIO.md).
