# L2: main-thread cost of listening

**Script:** `scripts/listen/measure-l2.mjs` (and `scripts/listen/render-perf-wav.ts` for the input).

**Setup:**
- Playwright Chromium, Pixel 7 profile, production build served by `vite preview`, macOS development machine.
- Input is SYNTHETIC: Em, Em7, Em, G strums every 1.5 s, with Karplus–Strong strings, body filter and room noise
  at 30 dB SNR.
- Chromium's fake capture device hangs `getUserMedia` in this headless environment, so an init script replaces
  `getUserMedia`. It returns a `MediaStreamAudioDestinationNode` stream that loops the WAV.
- Everything after that is the app's real path: AudioCapture (AudioWorklet tap) → main thread → ListenerCore →
  app controller → React.
- Explore candidates are the current chord plus the visible neighbors (about 7).
- "Steady" starts 2 s after listening went live and lasts 15 s. CPU throttling uses CDP
  `Emulation.setCPUThrottlingRate`, which throttles the page's main thread.

Results from 2026-12-17:

| Core | CPU | Analyses | Analysis ms p50 / p95 | Long tasks, steady (count, max) | Long tasks at start | Frame ms p50 / p95 / p99 | Frames > 50 ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| main thread | 1× | 11 | 44.9 / 53.6 | 3, 54 ms | 1, 150 ms | 12.0 / 27.2 / 28.6 | 1 |
| main thread | 4× | 11 | 179.3 / 237.7 | **10, 226 ms** | 2, 241 ms | 11.7 / 26.7 / **102.3** | **12** |
| **Worker** | 1× | 11 | 33.0 / 42.8 | **0** | 1, 149 ms | 11.9 / 27.1 / 28.6 | 0 |
| **Worker** | 4× | 11 | 35.3 / 42.8 | **0** | 1, 165 ms | 11.7 / 26.3 / 27.8 | 1 |

**Reading the results:**
- On the main thread, every strum analysis blocked the UI. Under the 4× throttle (a stand-in for a mid-range
  phone) it blocked for 180–240 ms: visible jank on each strum.
- ListenerCore now runs in a dedicated Worker (`src/audio/listen/coreWorker.ts`, ADR 0016), with no long tasks
  in steady state.
- The Worker's analysis time is not throttled by CDP, so its 4× row shows the desktop CPU. On a real phone the
  analysis is slower, but it stays off the UI thread.
- The single long task at start (about 150 ms) comes from turning listening on: AudioContext and worklet setup,
  Worker start, and the first render of the live state. It happens once, right after the tap.
- In-browser analysis takes 33–45 ms against 12 ms p50 in Node (ADR 0015). The browser runs larger candidate sets
  (about 7 against 2–3) and a different JIT, so the numbers are not directly comparable.

**Not measured:** real phones, Safari/WebKit (the Worker path should be the same, but no throttled probe runs
there), Bluetooth or USB audio, and a real microphone. These are NOT YET RUN in docs/testing/MANUAL_TESTS.md
section L.

**Reproduce:**

```sh
npm run build && npx vite preview --port 4401 --strictPort &
npx vite-node scripts/listen/render-perf-wav.ts -- /tmp/perf-strums.wav 24
node scripts/listen/measure-l2.mjs http://localhost:4401/ /tmp/perf-strums.wav 15
```
