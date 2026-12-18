// G1 performance probe (docs/game/G1-PERFORMANCE.md), adapted from measure-r4.mjs.
// Runs the production build in Playwright's Chromium with the Pixel 7 profile and a 4× CPU throttle (CDP
// Emulation.setCPUThrottlingRate). It records requestAnimationFrame deltas and long tasks (> 50 ms) in the game world
// while it does these things:
//   - a heard strum (scripted listener) and a touched strum;
//   - a walk across a bridge (aim + Go);
//   - the archipelago map (zoom out and back);
//   - a drag pan;
//   - the first minute at the Listening Arch.
// It also measures strum acknowledgement latency: the time from the strum event (heard: the listener callback;
// touch: pointerdown) to Lumen's lantern flare in the DOM (data-pose="flare"), read in the page with performance.now().
// Each scenario is repeated RUNS times on a fresh page. Output: a JSON summary on stdout.
//
// Usage: npx vite preview --port 4391 --strictPort &   node scripts/perf/measure-g1.mjs http://localhost:4391/ [runs]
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
    w.__perf = { deltas: [], long: [], ack: [], running: true };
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
    // Acknowledgement: the first flare after a marked strum.
    const lumen = document.querySelector('[data-testid="lumen"]');
    if (lumen && !w.__ackObserver) {
      w.__ackObserver = new MutationObserver(() => {
        if (lumen.getAttribute('data-pose') === 'flare' && w.__strumAt != null) {
          w.__perf.ack.push(performance.now() - w.__strumAt);
          w.__strumAt = null;
        }
      });
      w.__ackObserver.observe(lumen, { attributes: true, attributeFilter: ['data-pose'] });
    }
  });
}

async function stopProbe(page) {
  return page.evaluate(() => {
    const w = window;
    w.__perf.running = false;
    return { deltas: w.__perf.deltas, long: w.__perf.long, ack: w.__perf.ack };
  });
}

async function fresh(browser, { firstRun = false } = {}) {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  await context.addInitScript(() => {
    window.__HARMONIA_LISTEN_HOOK__ = {};
  });
  // Experiments: NOJUICE=1 removes the Web Animations juice (the game skips it where `animate` is missing).
  if (process.env.NOJUICE) await context.addInitScript(() => (Element.prototype.animate = undefined));
  const page = await context.newPage();
  await page.goto(BASE);
  await page.getByTestId('game-world').waitFor();
  if (!firstRun) {
    const skip = page.getByRole('button', { name: 'Skip intro' });
    if (await skip.isVisible()) await skip.click();
    await page.locator('#world-current-chord').getByText('Em', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('dialog', { name: 'Paused' }).getByRole('button', { name: 'Enable sound' }).click();
    await page.getByRole('dialog', { name: 'Paused' }).waitFor({ state: 'detached' });
  }
  await page.waitForTimeout(600);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  return { context, page };
}

async function heardStrum(page, opts) {
  await page.evaluate((o) => {
    window.__strumAt = performance.now();
    window.__HARMONIA_LISTEN_HOOK__.listener.heard(o);
  }, opts);
}

const listening = (page, timeout = 5000) => page.locator('[data-testid="game-world"][data-listening="live"]').waitFor({ timeout });

async function listen(page) {
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('dialog', { name: 'Paused' }).getByRole('button', { name: /^Listening:/ }).click();
  await page.getByTestId('listen-menu').getByRole('button', { name: 'Listen to my guitar' }).click();
  await listening(page);
}

const scenarios = {
  async heardStrum(page) {
    // Setup (listening on) is inside the window: it is part of the first seconds.
    await listen(page);
    for (let i = 0; i < 3; i += 1) {
      await heardStrum(page, { verdict: 'match', expectedId: 'em-open' });
      await page.waitForTimeout(900);
    }
  },
  async touchStrum(page) {
    const play = page.getByTestId('world-strum');
    for (let i = 0; i < 3; i += 1) {
      await play.evaluate((el) => el.addEventListener('pointerdown', () => (window.__strumAt = performance.now()), { once: true }));
      await play.click();
      await page.waitForTimeout(1000);
    }
  },
  async walk(page) {
    await page.locator('button[data-stone="em7-open"]').click();
    await page.waitForTimeout(300);
    await page.getByTestId('aim-go').click();
    await page.waitForTimeout(1400);
    await page.keyboard.press('b');
    await page.waitForTimeout(1400);
  },
  async mapZoom(page) {
    await page.keyboard.press('m');
    await page.waitForTimeout(1200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
  },
  async dragPan(page) {
    const box = await page.getByTestId('world-view').boundingBox();
    const y = box.y + box.height * 0.6;
    await page.mouse.move(box.x + box.width * 0.8, y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i += 1) await page.mouse.move(box.x + box.width * (0.8 - 0.6 * (i / 20)), y - i * 4);
    await page.mouse.up();
    await page.waitForTimeout(800);
  },
  async firstMinute(page) {
    // The first run at the Listening Arch, guitar only: the one tap, then runes, Em (the Hummer sings on arrival), Em7.
    await page.getByTestId('session-gate').click();
    await listening(page);
    await heardStrum(page, { verdict: 'describe' });
    await page.waitForTimeout(900);
    await heardStrum(page, { verdict: 'match', expectedId: 'em-open' });
    await page.waitForTimeout(1500);
    await listening(page, 10000);
    await heardStrum(page, { verdict: 'not-yet', identified: 'em7-open', margin: 0.5 });
    await page.waitForTimeout(2000);
  },
};

const firstRunScenarios = { firstMinute: true };

const browser = await chromium.launch();
const out = { base: BASE, runs: RUNS, cpuThrottle: THROTTLE, device: 'Pixel 7 (Playwright profile)', scenarios: {} };
try {
  for (const [name, run] of Object.entries(scenarios)) {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(name)) continue;
    const deltas = [];
    const long = [];
    const ack = [];
    for (let r = 0; r < RUNS; r += 1) {
      const { context, page } = await fresh(browser, { firstRun: Boolean(firstRunScenarios[name]) });
      await startProbe(page);
      await run(page);
      const res = await stopProbe(page);
      deltas.push(...res.deltas.slice(2));
      long.push(...res.long);
      ack.push(...res.ack);
      await context.close();
    }
    const sorted = [...deltas].sort((a, b) => a - b);
    const acks = [...ack].sort((a, b) => a - b);
    out.scenarios[name] = {
      frames: sorted.length,
      frameMs: { p50: pct(sorted, 50), p95: pct(sorted, 95), p99: pct(sorted, 99), max: pct(sorted, 100) },
      framesOver33ms: sorted.filter((d) => d > 33.4).length,
      framesOver50ms: sorted.filter((d) => d > 50).length,
      longTasks: { count: long.length, totalMs: Math.round(long.reduce((a, b) => a + b, 0)), maxMs: Math.round(Math.max(0, ...long)) },
      strumAckMs: acks.length ? { n: acks.length, p50: pct(acks, 50), p95: pct(acks, 95), max: pct(acks, 100) } : undefined,
    };
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify(out, null, 2));
