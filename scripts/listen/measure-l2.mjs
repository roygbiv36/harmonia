// L2 main-thread cost of listening (docs/redesign/listen/L2-PERFORMANCE.md).
// Production build in Playwright's Chromium (Pixel 7 profile). Chromium's fake capture device hangs getUserMedia in
// this (macOS, headless) environment, so getUserMedia is replaced in an init script by a MediaStream that plays a
// synthetic strum loop (scripts/listen/render-perf-wav.ts) through a MediaStreamAudioDestinationNode: the app's real
// capture path (AudioWorklet tap → main thread → ListenerCore) runs unchanged. Clicks "Listen to my guitar", then for WINDOW seconds records:
//  - every chord analysis (performance.mark 'harmonia:listen-analysis', detail.computeMs = ListenerCore time),
//  - long tasks (> 50 ms) and requestAnimationFrame deltas,
// once unthrottled and once with a 4× CPU throttle (CDP Emulation.setCPUThrottlingRate). Synthetic audio only.
//
// Usage: npx vite preview --port 4401 --strictPort &
//        npx vite-node scripts/listen/render-perf-wav.ts -- /path/perf.wav 24
//        node scripts/listen/measure-l2.mjs http://localhost:4401/ /path/perf.wav [windowSec]
import { readFileSync } from 'node:fs';
import { chromium, devices } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:4401/';
const WAV = process.argv[3];
const WINDOW = Number(process.argv[4] ?? 15);
if (!WAV) throw new Error('pass the WAV path');

const pct = (xs, p) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] * 10) / 10;
};

let MAIN_THREAD = false;
async function run(throttle) {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const wavB64 = readFileSync(WAV).toString('base64');
  await ctx.addInitScript((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    window.__gumCalls = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      window.__gumCalls += 1;
      const ac = new AudioContext({ sampleRate: 48000 });
      const buf = await ac.decodeAudioData(bytes.buffer.slice(0));
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const dest = ac.createMediaStreamDestination();
      src.connect(dest);
      src.start();
      return dest.stream;
    };
  }, wavB64);
  if (MAIN_THREAD) await ctx.addInitScript(() => delete window.Worker);
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.locator('#explore-current-chord').waitFor();
  const skip = page.getByRole('button', { name: 'Skip intro' });
  if (await skip.isVisible()) await skip.click();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await page.evaluate(() => {
    const w = window;
    w.__m = { deltas: [], long: [], analyses: [] };
    let last = performance.now();
    const loop = (t) => {
      w.__m.deltas.push(t - last);
      last = t;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__m.long.push([e.startTime, e.duration]))).observe({ type: 'longtask' });
    new PerformanceObserver((l) =>
      l.getEntries().forEach((e) => e.name === 'harmonia:listen-analysis' && w.__m.analyses.push(e.detail?.computeMs ?? null)),
    ).observe({ type: 'mark' });
  });
  await page.getByRole('button', { name: /^Listening:/ }).click();
  await page.getByTestId('listen-menu').getByRole('button', { name: 'Listen to my guitar' }).click();
  await page.getByRole('button', { name: 'Listening: Listening to your guitar' }).waitFor({ timeout: 10000 });
  // Steady state starts 2 s after listening went live (start-up work: AudioContext, worklet, worker, first render).
  await page.waitForTimeout(2000);
  const steadyFrom = await page.evaluate(() => {
    window.__m.deltas = [];
    return performance.now();
  });
  await page.waitForTimeout(WINDOW * 1000);
  const m = await page.evaluate(() => ({
    ...window.__m,
    gum: window.__gumCalls,
    heard: document.querySelector('[data-testid=heard-caption]')?.textContent ?? null,
    move: document.querySelector('[data-testid=heard-move]')?.textContent ?? null,
    current: document.querySelector('#explore-current-chord')?.textContent ?? null,
  }));
  await browser.close();
  const deltas = m.deltas.slice(2);
  const startLong = m.long.filter(([t]) => t < steadyFrom).map(([, d]) => d);
  const steadyLong = m.long.filter(([t]) => t >= steadyFrom).map(([, d]) => d);
  const computes = m.analyses.filter((x) => typeof x === 'number');
  return {
    core: 'worker',
    throttle,
    windowSec: WINDOW,
    analyses: computes.length,
    computeMs: { p50: pct(computes, 50), p95: pct(computes, 95), max: computes.length ? Math.round(Math.max(...computes) * 10) / 10 : null },
    longTasksAtStart: { count: startLong.length, maxMs: startLong.length ? Math.round(Math.max(...startLong)) : 0 },
    longTasksSteady: { count: steadyLong.length, maxMs: steadyLong.length ? Math.round(Math.max(...steadyLong)) : 0 },
    frameMs: { p50: pct(deltas, 50), p95: pct(deltas, 95), p99: pct(deltas, 99), over50: deltas.filter((d) => d > 50).length, frames: deltas.length },
    getUserMediaCalls: m.gum,
    lastCaption: m.heard,
    lastMove: m.move,
    current: m.current,
  };
}

const results = [];
for (const t of [1, 4]) results.push(await run(t));
// For comparison: the same run with the core forced onto the main thread (?listenCore=main is not shipped; this
// re-runs with Worker removed before the app loads, so createListener takes its in-thread fallback).
MAIN_THREAD = true;
for (const t of [1, 4]) results.push({ ...(await run(t)), core: 'main-thread' });
console.log(JSON.stringify(results, null, 2));
