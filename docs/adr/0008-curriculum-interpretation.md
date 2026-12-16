# ADR 0008: Curriculum interpretation and progress rules

Status: Accepted (provisional)

## Context
docs/CURRICULUM.md lists seven Journey discoveries in a line each, a short progress policy and the exercise
schema. Turning them into content (src/catalog/lessons.ts) and pure rules (src/practice/progress.ts) meant
making some interpretations, mostly because the curated fingerings (ADR 0004) make some changes bigger than a
"one finger" reading suggests, and because the spec does not say what counts as completing a discovery.

## Decision

### Content principles
- Plain language. Strings are named by position and letter ("the thinnest string (high E)", "the B string, the
  second thinnest"). Fingers are named and numbered (1 index, 2 middle, 3 ring, 4 little). No notation and no
  theory words such as interval, semitone or tablature (a test checks for these).
- Sound descriptions are hedged ("may feel gentle", "some people hear ..."). A test flags any sentence that uses
  a mood or colour word without a hedge.
- Each discovery follows the hear contrast → imitate → choose → apply arc where it fits, using step kinds
  `listen`/`compare`, `imitate`, `choose` and `apply`.
- Prerequisite suggestions only point to earlier discoveries. They are never enforced.

### Per-discovery interpretation
1. **First sound** (`d1-first-sound`). There is no "open strings" voicing in the catalog, and adding one is not
   up to this module, so the open-string strum is an `imitate` step with no voicings. Then come listen to Em,
   imitate Em, a learner-made contrast (lift the fingers, then put them back) and four slow strums.
   Marker `first-sound`.
2. **One finger changes everything** (`d2-one-finger`). Focus string 5 (high E: fret 0/2/3). With the curated
   fingerings, Dsus2 → D adds one finger (middle), but D → Dsus4 changes two (middle lifts, little adds,
   because the ring finger is busy on the B string). The text says this plainly. The lesson's claim is that
   *the thinnest string alone* changes the sound, not that every step uses one finger. Marker `first-contrast`.
3. **A new color** (`d3-new-color`). Am → Am7 (x02010) comes first because it really is one finger (lift the
   ring finger, focus string 3). Am → A follows (focus string 4: B string fret 1 → 2). Only one note changes,
   but with the curated A fingering (1-2-3 in a row) all three fingers move, and the text says so. Asus2 is
   never referenced, and a hint explains why it is left out. No marker.
4. **Home and departure** (`d4-home-departure`). Em (E G B) and G (G B D) share two pitch classes, G and B,
   which meets the common-tone threshold (≥ 2). So this discovery awards `first-common-tone-transition`.
   successMode `choice`: completing means choosing which chord feels like home. Every choice is accepted, and
   the final `apply` step allows stopping anywhere or nowhere (no forced resolution). The easier alternative
   is `g-easy`.
5. **Open question** (`d5-open-question`). Cmaj7 ↔ C, focus string 4. The change adds or lifts one finger
   (index on B fret 1). Both readings ("question" or "answer") are offered as possibilities. No marker.
6. **Bass motion** (`d6-bass-motion`). G (g-open) → G/B (gb-open) → Em, bass G B E. The finger-2 anchor from
   ADR 0004 is kept. Then G → D/F# → Em (focus string 0: fret 3/2/0, bass G F# E) is listened to with
   `dfs-full` and imitated with `dfs-full`; the whole G F# E path is optional. docs/CURRICULUM.md allows
   simpler partial voicings only "after verification", so `dfs-partial` is offered solely as the easier
   alternative ("Easier shape"), never as a step's primary or reference voicing, and a hint notes that it has
   not yet been checked on a real guitar (a test enforces this). Once it is verified it could be promoted. `g-easy` is deliberately not
   offered here because its bass is D, which would break the bass line. No marker.
7. **Make a phrase** (`d7-make-a-phrase`). It plays an original example phrase (Em, Cmaj7, G, Dsus2) labelled
   "only an example". Then the learner chooses 3–4 shapes from a palette of shapes met so far, saves and plays
   back, changes only the last shape, and plays the phrase on the guitar from diagrams alone (this echoes the
   product success criterion). successMode `phrase-saved`, marker `first-phrase`.

### Markers
- One marker per exercise at most, and each marker is owned by at most one exercise (validated). Discoveries
  3, 5 and 6 award nothing, so markers stay rare and meaningful.
- `markersForEvent` also awards markers from free exploration: the first audition, the first compare of two
  *different* voicings, the first transition between *different* voicings with ≥ 2 shared pitch classes, and
  the first saved phrase of ≥ 3 shapes. A learner may therefore already hold a marker before reaching its
  discovery. It is never awarded twice: anything in `alreadyAwarded` is filtered out, so repeated tapping
  earns nothing. `movementCount` is accepted but not used for awards.
- Marker labels describe what the learner did, in a warm tone, with no exclamation marks, points, levels or
  badges language.

### Completion evidence
- `self-report` discoveries (1, 2, 3, 5, 6) complete when the learner chooses "Got it" after playing. This is
  recorded as `self-report` evidence and never shown as detected.
- `choice` (4) completes when any home choice is made.
- `phrase-saved` (7) completes when a phrase of at least three shapes is saved.
- Completion is idempotent (the persistence layer keeps the first `completedAt`). Progress functions treat a
  record as complete when `completedAt !== null`, whatever version it was recorded against.

### Versioning and migration
- Each exercise has `version: 1` and `JOURNEY_VERSION = 1`. `migrateExerciseProgress` raises an older stored
  `exerciseVersion` to the current one and keeps completion, evidence, attempts and seenAt. Records for unknown
  exercise IDs (for example a retired lesson) and records with a newer version than the catalog (data from a
  newer build) are returned untouched. Nothing is deleted.

### Practice suggestions
- `suggestPractice` lists up to three shapes with `recentStruggles ≥ 2`: most struggles first, then least
  recently practised (missing or invalid timestamps count as least recent), then voicing ID. It skips voicing
  IDs not in the catalog. It then adds the next uncompleted discovery by order. `now` is used only to phrase
  "last tried N days ago". The cap of three is an interpretation meant to keep suggestions light.
- No locks, streaks, points, timers or leaderboards anywhere. Suggestions are always optional and the UI shows
  a skip.

### Validation
`validateLessons` also requires `listen` steps to have at least one voicing, `compare` steps to have at least
two *different* voicings, a `choose` step for successMode `choice`, an `apply` step for `phrase-saved`, and
non-empty title, objective, evidence and hints. `imitate`/`apply` steps may have no voicings (open strings,
the learner's own phrase).

## Consequences
- The lesson text is honest about finger changes the curated fingerings imply. If ADR 0004's fingerings change
  (for example a different A or Dsus4 fingering), lessons 2 and 3 must be re-read and their versions bumped.
  Tests in lessons.test.ts recompute the finger changes and string differences from voicings.ts and fail if
  they drift.
- Markers can be earned outside the Journey, so a discovery's completion may award nothing new. This is
  intended.
- A discovery's progress survives content revisions without a schema change.

## Open questions
- Should there be a real "open strings" voicing (EADGBE, not a chord) so discovery 1 can play it as a reference?
- The D → Dsus4 and Am → A changes (two and three finger changes with the curated fingerings) should be
  checked with beginners.
- Are `dfs-partial` (both A and high E muted) and the A-string mute in `dfs-full` playable for beginners on a
  real guitar?
- Is ≥ 2 shared pitch classes the right common-tone threshold? Many chord pairs whose roots are a third apart
  (Em–G, Am–C) share two notes, as do many sus and seventh pairs, so the marker may come early in Explore.
- Is a cap of three shape suggestions right, and should shapes marked "comfortable" be left out even when
  recent struggles are high?
- Should choosing a home in discovery 4 set the optional tonal centre in Settings? This module does not do
  that; it would be a UI or application decision.
