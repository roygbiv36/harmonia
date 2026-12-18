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
- **The default voice is one recorded steel-string guitar** (CC0 samples, ADR 0018), pitch-shifted between
  recorded roots. Nobody has listened to it on a real device yet. The synthesized voice (ADR 0005) remains only as
  the fallback while the samples load.

## Listening (beta, ADR 0016)

- **Real-guitar accuracy is not measured.** Every number comes from synthetic audio
  ([testing/LISTENING_SYNTHETIC_RESULTS.md](testing/LISTENING_SYNTHETIC_RESULTS.md)). The real-guitar protocol
  ([testing/LISTENING_REAL_GUITAR_PROTOCOL.md](testing/LISTENING_REAL_GUITAR_PROTOCOL.md)) and the device checks in
  MANUAL_TESTS section L are NOT YET RUN. Every listening surface shows "Listening — tested on synthetic audio;
  real-guitar accuracy not yet measured", and the app never says "correct".
- **Known failure modes on synthetic audio** (ADR 0015) that learners may meet:
  - about 30% of clean strums come back "Didn't quite catch that — strum again";
  - 2.2% of chord-changing mistakes are accepted;
  - a lost octave doubling is not caught (46% accepted), so "Sounds like Em" does not mean every string rang;
  - Bm7 open is almost never confirmed;
  - phone microphones cut bass, so a lone low string may be reported "missing". The UI words that softly
    ("let the low E ring").
  - unwanted open strings are caught about half the time;
  - D/F# partial can read as a false "not yet";
  - verdicts arrive about 250–330 ms after the strum.
- **The world crosses on a heard neighbour** only for a verified match, or for an identification margin of at
  least 0.15. On a real guitar this could still cross by mistake. Playing the chord Lumen came from steps back.
- **Transitions need 3 clean heard A→B cycles,** and a miss on B starts the cycle again. This is a synthetic-audio
  choice; real players may find it strict.
- **Speaker playback is muted out, not cancelled.** While Harmonia plays, listening is paused and a 0.3 s tail is
  ignored. A strum played over the app's own sound is missed, and headphones are recommended once.
- **One microphone user at a time.** The experimental single-note practice borrows the microphone, and listening
  shows "Resume listening" afterwards.
- **Main-thread cost is measured only in emulated Chromium** (docs/redesign/listen/L2-PERFORMANCE.md). The core
  runs in a Worker: there are 0 long tasks in steady state, plus one ~150 ms long task when listening starts. Not
  measured on real phones or Safari.
- **Island completions do not show their evidence in the songbook.** They are stored as `detected` or
  `self-report`; only the learned shapes show "Heard N times".
- **The first-sound step accepts any strum** as "your strings ring". Its Em step needs a verified Em.

## Microphone

- **The single-note practice microphone (ADR 0007) is experimental, unmeasured and off by default.** Chord
  listening is the separate beta above. The single-note practice is used only for open-string practice, and only after the learner turns on "Use the microphone for single-note practice"
  (Settings, Experimental microphone) and then presses the microphone button in a note practice. Its accuracy has not been measured on any real device. The
  protocol in [testing/MIC_MEASUREMENT_PROTOCOL.md](testing/MIC_MEASUREMENT_PROTOCOL.md) has not been run.

## Learners and usability

- **No beginner usability sessions yet.** The release gate asks for at least five beginners (first sound in two
  taps, first playable transition in 60 s, first-use task with no instructions). None have been run
  (MANUAL_TESTS section 3). The wording of descriptors, banners and lessons is therefore unvalidated.
- **Beats per chord default to 4.** Every chord woven at the Loom or added in the songbook gets four beats; they
  can be changed per chord on the songbook's writing page.

## Data and storage

- **The songbook's page being written is not persisted.** It lives in memory. A reload, a closed tab or an
  accepted app update (ADR 0010) clears it unless it was kept first. The update banner warns about this.
- **Session-only mode loses everything on reload.** When IndexedDB is unavailable (some private modes, disabled
  storage), Harmonia keeps working in memory and shows a session-only warning. Closing or reloading the app clears
  all sequences and progress made in that session.
- **No persistent-storage guarantee.** Harmonia asks the browser to keep its data
  (`navigator.storage.persist()`, src/persistence/storage.ts), but browsers may decline or not support the request.
  Even then, data can be evicted under storage pressure. Safari in particular can clear the site data of web apps
  that have not been used for a while. Use **Songbook → Keep a copy → Save songs to a file** (JSON) to keep a
  copy of saved songs. Island progress is not included in the export.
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

## Visual redesign (R0–R4)

- **No human has approved the visuals.** The owner waived the human visual-approval gate ("no approvals just do
  everything", 2026-12-17). Agent screenshot review and one independent agent critic pass replaced it (ADR 0014,
  docs/redesign/R4-REVIEW.md). MANUAL_TESTS R12 is still open.
- **Real-device feel is unmeasured.** Frame pacing was measured only in emulated Chromium with a 4× CPU throttle
  (docs/game/G1-PERFORMANCE.md). Touch latency, strum-swipe feel, iOS first-touch unlock and the sync of
  string lights with audible sound have not been checked on hardware (MANUAL_TESTS 4b, all NOT YET RUN).
- **Light/sound sync relies on reported latency.** String lights are delayed by the scheduler lookahead plus the
  AudioContext's `outputLatency` (or `baseLatency`). Browsers report these inconsistently, especially with
  Bluetooth output, so lights may lead or lag on some devices.
- **The art bible still lists rose as a decorative color.** R4 reserves rose for feedback (changed pitch) and
  removed it from the art; docs/ART-BIBLE.md is an owner document and was not edited.
- **WebKit offline and WebKit performance are not automated.** The offline e2e test and the performance probe run
  on Chromium only.
- **Screen-reader wording is unvalidated with real users.** Names and descriptions are tested in jsdom and with
  axe; no VoiceOver or TalkBack session has been run.

## The game world (G1–G4, ADRs 0017–0022)

- **All seven islands are places in the world.** The pre-game Explore, atlas, discovery, Library and Phrase scenes
  and their art were removed in G4. Their app actions and pure helpers remain, and old routes open the world (the
  library and phrase routes open the songbook).
- **Heard crossings are unmeasured on real guitars.** A crossing needs either a verified match of the expected chord
  or an identification with margin ≥ 0.15. Both thresholds come from synthetic audio (ADR 0015 and 0016).
  MANUAL_TESTS section G is NOT YET RUN. Close pairs (Dsus2 against D, the two D/F# shapes) may need distinct
  alternatives after device tests (ADR 0020).
- **Answers to the Hummer wait for its song to end.** Listening self-mutes while the app plays (ADR 0016), so a
  learner who answers over the song is not heard. Lumen's tip says "I stop listening while the world sings".
- **Guitar-only play is verified only with a scripted listener.** One tap, then listener events alone, completes
  every island: the e2e suites `g1-world`, `g2-islands` and `g3-islands` and the G4 final-shots journey
  (`tests/e2e/zz-final-shots.spec.ts`). How reliably a real pluck pair registers as a double-pluck, and whether
  strings ringing on after a strum ever leak into one, has not been measured on a guitar (MANUAL_TESTS G10–G12, NOT
  YET RUN). The detector's window (0.12–1.5 s) and the 0.6 s quiet time after a strum are untuned guesses.
- **Signposts carry at most four options** (A, D, G, B). Moss Hollow shows the four next unvisited islands, and the
  rest are on the map.
- **Performance was measured only in emulation.** G4 fixed the frame-budget regression. At 4× CPU throttle in
  emulated Chromium (Pixel 7 profile), every scenario now has a p95 frame time of 26 ms. Before the fix it was
  47–102 ms. Strum acknowledgement p95 is 26–80 ms. See docs/game/G1-PERFORMANCE.md, "G4". None of this has been
  measured on a real phone or in Safari (MANUAL_TESTS G6).
- **Off-screen stones and signposts are pinned to the screen edge** with an arrow (G4, ADR 0017 "G4 polish").
  In the G4 journey at 390 × 844 and 1440 × 900 no pinned control overlaps another control
  (`tests/e2e/zz-final-shots.spec.ts` lists the layout problems). Where a small screen is too crowded, a signpost
  stays where it stands rather than cover a control, so it can sit partly off screen; this happens, for example,
  at the Listening Arch with the strings on screen open on a 390 × 664 viewport. Its paths still work by plucking
  the carved string.

  Mechanism controls (the Hummer, lanterns, flowers, hearths, the stones' Low path) are not pinned, so they can be
  partly off screen on a phone. They are reachable by playing, and the camera frames them when Lumen walks to them.
- **The moment toast is not avoided by everything.** It floats above the controller for a few seconds after a
  mechanism wakes. Pins step around it, but it can briefly cover a stone label near the bottom of the screen.
- **The world camera is close, and sometimes has to pull back.** Lumen is 64 px tall on a 390 px phone and about 96
  px on desktop. Where the stones in reach do not fit side by side, the camera pulls back to at most 92 % of that,
  so Lumen is never smaller than about 60 px. Stones still out of frame are pinned to the edge (above).
- **Practice is in the pause menu, not in the world.** A timer-free practice loop in the world has not been
  designed yet.
- **Juice is checked in screenshots and by reduced-motion e2e only.** Whether the resonance rings, plank sparks and
  push-in feel in time with the sound on a real phone is MANUAL_TESTS G14 (NOT YET RUN).
- **No human visual review of the world.** The owner waived the gate. The agent checked the art against
  docs/ART-BIBLE.md in screenshots (docs/game/g1, g2, g3 and final).

## Personal model and voice (ADR 0019, opt-in)

- **Measured only on synthetic audio and in-app held-out strums,** not on the owner's real guitar
  (docs/testing/PERSONAL_MODEL.md, NOT YET RUN). Eight strums per chord may be too few in a real room.
- **The model does not notice when it stops fitting the room** (a new guitar, microphone or room). It can only name
  another chord, so a mismatched model mostly loses its upgrades.
- **Building the voice runs on the main thread** (about 0.5–1 s per note on a laptop), and a partial personal voice
  mixes timbres within a chord.

## Open items from the post-build review

These were raised in the review and are not yet resolved by a code change or a measurement:

- Real-device runs of every MANUAL_TESTS table (audio, guitar, usability, VoiceOver/TalkBack, 200% zoom).
- The ambiguity threshold for transition descriptors and the "no shared notes" chip wording (ADR 0009, open
  questions).
- Update-banner wording, and whether the draft should be autosaved (ADR 0010, open questions).
- Whether playback should offer "Resume sound" inside an open Practice sheet (ADR 0009).
