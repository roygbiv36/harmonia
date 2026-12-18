# G1 performance: the game world

How fluid the game world is (ADR 0017). Measured with `scripts/perf/measure-g1.mjs`: first on 2026-12-17 (G1), and
again on 2026-12-18 for G4 (the newest results come first).

## Method

- **Build:** the production build (`npm run build`), served by `npx vite preview --port 4501`.
- **Browser:** Playwright Chromium with the Pixel 7 profile (412 × 839 CSS px at DPR 2.625, touch). The CPU is
  throttled 4× through CDP `Emulation.setCPUThrottlingRate`.
- **Runs:** each scenario runs 5 times on a fresh page.
- **Frame times:** `requestAnimationFrame` deltas, plus long tasks over 50 ms (PerformanceObserver).
- **Strum acknowledgement:** the time from the strum to `data-pose="flare"` on Lumen, read in the page with
  `performance.now()`. A heard strum is timed from the listener callback; a touched strum from `pointerdown`.

**Targets:**
- p95 frame time under 33 ms at 4× throttle;
- a strum acknowledged visually in under 100 ms.

Emulation is not a phone. These numbers rank changes, not devices; MANUAL_TESTS G6 covers hardware.

## G4: the regression found and fixed (2026-12-18, 5 runs per scenario)

By the end of G3 the world had become much slower than the G1 numbers below. The G2 and G3 islands, the map and the
songbook had added art and controls without re-measuring. G4 measured the G3 build again, found the cause and fixed
it.

**Method.** Both builds ran back to back on the same machine, which was quiet (load average about 1.4). The script,
profile and throttle are those of "Method" above, with 5 runs per scenario.

- **Before** is the G3 build (main at 8ba987b), served from a copy of its `dist/`.
- **After** is the G4 build.

| Scenario | p95 before | p95 after | p50 before / after | Frames > 33 ms before / after | Long tasks before / after (max) | Strum ack p50 / p95 before → after |
| --- | --- | --- | --- | --- | --- | --- |
| Heard strum, ×3 (listening start included) | 52.8 | **26.0** | 32.7 / 11.5 | 47 % / 0.9 % | 24 (85 ms) / 5 (88 ms, listening start) | 65 / 91 → 17 / 26 |
| Touched strum, ×3 | 46.5 | **25.9** | 25.5 / 12.1 | 23 % / 0 % | 20 (80 ms) / 0 | 60 / 95 → 62 / 80 |
| Walk: aim + Go, then B, ×3 | 69.0 | **26.0** | 28.5 / 11.3 | 39 % / 0.2 % | 119 (89 ms) / 0 | — |
| Archipelago map out and back | 88.7 | **26.1** | 74.3 / 11.0 | 100 % / 0.3 % | 169 (120 ms) / 3 (55 ms) | — |
| Drag pan | 77.7 | **25.9** | 16.9 / 10.9 | 24 % / 0 % | 124 (83 ms) / 0 | — |
| First minute, guitar only | 102.3 | **26.4** | 76.1 / 11.5 | 95 % / 0.6 % | 356 (207 ms) / 5 (97 ms) | 185 / 211 → 53 / 56 |

All values are in ms.

**Every scenario now meets the 33 ms p95 target, with margin.** Strum acknowledgement meets 100 ms everywhere. The
remaining long tasks happen when listening starts (the Worker and the AudioWorklet spin up) and once when the map
opens. The slow G3 build also produced far fewer frames in the same scenarios (for example 161 against 945 frames
for the map), so its frame counts are not comparable one to one.

**Cause.** Chromium traces (CDP `Tracing`, aggregated by event name) showed `Layerize` and
`PaintArtifactCompositor::Update` taking most of each frame:

- about 3.6 s per walk run before the fix;
- about 0.3 s after it.

The world art placed several hundred `<use href="sheet.svg#symbol">` elements: stones, plants, runes, flowers,
lanterns and the island sprites. Each `<use>` clones a shadow tree. Together they produced a very large number of
paint chunks, which the compositor re-layerized on every camera frame. An experiment that hid just the `<use>`
elements removed the cost, which confirmed the cause.

Separately, the counter-scale custom property `--inv` was set on the world layer, so every zoom step restyled the
whole art subtree as well as the controls.

**Fix** (ADR 0017, "G4 polish"):

1. `scripts/art/standalone-symbols.mjs` writes each symbol of the game kit and the island sheets as its own SVG file
   (`public/art/sym/<id>.svg`; 54 files, about 680 KB, precached). It measures the symbol's real bounding box in
   Chromium so nothing is clipped. `currentColor` symbols get one file per colour they are drawn in.
2. `SymbolImage` (`src/ui/game/symbols.tsx`) draws them with `<image>`, which is one paint chunk with no shadow tree.
   Ids without a standalone file fall back to `<use>`. `symbols.test.ts` checks that every file exists and matches
   its sheet.
3. `--inv` is now set on the overlay that holds the controls, not on the world layer.
4. The edge pins added in G4 read a few boxes only when the camera moved or the overlay changed, and write only when
   a pin changed. They are inside the numbers above.

Screenshots of the arch and the map before and after the fix look the same at the review size (compared side by
side).

## G1 results after the lead-review redesign (5 runs per scenario, G1 build)

The redesign (ADR 0017, "Game presentation") brought the camera much closer (Lumen 64 px tall on a phone instead of
about 46 px), removed the dock so the world fills the screen, moved listening into the pause menu and added juice.
Same script, same profile, same throttle:

| Scenario | Frames | p50 ms | p95 ms | p99 ms | Frames > 33 ms | Long tasks (max) | Strum ack p50 / p95 ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Heard strum, ×3, listening start (pause menu) included | 831 | 22.5 | **41.1** | 58.0 | 97 (11.7 %) | 5 (146 ms, listening start) | 45 / 77 |
| Touched strum, ×3 (the controller's strum) | 990 | 16.0 | **34.5** | 47.2 | 71 (7.2 %) | 0 | 61 / 87 |
| Walk: aim + Go, then B (step back), ×3 | 1121 | 19.3 | **36.0** | 50.9 | 140 (12.5 %) | 4 (64 ms, crossings) | — |
| Archipelago map out and back | 308 | 37.9 | **55.6** | 59.4 | 224 (73 %) | 2 (51 ms) | — |
| Drag pan | 582 | 14.5 | **46.8** | 55.8 | 151 (26 %) | 1 (51 ms) | — |
| First minute, guitar only (title tap, runes, Em, the Hummer sings, Em7) | 954 | 25.8 | **50.8** | 67.7 | 309 (32 %) | 20 (112 ms) | 89 / 90 |

**The 33 ms p95 target is no longer met.** Gameplay p95 went from about 33 ms to 34–51 ms. Strum acknowledgement
still meets its 100 ms target in every scenario (p95 77–90 ms), but with less margin.

What was checked:

- **Not the juice.** With the Web Animations juice removed (`NOJUICE=1`, 3 runs), the touched strum measured
  p95 33.3 ms (33.2 with juice) and the walk 34.5 ms (35.4 with juice): within run-to-run noise.
- **The closer camera is the main cost.** At the Pixel 7 profile the world layer is now drawn at about 1.5× the
  old scale, so about 2.3× as many world pixels are rasterized as the camera pans, and drag pan and the map zoom
  (which cross the most scale and distance) regressed most.
- **The heard-strum window includes the pause menu** (a modal `Sheet` with a backdrop blur over the world) to turn
  listening on, and the first minute includes the title screen, so both carry one-off costs that the old
  always-visible controls did not.

**Left for G2** at the time (recorded in KNOWN_LIMITATIONS): pre-rasterize the world art per zoom band, drop the
Sheet's backdrop blur in the world, and re-measure on hardware (MANUAL_TESTS G6). G4 found that the real cost was
the `<use>` elements (above), so pre-rasterizing was not needed. Hardware is still unmeasured.

`NOJUICE=1` and `ONLY=walk,touchStrum` are experiment switches of the script.

## G1 results before the redesign (5 runs per scenario)

| Scenario | Frames | p50 ms | p95 ms | p99 ms | Frames > 33 ms | Long tasks (max) | Strum ack p50 / p95 ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Heard strum, ×3, listening start included | 863 | 16.6 | 33.7 | 43.4 | 49 (5.7 %) | 5 (105 ms, listening start) | 28 / 56 |
| Touched strum, ×3 (Play) | 1041 | 14.6 | 33.2 | 35.5 | 47 (4.5 %) | 0 | 65 / 72 |
| Walk: aim + Go, then Step back, ×3 | 1418 | 17.1 | 33.5 | 43.7 | 74 (5.2 %) | 6 (77 ms, crossings) | — |
| Archipelago map out and back | 456 | 26.6 | **47.5** | 55.7 | 138 (30 %) | 0 | — |
| Drag pan | 530 | 11.8 | 26.1 | 27.2 | 3 (0.6 %) | 0 | — |
| First minute, guitar only (tap, runes, Em, the Hummer sings, Em7) | 1495 | 15.5 | 32.7 | 45.6 | 64 (4.3 %) | 7 (110 ms) | 55 / 63 |

**Reading the frame numbers.** Frames come in multiples of the 16.7 ms vsync, so a p95 of 33.x ms means that the
95th-percentile frame took two vsyncs.

- **Gameplay scenarios** (strums, walks, the first minute, pan): the p95 sits on the 33 ms target. About 5 % of
  frames take two vsyncs, mostly the React commit at the start of each crossing. Drag pan is well inside the target.
- **Map zoom misses the target:** p95 is 47.5 ms. The world art is a large SVG, and Chromium re-rasterizes it at
  every intermediate scale while zooming. This transition lasts about one second, happens on demand, and is a cut
  under reduced motion. The fix is left for G2: rasterize the art once per zoom band, or swap to a pre-rendered
  overview for the map.
- **Strum acknowledgement meets the target in every scenario:** p95 is 72 ms or less.

## What changed to get here

Before these fixes, the same script measured:
- p95 of 41–53 ms in every scenario;
- a walk p50 of 28.6 ms;
- a touched-strum acknowledgement p95 of 130 ms.

Profiling by elimination (hiding one layer at a time, `exp.mjs` in the agent's scratchpad) showed the world art was
being re-rasterized on almost every frame. These fixes addressed it:

1. **Zoom hysteresis** (`WorldView`, `ZOOM_HYSTERESIS = 0.12`): framing changes smaller than 12 % of the zoom pan
   without zooming. While walking, the camera also frames the destination rather than Lumen's moving position, so
   it eases once instead of re-fitting every frame. The map and sky-bridges still zoom.
2. **Lumen and the companion in their own small SVGs**, moved by composited CSS transforms. Previously they were
   `<g>` elements inside a world-sized SVG, so every walking frame repainted that whole SVG. SVG attributes and
   styles are now written only when they change.
3. **`--inv`** (the counter-scale of world controls) is written only when the zoom changes. Previously it was written
   on every camera frame, which restyled every control.
4. **No backdrop blur in the game HUD.** The glass panels over the moving world use a denser fill instead, because a
   blur under the HUD re-renders on every camera frame.
5. **Touched-strum flare capped at 50 ms after the touch.** The flare still follows the sound's scheduled start, but
   never later than 50 ms after the touch, so audio output latency cannot push the acknowledgement past 100 ms.

## Reproduce

```sh
node scripts/art/standalone-symbols.mjs .   # only after changing the game kit or an island sheet
npm run build
npx vite preview --port 4951 --strictPort --bypass-lock &
node scripts/perf/measure-g1.mjs http://localhost:4951/ 5
```

To compare two builds, serve a copy of the older `dist/` on another port and run the script against both, one
after the other, on a quiet machine.
