# R4 performance

These numbers were measured on 2026-12-17 in emulated Chromium. They are not real-device results. Real-device
feel is MANUAL_TESTS R4, which has not been run yet.

## Method
- **Tool:** `scripts/perf/measure-r4.mjs`. It runs Playwright Chromium 1.58.2 with the Pixel 7 profile (412 × 839,
  DPR 2.625, touch) against the production build (`vite preview`).
- **CPU throttle:** 4×, set through CDP `Emulation.setCPUThrottlingRate`. It is applied after the app has loaded
  and sound is enabled.
- **What is recorded:** the delta between consecutive `requestAnimationFrame` callbacks, and long tasks
  (`PerformanceObserver`, type `longtask`, over 50 ms). Recording covers only the action's window (below).
- **Repetitions:** five fresh pages per scenario, with frames pooled.
- **Scenarios:**
  - **strum:** a pointer swipe across all six strings, then the Play strum (about 2.5 s).
  - **previewCommit:** preview Em7, then Move here (about 2 s).
  - **sceneTransition:** map → Journey. This loads the lazy atlas chunk and fades the scene in (about 1 s).
  - **phrasePlayback:** add Em, preview and commit a neighbor, add it, open the phrase scene, play for 3 s. The
    window includes that setup, so it also contains one commit.
- **Raw output:** [r4/perf-4x-throttle.json](r4/perf-4x-throttle.json).
- **To rerun:** `npx vite preview --port 4391 --strictPort` and then
  `node scripts/perf/measure-r4.mjs http://localhost:4391/ 5`. Add `THROTTLE=1` for no throttle.

## Results (4× CPU throttle, 5 runs each)

| Scenario | Frames | p50 (ms) | p95 (ms) | p99 (ms) | max (ms) | Frames > 33 ms | Frames > 50 ms | Long tasks (count / total / max ms) |
|---|---|---|---|---|---|---|---|---|
| Strum (swipe + Play) | 889 | 11.4 | 26.3 | 27.3 | 42.1 | 2 | 0 | 0 / 0 / 0 |
| Preview + commit Em → Em7 | 739 | 12.0 | 25.9 | 27.2 | 120.4 | 5 | 5 | 5 / 612 / 128 |
| Scene transition (→ Journey) | 476 | 11.2 | 27.1 | 77.7 | 95.3 | 12 | 7 | 5 / 346 / 71 |
| Phrase playback (incl. setup) | 1487 | 12.7 | 26.3 | 27.3 | 120.3 | 5 | 5 | 5 / 612 / 126 |

The same scenarios without throttling (3 runs each) produced no long tasks and no frame over 29 ms.

## Reading the numbers
- **Strumming and playback are smooth.** Under a 4× slowdown there are no long tasks, and p95 is about 26 ms. The
  string vibration and the voice lights are CSS animations (transform and opacity), and their start is delayed to
  the scheduled audio time (ADR 0014). The main thread does almost no work per frame.
- **Commit costs one long task.** Each commit causes about 120 ms of long task under the 4× throttle: one per run
  in previewCommit, and the one inside phrasePlayback's setup. A CDP CPU profile of a commit shows under 10 ms of
  script. The rest is native style, layout and paint as the constellation, neck and island art redraw. In practice
  this is one dropped frame or two on a slow phone, right after Move here. Reducing it would mean fewer
  simultaneous SVG redraws (for example, keeping the island and paths in a layer that is not repainted). That
  work is left open.
- **Scene transition:** the first visit to Journey loads and parses the lazy atlas chunk and decodes the atlas
  art, which costs one long task of about 70 ms under throttle. Later visits are cached.
- **p50 near 11 ms:** headless Chromium does not lock frames to a display refresh, so callbacks arrive at uneven
  intervals of about 8 to 27 ms even when idle. Read p50 and p95 as relative numbers between scenarios, not as
  "fps on a phone".

## Bundle and art
- **Entry chunk:** 415 kB minified, 131 kB gzip. It holds React, the domain engines and Explore. The 500 kB build
  warning is gone.
- **Lazy chunks:**

  | Chunk | Size |
  |---|---|
  | discoveries | 46 kB |
  | library | 22 kB |
  | phrase | 19 kB |
  | atlas | 13 kB |
  | MarkerObject | 12 kB |
  | Practice overlay | 9 kB |
  | Note practice overlay | 7.5 kB |
  | Settings overlay | 6.6 kB |

  All of them are in the workbox precache, and the offline e2e test checks this.
- **Runtime art (`public/art`):** 49 files, 1.05 MB in total. Before R4 it was 1.33 MB for fewer files.
  - `scripts/art/svg-optimize.mjs` cut the original set from 1.36 MB to about 0.71 MB. It uses coordinate
    precision, culling of hidden shapes and leaf thinning.
  - R4 then added six per-region island variants of about 60 kB each and six midgrounds of 8–11 kB each.
  - The largest file is `atlas-island-2.svg` at 65 kB.

## Caveats
- This is emulation on a fast desktop CPU with a multiplier. It does not reproduce a phone GPU, thermal
  throttling, memory pressure or the browser chrome.
- Long tasks are reported only by Chromium, and the probe does not run in WebKit.
- Audio timing is not measured here. Whether the lights match the audible sound is a real-device check
  (MANUAL_TESTS R3).
