# ADR 0002: Chord identification, ambiguity and ranking

Status: Accepted (provisional)

## Context
docs/HARMONY.md asks the engine to match pitch-class sets against seven interval templates (major, minor, sus2,
sus4, dominant7, maj7, min7) relative to candidate roots. Incomplete chords may omit the fifth but must be
labelled incomplete or ambiguous. A third must never be inferred. Exact matches rank before omissions, and
alternate readings are shown when warranted. Spelling must follow the root, not a sharp-only table. The spec
leaves open what "ambiguous" means, how to order candidates that tie, which chords may drop the fifth, and how
to name inversions of suspended chords. Implementation: `src/domain/chords.ts`, `src/domain/notes.ts`,
`src/domain/templates.ts`.

## Decision
1. **Input.** Classification uses unique pitch classes. The bass is the lowest sounding MIDI note, never an
   assumed root. If a caller passes a bass that is missing from the set, it is added, because the bass sounds.
   Fewer than two distinct pitch classes → `unknown`.
2. **No extra tones.** A candidate is rejected if any sounding pitch class falls outside its template. For
   example, C E G D is `unknown`, since add9 is not a template.
3. **Only the fifth may be omitted, and only from chords that contain a third** (major, minor, 7, maj7, m7).
   Without that rule, E + B would come out as "Bsus4(no5)": a two-note "sus" dyad is just a fourth or fifth,
   which is exactly the power chord the spec says must stay unnamed. So E + B, C + G, C + D and C + F are all
   `unknown`, and no third is ever inferred. C + E → `C(no5)` with `match: 'incomplete'`, `omitted: ['5']`.
4. **The root must sound.** No template tone except the fifth may be missing, so a missing root is never
   inferred either.
5. **Ranking (deterministic, total):** exact before incomplete → root in bass (non-slash) first → fewer template
   tones → root pitch class ascending → quality in declared order (`CHORD_QUALITIES`).
6. **Status:** `unknown` when there are no candidates. `ambiguous` when more than one candidate shares the best
   match level, which includes the rare case of several incomplete readings. Otherwise `exact` or `incomplete`,
   following the best candidate. Incomplete candidates always show "(no5)" in their symbol, so the label
   survives even under `ambiguous`.
7. **Inversion naming** follows stacked chord-tone order (root, then 2nd/3rd/4th, then 5th, then 7th → `root`,
   `first`, `second`, `third`). A sus chord with its 2nd or 4th in the bass is therefore `first`: Asus4/D, Esus4/A.
8. **Spelling.** Notes are spelled by letter steps from the root (3rd = +2 letters, 5th = +4, sus2 = +1,
   sus4 = +3, 7th = +6). Voicings use the curated `rootName`. Inferred roots default to
   C C# D Eb E F F# G Ab A Bb B. `ChordCandidate.spelling` lists only the tones that sound, so C(no5) gives
   `['C','E']`. `Voicing.spelling` is always the full template spelling. Non-chord tones are spelled as an
   interval above the root (b2 2 b3 3 4 #4 5 b6 6 b7 7), moving one letter when that gives a simpler accidental.
9. **002200 (E A E A B E).** The spec mentions only "possible Asus2/E, not Dsus2". The same pitch-class set
   {E, A, B} is also **Esus4** with its root in the bass. Under rule 5, Esus4 ranks first and Asus2/E is the
   alternate. Dsus2 never appears because D does not sound. Likewise dsus2-open = Dsus2 / Asus4/D,
   dsus4-open = Dsus4 / Gsus2/D, and asus2-open = Asus2 / Esus4/A. All are reported as `ambiguous`, with the
   curated reading first because its root is in the bass.
10. **Catalog validation** (`validateVoicing`) requires one of the voicing's candidates to have the intended root
    and quality. `displayName` must equal `chordSymbol(rootName, quality, { bassName, omitted })`, so an
    intentionally incomplete voicing must say "(no5)" in its name. Shapes tagged `partial` must be complete.
    Other interpretations made in the validator:
    - "span > 4 frets" means fretted max − min > 4.
    - `inversion` must be absent, not `'root'`, when the bass is the root.
    - Inside a barre, open strings and frets below the barre are rejected. Muted strings are allowed.
    - The finger-order rule is checked over every pair of fretted placements: a lower-numbered finger may not
      sit on a higher fret than a higher-numbered finger.
    - `easierAlternativeIds` is only checked when the catalog is supplied (`validateVoicings` always supplies it).
    - `rootName` must be in canonical form (upper-case letter, ASCII `#`/`b`, no whitespace), because symbols are
      built from it verbatim: `'f#'` or `'F♯'` would otherwise produce tiles such as "f#m". `spelling` is compared
      element by element.
11. **Root-name hints.** `identifyChord(..., { rootNames })` uses a hint only if it is a valid note name for that
    pitch class, normalised to canonical form. A mismatched hint (e.g. `{ 2: 'C' }`) falls back to the default
    table, so a bad curated `rootName` can never mislabel the inferred candidates.

## Consequences
- The whole starter catalog classifies as `exact` (17 shapes) or `ambiguous` (dsus2-open, dsus4-open,
  asus2-open), with the curated chord among the candidates, which meets the M0 acceptance criterion.
- Power chords and two-note sus dyads stay unnamed. The UI must handle `unknown` gracefully.
- Adding a template (e.g. 6, add9, dim) changes ambiguity: C6 = Am7/C would become ambiguous. That needs a
  catalog review and probably a CATALOG_VERSION bump.

## Open questions
- Should Esus4 really rank above Asus2/E for 002200, or should a tonal context be able to reorder candidates?
  For now only the bass decides.
- Should default root spellings depend on quality (e.g. G#m rather than Abm, Db rather than C#)? The spec
  fixes a single table for now.
- Is "first inversion" the right learner-facing term for a sus chord with its 2nd or 4th in the bass, or should
  the UI just show the slash symbol?
