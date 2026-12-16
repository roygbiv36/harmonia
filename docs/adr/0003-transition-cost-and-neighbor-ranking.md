# ADR 0003: Transition cost, neighbor categories and ranking

Status: Accepted (provisional)

## Context
docs/HARMONY.md defines the initial reachability cost: 2 per moved, lifted or added finger, 0.5 per fret
travelled, 0.25 per mute-state change, and 2 per fret of span beyond two. It also says to rank candidates by
reachability first, then shared pitch classes, then semitone voice leading (minimum assignment with a penalty
for unmatched notes), then an optional tonal context. The UI should offer common-tone, one-finger,
tension/release and contrasting choices in 3–5 tiles (docs/UX.md). The spec does not define the categories,
the penalty value, barre identity or how diversity is enforced. Implementation: `src/domain/transitions.ts`,
`src/domain/voiceLeading.ts`, `src/domain/neighbors.ts`.

## Decision
**Transition analysis.**
- Finger identity comes from curated finger numbers.
- *retained* = same finger, string and fret. *moved* = the finger is in both shapes but somewhere else.
  *lifted* / *added* = the finger is in only one shape.
- `movementCount` = moved + lifted + added.
- Travel = sum of |fret difference| over moved fingers. Changing string at the same fret costs no travel.
- `muteChanges` counts strings whose muted-vs-sounding state differs.
- `spanExcess` = max(0, frettedSpan(target) − 2).
- **Barre identity:** a barre counts as one placement of the barre finger at the barre fret on its lowest string
  (`fromString`). A held barre is retained, and a sliding barre is one moved finger.
- Barre requirement adds no cost; it is reported as `targetRequiresBarre`. Barres are excluded by the default
  filters, and HARMONY.md's initial weights give no barre term.

**Voice leading.** `UNMATCHED_PENALTY = 2` (one whole step).
- The algorithm matches min(|A|, |B|) unique pitch classes with circular semitone cost (−5..+6) and finds the
  exact minimum via dynamic programming over subsets. Ties go to ascending source and lowest target.
- Every assignment between two given sets leaves the same number of notes unmatched, so the penalty only
  affects how distances compare across candidates. It never changes the assignment.
- Why 2: an extra pitch class in an open voicing usually merges into a chord tone a step away (B → C in
  Cmaj7 → C, D → E in E7 → E). Charging a whole step keeps 7th-chord ↔ triad pairs at distance ≤ 2, which
  supports the curriculum's Cmaj7 ↔ C discovery. The value 3 that the task suggested would push every such
  pair past the closeness threshold.

**Categories** (a voicing may have several, listed in the order one-finger, common-tone, tension-release,
contrasting):
- `one-finger`: movementCount === 1.
- `common-tone`: ≥ 2 shared pitch classes **and** the hand keeps an anchor (≥ 1 retained finger) or the change
  is at most one finger. So it means "shared notes you can feel stay put", not only a harmonic overlap.
- `tension-release`: one side is sus2, sus4, dominant7 or maj7 and the other a major/minor triad, with
  voice-leading distance ≤ 2; or a dominant7 going to any chord whose root is a fifth below. min7 is not treated
  as a tension quality.
- `contrasting`: ≤ 1 shared pitch class, or a major ↔ minor flip on the same root.

**Descriptors** (`describeTransition`) are hedged and always start with "may". They are checked in this order:
- minor → major on the same root: "may sound brighter"; major → minor: "may sound darker"
- → sus: "may feel suspended, open"
- tension → close triad: "may feel like it settles"
- → maj7: "may add a soft edge"
- → dom7: "may lean forward"
- otherwise no descriptor

**Filters.** A shape fails the filters if any of these holds:
- its distinct fingers exceed `maxFingers`, where the `four-finger` tag counts as 4
- it is tagged `stretch` and `allowStretch` is off
- it needs a barre and `allowBarre` is off
- a *fretted* string lies outside `minFret..maxFret`. Open strings always pass.

Reasons are short readable strings for the "broaden filters" state.

**Ranking.**
1. Drop the current voicing (by id) and any voicing with identical frets. The first occurrence of a duplicate
   id wins.
2. Sort by:
   - transition cost, ascending
   - shared pitch classes, descending
   - voice-leading distance, ascending
   - tonal centre, if one is set: pitch classes inside the major or natural-minor collection of the centre
     come first, so E can be heard as a major or a minor home
   - id, ascending, using plain code-unit comparison, which does not depend on locale
3. **Diversity:** limit = clamp(limit ?? 5, 3, 5). If more candidates exist, first take the best-ranked candidate
   of each category present, in category order, until the limit is reached. Fill the remaining slots by rank.
   Output keeps overall rank order. With identical inputs the result is the same no matter how the catalog is
   ordered (tested with seeded shuffles).

**Easier alternatives.** Curated `easierAlternativeIds` come first. After them come other shapes with the same
root, quality and inversion and a strictly lower difficulty, so the bass line is preserved: D/F# does not
silently become D.

## Consequences
- Curated checks hold:
  - em-open → e-open costs 2
  - dsus2 → D, cmaj7 → C and am → am7 each have one movement
  - am → asus2 has three movements
  - g-open → gb-open retains fingers 2 and 4
- Em's default neighbors exclude dfs-full (four fingers) and bm7-open (stretch).
- A string change at the same fret is cheap. That may underestimate real difficulty (e.g. E → Am).
- The tonal centre never overrides physical cost or shared tones, so Em can stay home with G available.

## Open questions
- Validate the weights, the penalty and the category thresholds with real players (docs/testing/MANUAL_TESTS.md).
- Should string crossings add travel cost, and should a barre requirement add cost when barres are allowed?
- Is the tie-break toward the major / natural-minor collection the right notion of tonal context?
- Should the limit clamp be enforced in the UI instead of the domain?
