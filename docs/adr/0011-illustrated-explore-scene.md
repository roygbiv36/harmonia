# ADR 0011: Illustrated Explore scene (redesign R1–R2)

Status: Accepted (provisional; the open questions below need owner or real-device input)

## Context
docs/CREATIVE-DIRECTION.md and docs/ART-BIBLE.md replace the card-and-tab Explore screen with one illustrated,
playable scene. Implementing it (src/ui/world/) required decisions the specs leave open. This ADR records them.
docs/redesign/R1-ART-DIRECTION.md describes the art itself.

## Decisions
1. **Path encoding.** A wider path means fewer fingers move (1 → 5 px … more than 3 → 1.2 px in stage units).
   The dash pattern encodes common tones (solid ≥ 3, long dashes 2, dots 1, sparse 0). A legend is available on
   demand. Body placement is a stable hash of the voicing id onto seven ring slots and carries no meaning.
2. **Preview before commit.** Tapping a body only previews it: an audition if sound is on, the destination
   overlay on the neck and the illuminated path. "Move here" commits. Tapping the body again, Cancel or Escape
   cancels. App layer: `previewId`, `previewVoicing(id)`, `commitPreview()`, `cancelPreview()`. Navigation
   and Back clear the preview.
3. **First gesture unlocks audio on release.** Mobile browsers do not treat a touch press as a user activation, but
   they do treat the release (pointerup or click) as one. So while audio is locked, a string touch acts on release:
   `enableSound({ announce: false })` then `playString`, in that gesture. Once audio is unlocked, strings play on
   press. `enableSound` gained an optional `{ announce }` (additive, default unchanged) so the play action's
   announcement is not overwritten.
4. **Storyboard persistence.** `settings.onboardingDone` (a new boolean field, sanitised, default false) stores
   completion or a skip. The storyboard never blocks anything: "Skip intro" is always present and no step is timed.
5. **Harmonic regions.** Root pitch class → one of six regions (src/ui/world/model/regions.ts). This is decoration
   only. It is not a key, a function or a distance, and it never conveys information on its own.
6. **Legacy screens.** Journey and Library keep their current screens behind the map glyph. They have a top bar
   with an explicit "Back to Explore" and no tab bar. R3 restyles them.
7. **Sheet focus fix (core UI change).** `Sheet`'s focus-recovery handler queued a microtask on `focusout`.
   Chrome runs microtasks between focusout and focusin, while `document.activeElement` is briefly `<body>`, so
   pressing Tab inside a sheet sent focus back to the dialog. The handler now ignores focusout events whose
   `relatedTarget` is inside the dialog. A regression test was added to Sheet.test.tsx.

## Open questions
- iOS Safari: confirm on a device that a touch release on a string button unlocks and plays in one tap (MANUAL_TESTS A15).
- Whether a beginner reads "1 move · 3 kept" on the path label correctly. The words in the preview strip and body labels are the fallback.
  **Updated in R4 (ADR 0014):** the floating path label was removed (it overlapped chord names). The preview strip now names the kept notes ("1 finger moves · keeps E, G, B", plus "5 strings stay the same" where there is room), and "kept/changed" colors mean pitch only. Whether beginners read this correctly is still unmeasured (MANUAL_TESTS section 3).
- A neighbor body can be very close to another on narrow phones (minimum 56 px across; slots are about 65 px apart at 320 px). Usability sessions should confirm this is comfortable.
- G is no longer among Em's five nearest neighbors since Em7 joined the catalog (commit 944b6eb). The e2e routes go through G/B. Whether the default neighbor count should grow is a curriculum question.
