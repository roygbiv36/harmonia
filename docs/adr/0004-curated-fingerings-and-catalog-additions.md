# ADR 0004: Curated fingerings and catalog additions

Status: Accepted (provisional)

## Context
docs/HARMONY.md lists starter voicings by fret pattern only. Reachability needs curated finger assignments
(1 = index … 4 = little), not fret numbers. docs/CURRICULUM.md also needs shapes the starter list does not
include. docs/UX.md asks for an "Easier shape" control, and docs/PRODUCT.md and the curriculum ask for simpler
partial voicings where useful.

## Decision
Use these fingerings (strings low E → high E; `-` means open or muted):

| id | frets | fingers | note |
|---|---|---|---|
| em-open | 022000 | - 2 3 - - - | Middle and ring, so E (add index) is a one-finger change |
| e-open | 022100 | - 2 3 1 - - | |
| e7-open | 020100 | - 2 - 1 - - | |
| g-open | 320003 | 3 2 - - - 4 | The "3-2-4" G: keeps finger 2 for G → G/B → Em |
| gb-open | x20003 | - 2 - - - 4 | Lift finger 3 from G (curriculum lesson 6) |
| d-open | xx0232 | - - - 1 3 2 | Standard |
| dsus2-open | xx0230 | - - - 1 3 - | One finger lifted from D |
| dsus4-open | xx0233 | - - - 1 3 4 | D → Dsus4 = lift 2, add 4 (two finger changes) |
| d7-open | xx0212 | - - - 2 1 3 | Standard |
| am-open | x02210 | - - 2 3 1 - | Standard |
| a-open | x02220 | - - 1 2 3 - | Standard 1-2-3. Am → A moves all three fingers (shown with both diagrams) |
| asus2-open | x02200 | - - 1 2 - - | One finger lifted from A |
| c-open | x32010 | - 3 2 - 1 - | Standard |
| cmaj7-open | x32000 | - 3 2 - - - | One finger lifted from C |
| bm7-open | x20202 | - 1 - 2 - 3 | Tagged `stretch`; excluded from default suggestions |

Catalog additions beyond the HARMONY.md starter list (each verified against computed pitches):

- **am7-open `x02010`** (A C E G): required by curriculum lesson 3.
- **gb-open `x20003`** (B D G B G, G/B): required by lesson 6.
- **dfs-full `2x0232`** (F# D A D F#, D/F#): lesson 6. Tagged `four-finger`, so the default maximum of three
  fingers excludes it until the learner broadens the filters.
- **dfs-partial `2x023x`** (F# D A D, D/F#): the "curated simpler partial voicing" lesson 6 allows. It needs the A
  string muted by the index finger and the high E string not strummed. This is not yet verified on a real
  guitar.
- **g-easy `xx0003`** (D G B G, G/D): a common one-finger beginner G. Offered as the easier shape for G.
- **bm7-d `xx0202`** (D A B F#, Bm7/D): the easier shape for the Bm7 stretch.
- **em7-open `020000`** (E B D G B E, Em7): added for the redesign's first-60-seconds storyboard
  (docs/CREATIVE-DIRECTION.md prefers 020000). Em (fingers 2+3) → Em7 lifts finger 3: a one-finger, three-common-tone
  change, so it now ranks as Em's first neighbor ahead of E.

Easier shapes are honest about their harmony: they keep the same root and quality, and they show the real bass
as a slash chord (G/D, Bm7/D).

`physicallyVerified` is `false` for every voicing. Pitches are computed and validated at build time, but nobody
on this project has yet checked the fingerings and transitions on a real guitar
(docs/testing/MANUAL_TESTS.md has the checklist).

## Consequences
- Curriculum lesson 2 ("One finger changes everything") is honest: Dsus2 → D is one finger, and D → Dsus4 is two
  finger changes that alter one string (high E 0/2/3). The lesson frames the step around that string.
- Fingering choices change transition costs. They are provisional until tested with real players.

## Open questions
- G fingering 3-2-4 vs 2-1-3: which do beginners in user testing actually use?
- A fingering 1-2-3 vs 2-3-4 (2-3-4 would make Am → A a two-finger change).
- Is the dfs-partial shape comfortable for beginners, or should lesson 6 use dfs-full only?
