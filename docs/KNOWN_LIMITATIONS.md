# Known limitations

docs/ROADMAP.md makes "documented known limitations" a release gate. This file lists what Harmonia does not do
yet, what has not been checked yet, and the deliberate trade-offs a learner or maintainer may notice. Update it
whenever an item is resolved (link the evidence) or a new one is found.

Nothing below has been verified on a real device or a real guitar unless it says so. See
[testing/MANUAL_TESTS.md](testing/MANUAL_TESTS.md) for the checks that are still open.

## Musical and physical

- **No voicing is physically verified yet.** Every catalog voicing has `physicallyVerified: false`
  (src/catalog/voicings.ts). That includes both D/F# shapes: `dfs-full` (four fingers, opt-in) and `dfs-partial`
  (A string muted by the index finger, high E not strummed). Pitches and chord names are computed and validated
  automatically (`npm run validate:catalog`). Fingerings, ringing strings and "one finger moves" claims still need
  a player (MANUAL_TESTS section 2, ADR 0004).
- **"Tension and release" works in both directions on purpose.** The `tension-release` neighbor category applies
  both from a sus/7/maj7 chord to a triad and from a triad to a tension chord (ADR 0003). The descriptor only says
  "may feel like it settles" in the tension → triad direction. Learners may expect a one-way label.
- **Equal loudness is an energy approximation.** Strums are balanced so that the total energy is the same for any
  number of strings (ADR 0005). There is no perceptual weighting (Fletcher–Munson / ISO 226 equal-loudness
  contours) and no measurement on real speakers. Chords with more low strings may still sound louder or softer on
  phone speakers. This needs checking in MANUAL_TESTS A7.
- **The sound is a synthesized plucked-string approximation**, not a recorded guitar (ADR 0005). Timbre and
  sustain differ from a real acoustic guitar.

## Microphone

- **The microphone is experimental, unmeasured and off by default.** It is used only for single-note (open
  string) practice, never for chords, and only after the learner turns on "Use the microphone for single-note practice"
  (Settings, Experimental microphone) and then presses the microphone button in a note practice. Its accuracy has not been measured on any real device. The
  protocol in [testing/MIC_MEASUREMENT_PROTOCOL.md](testing/MIC_MEASUREMENT_PROTOCOL.md) has not been run. Harmonia
  makes no chord-recognition claim.

## Learners and usability

- **No beginner usability sessions yet.** The release gate asks for at least five beginners (first sound in two
  taps, first playable transition in 60 s, first-use task with no instructions). None have been run
  (MANUAL_TESTS section 3). The wording of descriptors, banners and lessons is therefore unvalidated.
- **Beats per chord are fixed at 4.** The domain supports per-entry beats (`setEntryBeats` in
  src/domain/sequence.ts), and saved sequences store them. The UI does not offer a way to change them yet. Every
  chord added from Explore gets four beats.

## Data and storage

- **The Explore draft is not persisted.** The sequence being built in Explore lives in memory. A reload, a closed
  tab or an accepted app update (ADR 0010) clears it unless it was saved first. The update banner warns about this.
- **Session-only mode loses everything on reload.** When IndexedDB is unavailable (some private modes, disabled
  storage), Harmonia keeps working in memory and shows a session-only warning. Closing or reloading the app clears
  all sequences and progress made in that session.
- **No persistent-storage guarantee.** Harmonia asks the browser to keep its data
  (`navigator.storage.persist()`, src/persistence/storage.ts), but browsers may decline or not support the request.
  Even then, data can be evicted under storage pressure. Safari in particular can clear the site data of web apps
  that have not been used for a while. Use **Library → Keep a copy → Export phrases (JSON)** to keep a copy of
  saved sequences. Discovery progress is not included in the export.
- **Corrupt records are kept, not deleted.** A stored record that fails validation is skipped on read, reported
  once in the console, and left in place (ADR 0006). Unrelated data keeps loading. There is not yet a UI that tells
  the learner a record was skipped, and there is no way to clear corrupt records from inside the app.

## Platform and testing

- **WebKit offline is untested.** The automated offline test (service-worker reload with no network) runs on
  Chromium only. Offline behaviour on iOS / iPadOS Safari and macOS Safari is a manual check that has not been run
  yet (MANUAL_TESTS A13).
- **Playwright WebKit is pinned to 1.58.2.** `@playwright/test` and `playwright-core` are pinned (package.json
  `overrides`) because 1.58.2 is the newest release whose WebKit build runs on the macOS 14 development machine.
  WebKit emulation is not real mobile Safari, so real-device checks stay manual (ADR 0001).
- **No real-device audio checks yet.** Latency, interruption (calls, alarms, Bluetooth) and background behaviour
  are covered only by emulated tests and the planned manual matrix (MANUAL_TESTS section 1). The interruption e2e
  test simulates an interruption with `AudioContext.suspend()`.
- **Icons are rendered, not hand-tuned.** Until this review the app shipped only an SVG icon. iOS ignores SVG
  manifest icons, and the artwork extended past the maskable safe zone. PNG icons are now rendered from
  `public/icon.svg` with Playwright's Chromium (`node tests/e2e/tools/render-icons.mjs`): 192 and 512 px (`any`), a full-bleed 512 px maskable icon with the
  artwork inside the central 80%, and a 180 px `apple-touch-icon`. Re-render them whenever the artwork changes.
  They have not been checked on a real Home Screen or launcher (Android adaptive masks, iOS).

## Open items from the post-build review

These were raised in the review and are not yet resolved by a code change or a measurement:

- Real-device runs of every MANUAL_TESTS table (audio, guitar, usability, VoiceOver/TalkBack, 200% zoom).
- The ambiguity threshold for transition descriptors and the "no shared notes" chip wording (ADR 0009, open
  questions).
- Update-banner wording, and whether the draft should be autosaved (ADR 0010, open questions).
- Whether playback should offer "Resume sound" inside an open Practice sheet (ADR 0009).
