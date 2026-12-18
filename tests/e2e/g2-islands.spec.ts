import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { currentChord, expectListening, instrument, openApp, openFresh, tile } from './helpers';

// G2 (docs/game/GAME-DESIGN.md §4–5, §9): the Color Garden, Twin Hearths and the Quiet Observatory, played with nothing
// but the guitar after the session's one tap (scripted listener events), as in g1-world.spec.ts.

test.beforeEach(async ({ page }) => {
  await instrument(page);
});

type HookWindow = Window & {
  __HARMONIA_LISTEN_HOOK__: { result?: string; listener?: { heard(o: Record<string, unknown>): void; pluck(midi: number): void } };
  __inputs: { clicks: number; keys: number };
};

async function guitarOnly(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as HookWindow;
    w.__HARMONIA_LISTEN_HOOK__ = { result: 'granted' };
    w.__inputs = { clicks: 0, keys: 0 };
    document.addEventListener('click', (e) => e.isTrusted && (w.__inputs.clicks += 1), true);
    document.addEventListener('keydown', (e) => e.isTrusted && (w.__inputs.keys += 1), true);
  });
}
const hear = (page: Page, o: Record<string, unknown>) =>
  page.evaluate((opts) => (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!.heard(opts), o);
const pluck = (page: Page, midi: number) => page.evaluate((m) => (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!.pluck(m), midi);
const inputs = (page: Page) => page.evaluate(() => (window as unknown as HookWindow).__inputs);
/** Listening pauses while the app sings (it never hears itself); wait until it listens again. */
const listeningAgain = (page: Page) => expectListening(page, 8000);
const play = async (page: Page, id: string) => {
  await listeningAgain(page);
  await hear(page, { verdict: 'not-yet', identified: id, margin: 0.5 });
};
const doublePluck = async (page: Page, midi: number) => {
  await listeningAgain(page);
  await pluck(page, midi);
  await pluck(page, midi);
};

/** The one tap, then by guitar: wake the arch, take its mist path to Moss Hollow, then the hub's signpost to the Color Garden. */
async function toGardenByGuitar(page: Page): Promise<void> {
  await guitarOnly(page);
  await openFresh(page);
  await expect(page.getByTestId('session-gate')).toHaveText('Tap anywhere, then pick up your guitar');
  const box = (await page.getByTestId('title').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await listeningAgain(page);
  await hear(page, { verdict: 'describe' }); // any strum wakes every rune
  await expect(page.locator('button[data-rune][data-lit="true"]')).toHaveCount(6);
  const signs = page.getByRole('navigation', { name: 'Signposts' });
  const moss = signs.getByRole('button', { name: /Moss Hollow/ });
  await doublePluck(page, (await moss.getAttribute('data-sign')) === 'A' ? 45 : 50);
  await expect(page.getByRole('heading', { level: 1, name: 'Moss Hollow' })).toBeAttached();
  const garden = page.getByRole('navigation', { name: 'Signposts' }).getByRole('button', { name: /Color Garden/ });
  const glyph = await garden.getAttribute('data-sign');
  await doublePluck(page, { A: 45, D: 50, G: 55, B: 59 }[glyph as 'A' | 'D' | 'G' | 'B']);
  await expect(page.getByRole('heading', { level: 1, name: 'The Color Garden' })).toBeAttached();
  await expect(currentChord(page)).toHaveText('Am');
}

test('guitar only: the Color Garden, Twin Hearths and the Observatory, one tap then only the guitar', async ({ page }) => {
  test.setTimeout(90_000);
  await toGardenByGuitar(page);
  const invitation = page.getByTestId('world-invitation');
  const world = page.getByTestId('world-view');

  // ---- The Color Garden: the gate listens from Am for one lifted finger.
  await expect(invitation).toContainText('lifts just one finger');
  await expect(world.getByRole('img', { name: /^The garden gate: closed/ })).toBeAttached();
  // Truthful planks: Am → Am7 lifts one finger; Am → A moves three.
  await expect(tile(page, 'Am7')).toHaveAccessibleName(/^Am7: 1 finger moves/);
  await expect(tile(page, 'A')).toHaveAccessibleName(/^A: 3 fingers move/);
  // A answers the Bloomwing (it follows Lumen); the gate stays closed.
  await play(page, 'a-open');
  await expect(currentChord(page)).toHaveText('A');
  await expect(page.getByTestId('companion')).toBeVisible();
  await expect(world.getByRole('img', { name: /^The garden gate: closed/ })).toBeAttached();
  // Back to Am by playing it, then Am7: one finger lifted, the gate swings open.
  await play(page, 'am-open');
  await expect(currentChord(page)).toHaveText('Am');
  await play(page, 'am7-open');
  await expect(currentChord(page)).toHaveText('Am7');
  await expect(world.getByRole('img', { name: /^The garden gate: open/ })).toBeAttached();
  await expect(world.locator('button[data-flower][data-open="true"]')).toHaveCount(2);
  await expect(page.locator('button[data-sky-stone="em-open"] [data-fingering="em-open"]')).toBeAttached();
  await expect(invitation).toContainText('Play Em, the chord on its far end');

  // ---- Twin Hearths: Em (its far bridgehead) crosses and lights the Em hearth; the G hearth sings on arrival.
  await play(page, 'em-open');
  await expect(page.getByRole('heading', { level: 1, name: 'Twin Hearths' })).toBeAttached();
  await expect(world.getByRole('button', { name: /^Em hearth: burning/ })).toBeAttached();
  await play(page, 'g-open');
  await expect(currentChord(page)).toHaveText('G');
  await expect(invitation).toContainText('Which feels like home');
  // Home: G played again at its hearth. The camp is pitched there; nothing is judged.
  await listeningAgain(page);
  await hear(page, { verdict: 'match', expectedId: 'g-open' });
  await expect(world.getByRole('img', { name: /^The camp: pitched by the G hearth/ })).toBeAttached();
  await expect(page.locator('[data-scenery="hearths"]')).toHaveAttribute('data-home', 'g-open');
  await expect(page.locator('button[data-sky-stone="cmaj7-open"]')).toBeAttached();

  // ---- The Observatory: Cmaj7 crosses (its ring glows), C swings the telescope.
  await play(page, 'cmaj7-open');
  await expect(page.getByRole('heading', { level: 1, name: 'The Quiet Observatory' })).toBeAttached();
  await expect(world.getByRole('img', { name: /^The telescope: half raised/ })).toBeAttached();
  await play(page, 'c-open');
  await expect(currentChord(page)).toHaveText('C');
  await expect(world.getByRole('img', { name: 'The telescope: swung up toward the B and C stars.' })).toBeAttached();
  // The B string alone: open B (B3), then fret 1 (C4). The stars light; the dome opens on the constellation.
  await listeningAgain(page);
  await pluck(page, 59);
  await expect(world.getByRole('button', { name: /^B star: shining/ })).toBeAttached();
  await pluck(page, 60);
  await expect(world.getByRole('img', { name: /^The sky dome: open/ })).toBeAttached();
  await expect(page.locator('[data-constellation="true"]')).toHaveAttribute('opacity', '1');

  // Nothing but the one tap.
  expect(await inputs(page)).toEqual({ clicks: 1, keys: 0 });
});

test('guitar only: the garden mist signpost walks around, and hints come by the high E', async ({ page }) => {
  test.setTimeout(60_000);
  await toGardenByGuitar(page);
  // High E twice: Lumen helps (the Bloomwing's hint), and it sings.
  await doublePluck(page, 64);
  await expect(page.getByTestId('world-gesture')).toContainText('High E twice: Lumen, help');
  // The mist path to Twin Hearths, chosen on its signpost: nothing is solved on the way.
  const hearths = page.getByRole('navigation', { name: 'Signposts' }).getByRole('button', { name: /Twin Hearths/ });
  const glyph = (await hearths.getAttribute('data-sign')) as 'A' | 'D' | 'G' | 'B';
  await doublePluck(page, { A: 45, D: 50, G: 55, B: 59 }[glyph]);
  await expect(page.getByRole('heading', { level: 1, name: 'Twin Hearths' })).toBeAttached();
  await expect(currentChord(page)).toHaveText('Em');
  await expect(page.getByTestId('world-view').locator('button[data-hearth][data-lit="true"]')).toHaveCount(0);
  expect(await inputs(page)).toEqual({ clicks: 1, keys: 0 });
});

test('the three islands have no serious accessibility violations, and their controls are 44 px', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page);
  for (const island of ['garden', 'hearths', 'observatory']) {
    await page.keyboard.press('m');
    await page.locator(`button[data-island="${island}"]`).click();
    await expect(page.locator(`[data-mechanisms="${island}"]`)).toBeAttached();
    await page.waitForTimeout(900);
    for (const b of await page.locator(`[data-mechanisms="${island}"] button`).all()) {
      const box = await b.boundingBox();
      if (box) expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    const results = await new AxeBuilder({ page }).include('[data-testid="world-view"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id);
    expect(serious, island).toEqual([]);
  }
});
