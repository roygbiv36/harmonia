// L2 screenshots (docs/redesign/listen/): the listening-driven scenes, driven by the scripted listener hook
// (window.__HARMONIA_LISTEN_HOOK__), at 390×844 and 1440×900. JPEG, so the folder stays small.
//
// Usage: npx vite preview --port 4401 --strictPort &   node scripts/listen/screenshots-l2.mjs http://localhost:4401/ [only]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:4401/';
const ONLY = process.argv[3] ?? null;
const OUT = 'docs/redesign/listen';
mkdirSync(OUT, { recursive: true });

const SIZES = [
  { name: '390x844', viewport: { width: 390, height: 844 }, mobile: true },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, mobile: false },
];

const strum = (page, o) => page.evaluate((opts) => window.__HARMONIA_LISTEN_HOOK__.listener.heard(opts), o);
const emit = (page, e) => page.evaluate((ev) => window.__HARMONIA_LISTEN_HOOK__.listener.emit(ev), e);

async function open(browser, size, { fresh = false } = {}) {
  const ctx = await browser.newContext({
    viewport: size.viewport,
    deviceScaleFactor: 2,
    isMobile: size.mobile,
    hasTouch: size.mobile,
    reducedMotion: 'no-preference',
  });
  await ctx.addInitScript(() => {
    window.__HARMONIA_LISTEN_HOOK__ = { result: 'granted' };
  });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.locator('#explore-current-chord').waitFor();
  if (!fresh) {
    const skip = page.getByRole('button', { name: 'Skip intro' });
    if (await skip.isVisible()) await skip.click();
  }
  return { ctx, page };
}

async function listen(page) {
  await page.getByRole('button', { name: /^Listening:/ }).click();
  await page.getByTestId('listen-menu').getByRole('button', { name: /Listen to my guitar|Resume listening/ }).click();
  await page.getByRole('button', { name: 'Listening: Listening to your guitar' }).waitFor();
  const tip = page.getByTestId('listen-tip');
  if (await tip.isVisible()) await tip.getByRole('button', { name: 'Dismiss' }).click();
}

async function settle(page, ms = 700) {
  await page.waitForTimeout(ms);
}

async function shot(page, name, size) {
  const path = `${OUT}/${name}-${size.name}.jpg`;
  await page.screenshot({ path, type: 'jpeg', quality: 82 });
  console.log(path);
}

const SCENES = {
  // First run: "Strum your guitar" with Listen / Play on screen instead.
  async 'first-run'(browser, size) {
    const { ctx, page } = await open(browser, size, { fresh: true });
    await settle(page);
    await shot(page, 'first-run', size);
    await ctx.close();
  },
  // Live glyph (level ring) after a heard match: the body glows.
  async 'explore-live'(browser, size) {
    const { ctx, page } = await open(browser, size);
    await listen(page);
    await strum(page, { verdict: 'match' });
    await emit(page, { type: 'level', time: 3, rms: 0.06 });
    await settle(page, 250);
    await shot(page, 'explore-live', size);
    await ctx.close();
  },
  // Per-string verdicts after a wrong-note strum (D string heard D, high E missing, B uncertain).
  async 'explore-wrong-note'(browser, size) {
    const { ctx, page } = await open(browser, size);
    await listen(page);
    const perString = await page.evaluate(() =>
      window.__HARMONIA_LISTEN_HOOK__.withStrings('em-open', [
        { string: 2, status: 'wrong-note', heardMidi: 50 },
        { string: 5, status: 'missing' },
        { string: 4, status: 'uncertain', reason: 'masked' },
      ]),
    );
    await strum(page, { verdict: 'not-yet', perString });
    await settle(page);
    await shot(page, 'explore-wrong-note', size);
    await ctx.close();
  },
  // The Undo chip after a heard move (Em → Em7).
  async 'explore-undo'(browser, size) {
    const { ctx, page } = await open(browser, size);
    await listen(page);
    await strum(page, { verdict: 'not-yet', identified: 'em7-open', margin: 0.5 });
    await settle(page);
    await shot(page, 'explore-undo', size);
    await ctx.close();
  },
  // The tuner with a reading on the A string, 12 cents flat.
  async tuner(browser, size) {
    const { ctx, page } = await open(browser, size);
    await listen(page);
    await page.getByRole('button', { name: /^Listening:/ }).click();
    await page.getByTestId('listen-menu').getByRole('button', { name: 'Tune my guitar' }).click();
    await page.getByTestId('tuner').waitFor();
    await emit(page, {
      type: 'note',
      time: 9,
      midi: 45,
      cents: -12,
      frequency: 109.2,
      confidence: 0.96,
      tuner: { frequency: 109.2, midi: 45, noteCents: -12, string: 1, stringMidi: 45, stringCents: -12, confidence: 0.96, stable: false },
    });
    await settle(page);
    await shot(page, 'tuner', size);
    await ctx.close();
  },
  // Practice judged by listening: per-string feedback on a transition attempt.
  async practice(browser, size) {
    const { ctx, page } = await open(browser, size);
    await listen(page);
    await page.evaluate(() => {});
    await page.getByRole('button', { name: /^Practice/ }).first().click();
    await page.getByRole('dialog').waitFor();
    const perString = await page.evaluate(() =>
      window.__HARMONIA_LISTEN_HOOK__.withStrings('em-open', [{ string: 1, status: 'wrong-note', heardMidi: 45 }]),
    );
    await strum(page, { verdict: 'close', perString });
    await settle(page);
    await shot(page, 'practice', size);
    await ctx.close();
  },
  // A discovery reacting to heard chords: the One finger bridge, Dsus2 and D heard (lanterns lit).
  async discovery(browser, size) {
    const { ctx, page } = await open(browser, size);
    await listen(page);
    await page.getByRole('banner').getByRole('button', { name: 'Map' }).click();
    await page.getByRole('button', { name: 'Journey' }).click();
    await page.getByRole('button', { name: /One finger/ }).first().click();
    await page.getByTestId('discovery-scene').waitFor();
    await settle(page, 500);
    await strum(page, { verdict: null, identified: 'dsus2-open', margin: 0.5, expectedId: null });
    await settle(page, 300);
    await strum(page, { verdict: null, identified: 'd-open', margin: 0.5, expectedId: null });
    await settle(page, 600);
    await shot(page, 'discovery', size);
    await ctx.close();
  },
  // Phrase: record three chords by playing, then play along (G heard, now listening for D).
  async phrase(browser, size) {
    const { ctx, page } = await open(browser, size);
    await listen(page);
    await page.getByRole('banner').getByRole('button', { name: 'Map' }).click();
    await page.getByRole('button', { name: 'Phrase', exact: true }).click();
    const panel = page.getByTestId('phrase-listen');
    await panel.getByRole('button', { name: 'Record by playing' }).click();
    for (const id of ['em-open', 'g-open', 'd-open']) {
      await strum(page, { verdict: null, expectedId: null, identified: id, margin: 0.5 });
      await settle(page, 150);
    }
    await panel.getByRole('button', { name: 'Record by playing' }).click();
    await panel.getByRole('button', { name: 'Play along' }).click();
    await strum(page, { verdict: 'match', expectedId: 'em-open' });
    await settle(page, 150);
    await strum(page, { verdict: 'match', expectedId: 'g-open' });
    await settle(page);
    await shot(page, 'phrase-play-along', size);
    await ctx.close();
  },
};

const browser = await chromium.launch();
for (const [name, run] of Object.entries(SCENES)) {
  if (ONLY && name !== ONLY) continue;
  for (const size of SIZES) {
    try {
      await run(browser, size);
    } catch (e) {
      console.error(`${name} ${size.name}: ${e.message.split('\n')[0]}`);
    }
  }
}
await browser.close();
