# Manual and real-device test plan

Automated tests cover pitch math, voicing validation, ranking, scheduling (with a fake clock), the practice
state machine, persistence and migrations, and browser interactions in emulated devices. Some things can only
be checked by a person with a real device and a real guitar. This document lists those checks and records the
results.

**Current status: none of these checks have been run yet.** Every results table below says `NOT YET RUN`.
Until a row is filled in with a date, device and tester, do not describe that behaviour as verified.

## 1. Actual-device audio checks

Run on each device listed in the matrix. Use the production build (`npm run build && npm run preview`, or the
deployed static site) over HTTPS or localhost.

| # | Check | Pass criteria |
|---|---|---|
| A1 | Fresh load | No sound and no permission prompt on load. "Enable sound" is visible. |
| A2 | First sound | Tap "Enable sound", then "Play": Em sounds within ~100 ms, strummed low → high, no clicks or distortion. |
| A3 | Volume | The volume slider audibly changes level. At 100% the output does not clip (limiter). |
| A4 | Mute | With mute on, nothing sounds from Play, tiles or progression playback. |
| A5 | Stop | Stop silences a long progression within ~50 ms, with no lingering tails above a quiet decay. |
| A6 | Single string | Each string-audition button plays that string's pitch. A muted string makes no sound. |
| A7 | A/B compare | Dsus2 vs D vs Dsus4 sound equally loud and equally long. |
| A8 | Tempo | 80 BPM with four beats per chord ≈ 3.0 s per chord (stopwatch over 4 chords ≈ 12 s). Check 40 and 160 BPM. |
| A9 | Beat indicator | The visual beat stays in sync with the audible strum (no visible drift over 2 minutes). |
| A10 | Interruption | A phone call or alarm, or switching apps, during playback: playback stops or pauses cleanly. Returning lets you resume or replay without reloading. |
| A11 | Background | Locking the screen during playback: no audio keeps playing in the background. |
| A12 | Headphones / Bluetooth | Unplugging or disconnecting does not crash the app. Note the BT latency observed. |
| A13 | Offline | After one online visit, airplane mode + reload: the app loads and audio works. |
| A14 | Update | A new deploy while a progression plays does not interrupt it. The update applies when idle. |
| A15 | Scene: first touch (R2) | On a fresh load (intro shown), touching one string and lifting the finger turns sound on and plays that string's pitch in the same tap. No second tap and no permission prompt. On iOS, check that the ring/silent switch behaviour is noted. |
| A16 | Scene: string touch latency (R2) | With sound on, a string sounds on finger-down (not on lift). Note the perceived delay. A swipe across three or more strings strums once, low to high or high to low in the swipe direction. |
| A17 | Scene: light follows sound (R2) | During a strum the string glow and voice lights move low → high in step with the audible strum (no visible lead or lag). With reduced motion on, only a static amber highlight appears. |
| A18 | Scene: preview audition (R2) | With sound on, tapping a neighbor body auditions it quietly. With sound off it stays silent. "Move here" never plays by itself. |

### Device matrix (results)

A15–A18 cover the R2 illustrated Explore scene. They have NOT YET BEEN RUN on any device. Automated tests only
prove that the gesture calls `enableSound()` then plays (vitest) and that a Chromium/WebKit click creates one
AudioContext and starts buffer sources (Playwright). They say nothing about audible output.

| Device / OS / Browser | A1 | A2 | A3 | A4 | A5 | A6 | A7 | A8 | A9 | A10 | A11 | A12 | A13 | A14 | Tester / date |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| iPhone, iOS Safari | NOT YET RUN | | | | | | | | | | | | | | |
| iPad, iPadOS Safari | NOT YET RUN | | | | | | | | | | | | | | |
| Android phone, Chrome | NOT YET RUN | | | | | | | | | | | | | | |
| Desktop macOS, Safari | NOT YET RUN | | | | | | | | | | | | | | |
| Desktop, Chrome | NOT YET RUN | | | | | | | | | | | | | | |
| Desktop, Firefox | NOT YET RUN | | | | | | | | | | | | | | |

## 2. Real-guitar checks (musical and physical)

Pitches are computed and validated automatically (`npm run validate:catalog`). Fingerings and transitions are
curated (ADR 0004) and need a player to check them.

| # | Check |
|---|---|
| G1 | Each catalog voicing, played with the shown fingering, rings with no buzzing or accidentally muted strings, and matches the app's audition (tune to standard first). |
| G2 | Muted strings shown with × can practically be avoided or damped (especially dfs-partial: A muted by the index finger, high E not strummed). |
| G3 | Transitions labelled "1 finger moves" are physically one-finger changes: Em→E, Dsus2→D, Cmaj7→C, Am→Am7, A→Asus2, G→G/B, E→E7. |
| G4 | Default suggestions never need a barre, more than three fingers, or frets above 4. |
| G5 | The Bm7 stretch and the four-finger D/F# are reasonable as explicit opt-ins. |
| G6 | Finger comfort: rate each starter shape 1–5 for a beginner hand. Record anything rated ≤ 2. |
| G7 | Curriculum lesson 6: the G → G/B → Em bass line is audible on an acoustic guitar. |

| Voicing / transition | Guitar | G1 | G2 | G3 | G6 comfort | Player / date |
|---|---|---|---|---|---|---|
| all | acoustic | NOT YET RUN | | | | |
| all | electric | NOT YET RUN | | | | |

## 3. Beginner usability sessions (release gate: at least five beginners)

Measure locally with a stopwatch and notes. No telemetry.

| Task | Target | P1 | P2 | P3 | P4 | P5 |
|---|---|---|---|---|---|---|
| First sound | ≤ 2 intentional taps | NOT YET RUN | | | | |
| First playable transition | ≤ 60 s | | | | | |
| Reproduce a saved three-chord sequence without looking at chord names | yes/no | | | | | |
| First-use task with no instructions | yes/no | | | | | |

## 4. Accessibility (manual, in addition to automated checks)

| # | Check | Result |
|---|---|---|
| X1 | VoiceOver (iOS): explore Em, hear the string/fret/finger/pitch descriptions, select a neighbor, add it to the sequence, play it. | NOT YET RUN |
| X2 | TalkBack (Android): same flow. | NOT YET RUN |
| X3 | Keyboard only (desktop): every control is reachable, focus is visible, the practice dialog traps focus and Escape closes it. | NOT YET RUN |
| X4 | 200% browser zoom: no loss of content or function. | NOT YET RUN |
| X5 | Reduced motion (OS setting and in-app override): no movement animations. | NOT YET RUN |

## 4b. Redesign (R4) checks on real devices

These cover the illustrated world (docs/CREATIVE-DIRECTION.md R4). Automated tests run in emulated Chromium and
WebKit, which cannot show audible latency, touch feel, frame pacing on a real GPU or the behaviour of a real
screen reader. **None of these checks have been run.** Do not call the redesign "verified on devices" until rows
are filled in with a date, device and tester.

| # | Check | Pass criteria | Result |
|---|---|---|---|
| R1 | iOS first-touch unlock | Fresh load on iPhone Safari (ring/silent switch on and off): the first touch on a string turns sound on and plays that string in the same tap. No permission prompt. Note what the silent switch does. | NOT YET RUN |
| R2 | Strum swipe | A finger swipe across three or more strings strums once, in the swipe direction, without scrolling the page. A slow swipe plucks each string it crosses. Vertical page scroll still works outside the neck. | NOT YET RUN |
| R3 | Vibration and lights in sync | During a strum and during phrase playback, string vibration and the voice lights start with the audible note: no visible lead or lag, including with Bluetooth headphones (the app adds the reported output latency). Note any offset. | NOT YET RUN |
| R4 | 60 fps feel | On a mid-range Android phone and an older iPhone: strum, preview/commit Em → Em7, open the Journey atlas, play a saved phrase. Motion looks smooth; no stutter longer than a blink. Compare with docs/redesign/R4-PERFORMANCE.md (emulated). | NOT YET RUN |
| R5 | Reduced motion | OS "Reduce motion" on, and separately the in-app setting: no vibration, drifting, path drawing or scene fades. State changes still show (static highlight, rings, words). | NOT YET RUN |
| R6 | VoiceOver (iOS) flow | First run: hear "Touch a string", touch a string, hear Em7 offered, preview it (each changing string says where it goes), Move here, hear the change and kept notes, add to the phrase, save it, find it in the Library. | NOT YET RUN |
| R7 | TalkBack (Android) flow | Same as R6. Also open the Journey atlas, hear the lantern suggestion, Skip it, open a discovery and go back. | NOT YET RUN |
| R8 | Keyboard and switch access (desktop) | Strings are one Tab stop with arrow keys between them; preview, cancel (Escape) and commit work; focus is always visible; the Moment chip never takes focus. | NOT YET RUN |
| R9 | 200% zoom and large text | Browser zoom 200% at 1280 × 800, and iOS Larger Text: nothing is cut off, no sideways scrolling, every control still reachable. | NOT YET RUN |
| R10 | Touch targets on a small phone | On a 320-point-wide device (iPhone SE 1st gen or emulated equivalent on hardware): every control is easy to hit; the preview card's Move here and the strings never overlap. | NOT YET RUN |
| R11 | Offline art | After one online visit, airplane mode, reload: every scene shows its art (atlas islands, all seven discoveries, phrase orrery, library shelves) and fonts. | NOT YET RUN |
| R12 | Visual review on device | A person compares the device screens with docs/ART-BIBLE.md and docs/redesign/r4 screenshots: no clipped text, no muddy contrast in sunlight, colors read as described (amber = same pitch, rose = changed pitch). | NOT YET RUN |

## 5. Microphone (M4)
See [MIC_MEASUREMENT_PROTOCOL.md](MIC_MEASUREMENT_PROTOCOL.md). The single-note practice microphone stays
experimental and off by default until that protocol has been run and published. Chord listening is section L.

## L. Listening on real devices (L2, ADR 0016) — all NOT YET RUN

Listening is tested only on synthetic audio and with a scripted listener in e2e (`tests/e2e/l2-listening.spec.ts`).
Automated tests cannot open a real microphone, so each check below needs a person and a real guitar. Run the
accuracy protocol in [LISTENING_REAL_GUITAR_PROTOCOL.md](LISTENING_REAL_GUITAR_PROTOCOL.md) separately. Record the
device, browser, guitar, room and date with each result.

| ID | Check | Setup | Pass when | Result |
| --- | --- | --- | --- | --- |
| L1 | No microphone before the tap | Fresh install on a phone (iOS Safari, Android Chrome) and a laptop | No permission prompt or recording indicator until "Listen to my guitar" (first run, glyph menu, Settings, practice, discovery or phrase panel) is tapped. | NOT YET RUN |
| L2 | Permission denied | Deny the prompt; also revoke it in site settings and reload | Calm "can’t use the microphone, and that’s fine" notice; touch works at once; no error wall; Settings shows it off. | NOT YET RUN |
| L3 | First 60 seconds by guitar | Tuned acoustic guitar, quiet room, phone on a table about 50 cm away | Strum Em → Em7 appears with "Lift your ring finger"; playing Em7 moves there with the Undo chip; playing one of the next two chooses it. | NOT YET RUN |
| L4 | Per-string feedback | Deliberately mute the D string, then play a wrong fret on it | The neck shows "let it ring" or "heard X" on the right string; the caption names the string and finger; nothing says "correct". | NOT YET RUN |
| L5 | Uncertain is calm | Strum very softly or partially | "Didn’t quite catch that — strum again", never an error. | NOT YET RUN |
| L6 | Speaker self-playback | Laptop speakers, no headphones: press Play while listening | The glyph says "paused while Harmonia plays"; the app's own Em does not count as a strum; listening resumes afterwards. | NOT YET RUN |
| L7 | Headphones | Wired and Bluetooth headphones | Strums are heard during and after app playback; the Bluetooth output latency does not trigger false moves. | NOT YET RUN |
| L8 | Noisy room | Kitchen or café noise, TV talking | No moves or completions from noise alone over 2 minutes; strums are still heard, or "didn't catch that" appears. | NOT YET RUN |
| L9 | Phone vs laptop microphone | Same guitar on a phone and on a laptop | The low E is not falsely reported missing on most clean Em strums (phone mics cut bass; see ADR 0015 failure mode 3). | NOT YET RUN |
| L10 | Practice by listening | Practice Em, then Em → C | Single chord completes as "Heard by Harmonia"; the transition counts clean changes 1 → 3; Got it still records "your own report". | NOT YET RUN |
| L11 | Discoveries | Lantern Bridge, Flower Garden, Bass Stones, the Loom | Each place lights or advances on the heard chord or bass note; the touch path still completes each place. | NOT YET RUN |
| L12 | Phrase | Record by playing Em, G, D; then Play along | Chords are appended in order without repeats; the arm follows at your pace; the summary matches what you played. | NOT YET RUN |
| L13 | Tuner | Detune the A string 20 cents flat, then tune it | The needle and the readout ("A string: 20 cents flat — tune up a little") agree with a reference tuner within about 5 cents; "In tune" appears and holds. | NOT YET RUN |
| L14 | Background and interruptions | Lock the phone, take a call, switch apps | Listening pauses and offers "Resume listening"; nothing restarts the microphone without a tap. | NOT YET RUN |
| L15 | Screen reader | VoiceOver (iOS), TalkBack (Android) | The glyph announces its status in words; heard verdicts and string words are announced politely; the tuner readout is readable. | NOT YET RUN |
| L16 | Main-thread feel on a phone | Mid-range Android phone | No visible stutter in the string animation when strums are analysed (the Worker path; see docs/redesign/listen/L2-PERFORMANCE.md). | NOT YET RUN |

## G. The game world on real devices (G1, ADR 0017) — all NOT YET RUN

The world is covered in e2e by touch, keys and a scripted listener (`tests/e2e/g1-world.spec.ts`,
`tests/e2e/l2-listening.spec.ts`). These checks need a person, a real device and (for G3–G5) a real guitar.

| ID | Check | Setup | Pass when | Result |
| --- | --- | --- | --- | --- |
| G1 | First run feels like a game | Fresh install on a phone; a beginner who has not seen Harmonia | Within 60 s, without help: wakes the arch, crosses to Em, hears the Hummer and befriends it (by guitar or by touch). | NOT YET RUN |
| G2 | Touch play one-handed | Phone held in one hand | Aim + Go or tap-twice on a stone is reachable with the thumb; no mis-taps on neighboring stones; drag pans, pinch opens the map. | NOT YET RUN |
| G3 | Heard crossing | Tuned guitar, quiet room | Playing a reachable neighbor crosses its bridge with no app sound over the guitar; a clean Em at the arch raises the first bridge. | NOT YET RUN |
| G4 | Answering the Hummer | Tuned guitar | After the Hummer sings (listening pauses during its song), playing Em7 befriends it; playing something else never scolds. | NOT YET RUN |
| G5 | Lanterns by guitar | Tuned guitar | D, Dsus2 and Dsus4 each light their lantern; playing the chosen ending again offers the sky-bridge. | NOT YET RUN |
| G6 | Strum acknowledgement | Mid-range Android, iPhone | Lumen's lantern flares within a frame or two of a touched strum, in time with the sound (target < 100 ms). | NOT YET RUN |
| G7 | Reduced motion | OS reduce-motion on | Lumen fades between stones, the camera cuts, nothing slides or drifts. | NOT YET RUN |
| G8 | Screen reader | VoiceOver, TalkBack | Every stone, rune, lantern, creature and mist path reads as a sentence; "Where am I" (I, or the pause menu) lists the place, the nearby chords and what is around. | NOT YET RUN |
| G10 | Guitar only, start to onward | Tuned guitar, phone on a stand, a learner told only "tap once, then play" | After the one tap, the arch, Lantern Bridge and the sky-bridge to the Color Garden are completed with no further touch: each stone's engraved fingering is readable from playing distance, the Hummer sings on arrival, playing the previous chord steps back. | NOT YET RUN |
| G11 | Double-pluck gestures | Tuned guitar | Low E twice (about half a second apart) replays the song; high E twice gives the next hint; A/D on a signpost walks its mist path. Count misfires over 20 tries each. | NOT YET RUN |
| G12 | No gesture mid-chord | Tuned guitar | Strumming chords and letting them ring, then picking single notes of a chord, never triggers hear, help or a signpost (20 strums, 20 arpeggios). | NOT YET RUN |
| G13 | Game feel on a phone | Phone, portrait, a learner who has not seen Harmonia | The world reads as a game screen, not an app: no tab bar or dock; Lumen and the stones are big enough to read at arm's length; the pause glyph is found without help; the signposts read as signposts. | NOT YET RUN |
| G14 | Juice in time | Phone with sound, motion on | Resonance rings leave Lumen's stone with the strum (not before it); sparks run the planks as Lumen crosses; the push-in on a bridge never feels like a jolt; all of it is gone with reduce-motion on. | NOT YET RUN |
| G9 | Upgrade from L2 | A device with L2 progress (completed discoveries, saved phrases) | After the update: saved phrases intact, completed discoveries shown as visited islands, discovery 1 → arch awake, discovery 2 → lanterns lit. | NOT YET RUN |
| G3-1 | Falling Stones by guitar (ADR 0020) | Tuned guitar, quiet room | G, then G/B (x20003, low E silent), then Em raise the stones in bass order; a G/B that rings the low E is heard as not-yet (not G/B), never as a crossing. Record identification margins for G vs G/B. | NOT YET RUN |
| G3-2 | D/F# low path | Tuned guitar, two learners | Both D/F# shapes (dfs-full, dfs-partial) are physically playable and heard as D/F#; until then the copy keeps saying they are untested. | NOT YET RUN |
| G3-3 | Loom keep by guitar | Tuned guitar | Walk 3–4 stones, A twice keeps the song (it appears in the songbook with the same voicings); A twice again adds no copy. | NOT YET RUN |
| G3-4 | Map travel by chord | Tuned guitar | With the map open (B twice at Moss Hollow), each island's chord travels there; check D vs Dsus2 and E vs Em are not confused (20 strums each); B twice closes the map. | NOT YET RUN |
| G3-5 | Songbook play-along | Tuned guitar | In the songbook, G twice starts play-along; each heard chord moves Lumen one stone; Lumen in the world never moves while the book is open. | NOT YET RUN |

## 6. Automated-test notes

### Resolved: mobile-webkit axe failures (formerly reported as 30 s timeouts)
Three axe scans in `tests/e2e/quality-gates.spec.ts` failed only on the `mobile-webkit` project (Playwright
1.58.2, iPhone 14 emulation, a 390 × 664 viewport once the browser chrome is subtracted): "Explore (after a
change, with a sequence)", "Library (empty and with a phrase)" and "Settings sheet". In the full parallel run
they were reported as exceeding the 30 s test timeout.

**Root cause: real `target-size` violations, not slow axe.** Re-run on their own against the same build with a
180 s limit, all three finished in about 3 s each. Each failed with a serious `target-size` violation ("All touch
targets must be 24px large, or leave sufficient space"):
- Explore and Settings: the six string-audition buttons ("Play string 6, low E, open (E)" and the rest).
- Library: a button in the lower part of the screen.
In both cases the page content scrolled underneath the sticky bottom navigation (`nav[aria-label=Main]`). At
390 × 664 the nav sat on top of the string row, so those targets were partly covered and their exposed area was
below 24 px. Taller Chromium viewports (Pixel 7) happened not to put a target under the nav, which is why only
WebKit failed. On a real phone this is a real defect: a tap on the lower part of a string button hits the nav.

**Fix.** The shell was changed, not the tests. The scrolling `<main>` and the bottom nav are now separate flex
rows, so content can no longer sit underneath the nav. The axe tests are unchanged: no longer timeout and no rule
exclusions. `tests/e2e/layout.spec.ts` now checks the underlying geometry directly:
- no focused element overlaps the nav while tabbing at 390 × 844, 844 × 390 and 320 × 568;
- no sideways scrolling at 320 × 256 and 400 × 300;
- Left-hand mirroring reaches every diagram;
- Stop stays in view after scrolling;
- an `AudioContext.suspend()` interruption offers Resume without a reload.

Lesson: when an axe scan "times out" in one engine only, re-run it on its own with a long limit before blaming
the tool.
