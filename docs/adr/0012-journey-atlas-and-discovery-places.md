# ADR 0012: Journey atlas and discovery places (redesign R3a)

Status: Accepted (provisional; the open questions below need owner or real-device input)

## Context
The redesign replaces the Journey list and the lesson player (src/ui/screens/JourneyScreen, src/ui/journey/) with
an illustrated atlas of seven floating islands (src/ui/world/atlas/) and one small interactive place per discovery
(src/ui/world/discoveries/). The lesson data (src/catalog/lessons.ts) and ADR 0008 are unchanged. Implementing the
scenes required decisions the specs leave open. This ADR records them.

## Decisions
1. **A discovery plays its own shape's strings.** The wooden neck in a discovery shows that step's shape, not the
   Explore chord. `actions.playString(stringIndex, voicingId?)` gained an optional voicing id. With an id it plays
   that shape's string, announces it the same way and pulses that shape. It never changes `currentId` or advances
   the Explore storyboard. Without an id, nothing changes. Tests: src/app/playStringOfVoicing.test.ts.
2. **A choice-mode discovery completes when the learner chooses.** "Home and departure" (successMode 'choice')
   calls `lessonChoose` and then `completeLesson` as soon as a radio is picked. Any answer counts, as the lesson
   says. Picking again later changes the recorded choice but keeps the first completion (completion stays
   idempotent). The other discoveries still finish with "Got it" (self-reported, with "Harmonia does not listen to
   chords") or with a saved phrase of at least three shapes.
3. **Listening is driven by touch, not autoplay sequences.** A step's sounds are reached through scene objects
   (lanterns, flowers, stars, stones, medallions) and through "Compare A and B" buttons for neighbouring shapes.
   There is no "play all in turn" button, because a chained sequence could not be stopped by the top-bar Stop.
4. **Scene facts come from the domain.** Every finger count ("1 finger moves", "2 fingers move"), kept-note count,
   fret word and bass note shown on an object is computed from the voicings (`analyzeTransition`,
   `sharedPitchClasses`, the shapes' frets). Nothing is hand-typed. So Dsus2→D reads 1, D→Dsus4 reads 2,
   Am→Am7 reads 1 and Am→A reads 3.
5. **Nothing is locked.** Prerequisites appear only as "Suggested after …" (screen-reader text) and as the order of
   the islands. Status is said in words ("Not visited yet", "Visited", "Completed") and shown by a non-colour cue:
   dashed ring, half circle, blossom.

## R4 updates (see ADR 0014)
- The "Something to try next" card became a lit lantern beside the suggested island (with Skip); Moments are a small
  disclosure. Place titles are h2.
- Discoveries use progressive disclosure: the objective, hints and finish condition sit behind "About this place";
  each step shows the lesson prompt's first sentence with the rest behind "More" (tested to reproduce the prompt
  word for word).
- The small Am/A "From/To" diagram pair in A new color was removed: its text rendered at about 7 px. The neck shows
  the same change with numbered fingers.
- Bass motion stones sit at the height of each shape's real lowest pitch (B2 > G2 > F♯2 > E2), computed from the
  domain (`bassStoneY`). The island-6 art's ledges no longer imply pitch; the stones float above them.

## Open questions
- Neither D/F# shape (dfs-full, dfs-partial) has been checked on a real guitar. The copy says so in two places.
- The phrase loom (discovery 7) is a minimal builder on the draft actions, with a link to the full phrase scene.
  Should the full phrase scene replace it once the lead has reviewed both?
