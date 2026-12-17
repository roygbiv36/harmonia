# R4 review: acceptance questions and critic findings

**Date:** 2026-12-17.

**Reviewers:** agents only. The owner waived the human visual-approval gate (ADR 0014), so no human has approved
these visuals.

**Evidence used:**
- **Screenshots:** [r4/](r4/), 80 JPEGs. Every scene and overlay at 320 × 568, 390 × 844, 768 × 1024 and 1440 × 900.
  Explore was also captured at 844 × 390 and 1024 × 600 during layout work.
- **Video:** [r4/first-60-seconds.webm](r4/first-60-seconds.webm), 48 s, 2.5 MB. A fresh first run at 390 × 844
  with touch. It was recorded from the CDP screencast and encoded to VP9. There is no audio track, because
  Playwright does not record sound.
- **Performance:** [R4-PERFORMANCE.md](R4-PERFORMANCE.md).
- **Tests on 2026-12-17:**
  - `npx vitest run`: 60 files, 1303 tests, all passing.
  - `E2E_PORT=4371 npx playwright test`: 132 tests over 3 projects.
    - Two full runs today. The first had 125 passed, 7 skipped (by design) and 0 failed. The second had 124
      passed and 1 failed: m3 "discovery challenge by touch" on desktop-chromium. That test passed 3/3 when
      rerun on its own, so it is a load flake.
    - The final run after the last change is listed in the lead's report.

Each acceptance question in docs/CREATIVE-DIRECTION.md is answered below with evidence.

## Acceptance questions

**Does the first screen look like a crafted game scene, not a web dashboard?**
Yes. See `r4/explore-first-run-*.jpg`:
- one illustrated night garden: sky, a per-region midground, a flowering tree cradling the current chord, and a
  wooden neck;
- one italic invitation ("Touch a string");
- quiet glyphs, and no cards or panels.

On desktop (1440 × 900) the neck now has real-ish fret proportions, a headstock with tuning pegs, and a fade
toward the body. The constellation fills the remaining width. Desktop expands the scene; it does not stretch a
phone layout.

**Is the musical interaction itself the dominant visual object?**
Yes. The neck and the constellation take most of every Explore screenshot. The dock and the preview strip are
compact one- or two-line strips:
- the preview strip drops its icon buttons below 360 px before it would shorten the chord names;
- the empty-neighbor state names the hidden shapes instead of a generic message.

**Can a beginner hear, preview and commit a transition without reading instructions?**
Probably, but this is not measured; no beginner sessions have been run (MANUAL_TESTS section 3). What the app
provides:
- The storyboard needs six taps, has no timers, and always shows Skip intro.
- It pins Em7 beside the invitation, draws a bright ivory path to it, and ghosts the finger that would lift
  ("lift").
- The preview shows departing fingers fading, dashed destinations, and the words "1 finger moves · keeps E, G, B".

Covered by `ExploreWorld.test.tsx` ("First-run storyboard", "first-run … the finger that would lift is hinted")
and e2e m1.

**Does every ornament serve atmosphere or feedback?**
Mostly. Feedback is pitch-only:
- amber means the same pitch, and rose means the pitch changed;
- a dashed ivory ring marks a finger that changed but kept its pitch;
- a rose ring at the nut marks an open string whose pitch changed.

Rose is no longer used decoratively; blossoms, blooms and completion cues are ivory, amber, apricot or peach.
Moments are a 4-second chip plus a petal bloom on the chord. Regions now differ in midground landmarks and island
palette. Remaining doubt: the paper grain and constellation linework are pure atmosphere, which is intended.

**Are chord labels, fingers and pitches correct?**
Yes, as far as automated checks reach:
- `npm run validate:catalog` passes.
- Kept-note names are spelled from the destination chord. They are tested: Em → Em7 "keeps E, G, B", D → Bm7
  "keeps D, F♯, A", D → E none, D → A "keeps A".
- The pitch-color rules are tested: Em → Em7 rings the D nut; in Em → Cmaj7 the D-string fret 2 has the same
  pitch and a new finger, so it gets the outline, while the A string changes B → C and gets rose.
- Bass motion stones now follow pitch: B2 47 > G2 43 > F♯2 42 > E2 40. This fixed the critic's musical error and
  is tested in `journeyModel.test.ts`.
- No voicing has been played on a real guitar yet (KNOWN_LIMITATIONS).

**Can a keyboard-only user complete the same flow?**
Yes, in automated tests. `tests/e2e/r4-release.spec.ts` "keyboard only" uses only Tab, Shift+Tab, arrows, Enter,
Escape and typing. It covers:
- preview Em7, cancel with Escape (focus returns), preview again and commit;
- the strings as one Tab stop with arrow keys;
- add to the phrase, open the phrase, save it with a name;
- Journey → a discovery (focus on its h1) → back (focus on its Continue button);
- the Library showing the saved phrase.

The test also asserts a visible focus ring. Screen readers hear each string's destination during a preview.

**Does reduced motion work?**
Yes, in automated tests and code review:
- Every animation sits behind the `lively:` variant.
- `App.test.tsx` asserts that the scene fade is `lively:` only.
- The Moment chip's bloom, the lantern glow and the storyboard hint's breathing are all `lively:`.

It has not been checked on a device (MANUAL_TESTS R5).

**Does offline playback work?**
Yes, in Chromium. The `r4-release` offline test:
1. waits until every precache URL is cached (all lazy chunks, all art, fonts);
2. goes offline and reloads;
3. reaches Explore, the atlas, Bass motion (and fetches its art from cache), the phrase scene and the Library.

Audio synthesis needs no network. WebKit offline remains a manual check.

**Run existing tests and add scene interaction tests.**
Done. New tests:
- `tests/e2e/r4-release.spec.ts`: axe at moderate and above on every scene, all seven discoveries, Moments,
  Settings and Practice; the keyboard-only flow; offline; Explore at 320 × 568.
- Explore unit tests: roving strings, preview destinations, pitch colors, the storyboard hint and pin, the
  excluded-shapes list, the Moment queue and auto-dismiss, `audibleLead`, `usePulseBase`, the kept-notes wording.
- Atlas tests: the lantern signpost, Skip moving the lantern, and the Moments disclosure.
- Discovery, library, phrase and practice tests added by the scene agents.

**Human visual approval required before calling redesign complete.**
Waived by the owner, not passed (ADR 0014). MANUAL_TESTS R12 remains open.

## Critic findings (R3 build) and what R4 did

| # | Finding | Status |
|---|---|---|
| 1 | Explore 320 × 568 cramped | Fixed. The dock sits in a fixed slot, Moments take no height, the preview strip drops its icon buttons below 360 px, the invitation hides on short screens, and the neck keeps four frets. See `explore-preview-320x568.jpg`. The e2e test asserts the card and the strings stay in view with no overflow. |
| 2 | Banners shift and stack | Fixed. Moments are a transient chip in the title cell, queued one at a time. Short-landscape notices fold into the bar. |
| 3 | Kept/changed contradiction (Em → Cmaj7); changed note too small | Fixed by lead decision (b), pitch only. The changed diamond is larger (11 px). |
| 4 | Paths and lights under foliage | Fixed. They draw above the art with a dark halo. |
| 5 | Movement label overlaps names | Fixed. The label was removed; the words are in the preview strip. |
| 6 | MUSICAL ERROR: BassStage heights | Fixed and tested. The island-6 art still has old rock ledges, but the stones now float above them (see gaps). |
| 7 | Legend clipped | Fixed. It is a top-layer popover with a max-height and scroll. |
| 8 | Wording | Fixed: "keeps E, G, B", plus "5 strings stay the same" where there is room. |
| 9 | Storyboard step 2 | Fixed: the lift hint, Em7 pinned near the invitation, and a bright path. |
| 10 | Naming clash | Fixed: "Moment". |
| 11 | Desktop instrument | Fixed: a capped board (7 lanes), larger dots and labels, a headstock with pegs, binding, an inlay, and the invitation beside the strings. |
| 12 | Library 320 clipped button | Fixed: "Keep this phrase" with the chords on a wrapping second line. |
| 13 | Atlas 1440: Moments covers the Open button | Fixed. Moments is a header disclosure; nothing is overlaid at the bottom. Checked at 1440 × 900 and 1024 × 600. |
| 14 | Strings as a roving group; unnamed focusable scroller | Fixed. The strings use roving tabindex. Scene scrollers get `tabIndex=-1` (Explore, atlas, Library). |
| 15 | Screen readers need string destinations | Fixed ("…; then open, sounds D — ring finger (3) lifted from fret 2"). |
| 16 | "you heard a chord ring out" | Fixed ("you heard the guitar ring out"). |
| 17 | Regions barely differ | Improved. Each region has its own island palette and midground landmark (arches, aqueduct, terraces, mesas, rotunda, spires). |
| 18 | Discoveries read like lessons; "only an example" ×3; three identical "High E" buttons | Fixed. Each place uses progressive disclosure ("About this place", "More"), each lantern is one control, and "One possible phrase" appears once. |
| 19 | Mobile atlas opens on a paragraph and a card; mobile Library is a card stack | Fixed. The atlas opens on one line and then the islands; the lantern signpost replaces the card. The Library uses map-room shelf furniture, with the shelf art on mobile. |
| 20 | Loom labels ~8 px | Fixed (15 px). |
| 21 | Screen-reader punctuation; legend words read as content | Fixed. The ribbon name is one string; the swatch words are aria-hidden with an sr-only kept-notes sentence. |
| 22 | E7 preview: G-string "O" keeps a dot | Fixed. A changing nut mark fades and dashes; a fretted destination shows only on the board. |
| 23 | Top-bar titles truncate | Fixed: two-line clamp and smaller type below 480 px. |
| 24 | US English | Fixed in user-facing text ("color", "practice", "The Color Garden", "practicing"). |

## Gaps and things not addressed
- **Moment chip at 320 px on non-Explore scenes.** With Back, the map and Settings in the bar, the chip can only
  show "Fi…" at 320 px (`atlas-320x568.jpg`). Below 480 px the word "Moment" is already dropped, so 390 px shows
  "First sound" in full. The chip lasts 4 s and screen readers get its full text, but at 320 px it looks clumsy.
- **Commit long task.** One long task of about 120 ms under a 4× CPU throttle on Move here. It is native paint and
  layout, not script (R4-PERFORMANCE.md).
- **Island-6 art.** The rock ledges are drawn in the old order. The stones float now, so pitch is shown
  correctly. Replacement anchors were proposed but not applied.
- **Art over budget.** `atlas-island-2.svg` is 65 kB.
- **ART-BIBLE.md** still lists rose as a palette color. It is an owner doc and was not edited.
- **Real devices:** none of the MANUAL_TESTS 4b checks (R1–R12) have been run. That includes audio/light sync
  on hardware, iOS unlock, VoiceOver and TalkBack.
- **Beginners:** no usability sessions, so the "keeps E, G, B" wording and the pitch colors are unvalidated.
