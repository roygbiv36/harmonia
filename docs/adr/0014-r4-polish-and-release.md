# ADR 0014: R4 polish, release checks and the waived visual-approval gate

Status: Accepted (provisional; real-device and human checks are still open, see "Not decided here")

## Context
R4 is the last stage of the visual redesign (docs/CREATIVE-DIRECTION.md "R4" and "Acceptance and visual review"):
responsive composition, motion, keyboard and screen-reader semantics, performance, real-device test docs and
final verification. An independent agent critic reviewed the R3 build and listed 24 findings. The lead made four
decisions (a–d below) in response. This ADR records those decisions and the other choices R4 had to make.

## The human visual-approval gate was waived by the owner
AGENTS.md and CREATIVE-DIRECTION.md make "human visual review" a release gate. The owner explicitly waived
approval pauses for this work: "no approvals just do everything" (2026-12-17). In place of human sign-off, R4
used:
- agent review of screenshots of every scene and overlay at 320 × 568, 390 × 844, 768 × 1024 and 1440 × 900
  (plus 844 × 390 and 1024 × 600 for the layout checks), compared with docs/ART-BIBLE.md
  (docs/redesign/r4/, docs/redesign/R4-REVIEW.md);
- one independent agent critic pass over the R3 build, whose findings are answered in R4-REVIEW.md.

**No human has approved the visuals.** This ADR does not claim otherwise. The gate is waived, not passed. A
person should still do MANUAL_TESTS R12 (visual review on a device) before calling the redesign approved.

## Decisions

### Lead decisions on the critic findings
a. **Discovery notices become "Moments": a transient chip, not a banner.** When a discovery marker is earned, a
   small chip ("Moment · First sound") appears in the top bar's title cell and an ivory petal bloom opens on the
   current chord in the scene. The chip takes no layout height (it overlays the title), auto-dismisses after 4 s
   (`MOMENT_MS`; paused while hovered or focused), can be dismissed, is announced through a persistent polite
   status slot, and never covers a focusable control. Moments queue (`AppState.pendingMarkers`): one shows at a
   time, the next after the current one is dismissed. This supersedes the in-flow marker notice of ADR 0013
   decision 5. The remaining notices (storage, update, sound) stay in flow; on short landscape screens
   (`max-height: 500px`, the `short:` variant) they fold into the top bar row instead of adding a row.
b. **Kept/changed colors mean pitch only.** Amber means "this string sounds the same pitch as before", rose means
   "this string's pitch changed", on both the neck and the string lights under the chord. A finger that moved but
   whose pitch is unchanged (another finger takes the same fret, e.g. the D string in Em → Cmaj7) gets a dashed
   ivory ring (`data-pitch="same-new-finger"`), never rose. An open string whose pitch changed gets a rose ring at
   the nut (`data-changed`). In the preview, a rose destination is drawn only where the pitch changes.
c. **Kept-notes wording.** The preview strip says "1 finger moves · keeps E, G, B", with "5 strings stay the same"
   on its own line where there is room (hidden below 380 px). Kept notes are spelled from the destination chord
   and ordered from its root (`keptNoteNames`, src/ui/world/model/harmony.ts). ADR 0011's open question on "1 move ·
   3 kept" is updated accordingly.
d. **Rose is reserved for feedback.** Decorative blossoms in the art, the ribbon bloom, the notice bloom tone and
   the atlas completion cue no longer use rose (ivory, amber, apricot or peach instead). docs/ART-BIBLE.md still
   lists rose in the palette; it is an owner document and was not edited. The art now uses rose nowhere.

### Other R4 decisions
1. **Desktop neck proportions.** The board is capped at seven string lanes long (`BOARD_LANES`). Spare length moves
   the nut down a little (30% of the slack) and the rest lets the neck run on toward the body with faint extra
   frets and a fade, so it reads as part of a longer guitar instead of four stretched frets. Where there is room
   above the nut (desktop), a decorative headstock with six tuning pegs is drawn. Fret spacing still follows
   12-tone equal temperament.
2. **Wide Explore.** On wide screens (≥ 1024 × 601) the instrument has its own column (max 25 rem) with the
   invitation and dock beside the strings; the constellation takes the rest. It expands the scene instead of
   stretching a phone layout.
3. **Strum lights follow the audio clock.** `SoundPulse` carries `lead`, the time until the strum is audible:
   scheduler lookahead (`LookaheadScheduler.originTime − currentTime`) plus the context's output latency
   (`outputLatency`, else `baseLatency`, clamped to 0–0.5 s). `AudioEngine.audibleLead()` computes it; the
   string and light animations add it as their delay (`usePulseBase`). This is a small, tested change to the core
   audio engine (src/audio/engine.ts, src/audio/scheduler.ts). Whether it is accurate on real hardware is
   MANUAL_TESTS R3.
4. **The first-run storyboard pins Em7.** During "Change one finger" and the commit step, Em7 is placed at a fixed
   slot near the invitation (`STORYBOARD_PIN`) with a bright ivory path, and the finger that would lift is ghosted
   on the neck with a breathing ring and the word "lift". Still six taps, no timers, Skip intro always present.
5. **Strings are one Tab stop.** The six string buttons are a roving-tabindex group (arrow keys, Home, End). During
   a preview each string that would change appends its destination to its name ("…; then open, sounds D").
6. **Atlas suggestion lives in the scenery.** The "Something to try next" card is replaced by a lit lantern on a
   post beside the suggested island, a "Lit for you" line and a Skip button (named "Skip suggestion: …"); the
   reason is in screen-reader text, and a polite live region says where the lantern moved after Skip. A shape
   suggestion (practice a tricky shape) is a signpost line under the atlas header. Moments in the atlas are a
   small disclosure button, so they never cover a place's Open button.
7. **Explore with no neighbors lists what is hidden.** The empty dock names each excluded shape with a mini
   diagram and its reasons ("Bm7: needs a wide stretch"), behind a "Hidden by your filters (N)" disclosure.
8. **Code splitting.** Explore stays in the entry chunk. Atlas, discoveries, library, phrase and the three overlays
   load with `React.lazy` on first use (overlays mount when first opened and stay mounted). The workbox precache
   includes every chunk, so this works offline (tests/e2e/r4-release.spec.ts).
9. **US English** in all user-facing text ("color", "practice" as a verb, "The Color Garden").

## Not decided here (open)
- Real-device results: audio sync, touch feel, frame pacing, VoiceOver/TalkBack (MANUAL_TESTS 4b, all NOT YET RUN).
- Human visual approval (waived, see above).
- Whether beginners read "keeps E, G, B" and the amber/rose pitch colors correctly (no usability sessions yet).
