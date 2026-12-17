// R4 performance probe (docs/redesign/R4-PERFORMANCE.md).
// Runs the production build in Playwright's Chromium with the Pixel 7 profile and a 4× CPU throttle (CDP
// Emulation.setCPUThrottlingRate), and records requestAnimationFrame deltas and long tasks (> 50 ms) while doing
// four things: a strum, a neighbor preview + commit, a scene transition and phrase playback. Each scenario is
// repeated RUNS times on a fresh page. Output: a JSON summary on stdout.
//
// Usage: npx vite preview --port 4391 --strictPort &   node scripts/perf/measure-r4.mjs http://localhost:4391/ [runs]
import { chromium, devices } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:4391/';
const RUNS = Number(process.argv[3] ?? 5);
const THROTTLE = Number(process.env.THROTTLE ?? 4);

function pct(sorted, p) {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[i] * 10) / 10;
}

async function startProbe(page) {
  await page.evaluate(() => {
    const w = window;
    w.__perf = { deltas: [], long: [], running: true };
    let last = performance.now();
    const loop = (t) => {
      if (!w.__perf.running) return;
      w.__perf.deltas.push(t - last);
      last = t;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame((t) => {
      last = t;
      requestAnimationFrame(loop);
    });
    if (!w.__perfObserver) {
      w.__perfObserver = new PerformanceObserver((list) => {
        if (!w.__perf?.running) return;
        for (const e of list.getEntries()) w.__perf.long.push(e.duration);
      });
      w.__perfObserver.observe({ type: 'longtask', buffered: false });
    }
  });
}

async function stopProbe(page) {
  return page.evaluate(() => {
    const w = window;
    w.__perf.running = false;
    return { deltas: w.__perf.deltas, long: w.__perf.long };
  });
}

async function fresh(browser) {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await context.newPage();
  await page.goto(BASE);
  await page.locator('#explore-current-chord').getByText('Em', { exact: true }).waitFor();
  const skip = page.getByRole('button', { name: 'Skip intro' });
  if (await skip.isVisible()) await skip.click();
  await page.getByRole('button', { name: 'Enable sound' }).click();
  await page.getByRole('button', { name: 'Enable sound' }).waitFor({ state: 'detached' });
  await page.waitForTimeout(400);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  return { context, page };
}

const scenarios = {
  async strum(page) {
    // A swipe across all six strings (pointer down, move across, up), then the Play strum.
    const box = await page.getByRole('group', { name: /^Strings of/ }).boundingBox();
    const y = box.y + box.height * 0.45;
    await page.mouse.move(box.x + 4, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i += 1) await page.mouse.move(box.x + (box.width * i) / 12, y);
    await page.mouse.up();
    await page.waitForTimeout(900);
    await page.getByRole('navigation', { name: 'Scene controls' }).getByRole('button', { name: 'Play', exact: true }).click();
    await page.waitForTimeout(1200);
  },
  async previewCommit(page) {
    await page.getByRole('list', { name: 'Nearby chords' }).getByRole('button', { name: /^Em7,/ }).click();
    await page.waitForTimeout(700);
    await page.getByTestId('preview-card').getByRole('button', { name: 'Move here' }).click();
    await page.waitForTimeout(1200);
  },
  async sceneTransition(page) {
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await page.getByRole('button', { name: 'Journey', exact: true }).click();
    await page.getByRole('heading', { level: 1, name: 'Journey' }).waitFor({ state: 'attached' });
    await page.waitForTimeout(900);
  },
  async phrasePlayback(page) {
    const add = page.getByRole('navigation', { name: 'Scene controls' }).getByRole('button', { name: 'Add to sequence' });
    await add.click();
    await page.getByRole('list', { name: 'Nearby chords' }).getByRole('button').first().click();
    await page.getByTestId('preview-card').getByRole('button', { name: 'Move here' }).click();
    await add.click();
    await page.getByRole('button', { name: /^Your phrase/ }).click();
    await page.getByTestId('phrase-scene').waitFor();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: 'Play phrase' }).click();
    await page.waitForTimeout(3000);
  },
};

// Scenarios whose setup happens before the measured window.
const measuredOnly = { phrasePlayback: true };

const browser = await chromium.launch();
const out = { base: BASE, runs: RUNS, cpuThrottle: THROTTLE, device: 'Pixel 7 (Playwright profile)', scenarios: {} };
try {
  for (const [name, run] of Object.entries(scenarios)) {
    const deltas = [];
    const long = [];
    for (let r = 0; r < RUNS; r += 1) {
      const { context, page } = await fresh(browser);
      await startProbe(page);
      await run(page);
      const res = await stopProbe(page);
      // Drop the first two frames (probe start-up).
      deltas.push(...res.deltas.slice(2));
      long.push(...res.long);
      await context.close();
    }
    const sorted = [...deltas].sort((a, b) => a - b);
    out.scenarios[name] = {
      frames: sorted.length,
      frameMs: { p50: pct(sorted, 50), p95: pct(sorted, 95), p99: pct(sorted, 99), max: pct(sorted, 100) },
      framesOver33ms: sorted.filter((d) => d > 33.4).length,
      framesOver50ms: sorted.filter((d) => d > 50).length,
      longTasks: { count: long.length, totalMs: Math.round(long.reduce((a, b) => a + b, 0)), maxMs: Math.round(Math.max(0, ...long)) },
      note: measuredOnly[name] ? 'includes adding chords and opening the phrase scene before playback' : undefined,
    };
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify(out, null, 2));
