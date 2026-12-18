import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { currentChord, expectListening, menuItem, openApp, openFresh } from './helpers';

// G3: the Falling Stones, the Loom, Lumen's songbook and the archipelago map, played with the guitar alone. The
// scripted listener (window.__HARMONIA_LISTEN_HOOK__) stands in for a real microphone; after the session's one tap no
// click or key is used (counted), except in the touch-alternative test. Real-microphone checks are manual
// (docs/testing/MANUAL_TESTS.md).

type HookWindow = Window & {
  __HARMONIA_LISTEN_HOOK__: {
    result?: string;
    listener?: { expectation: string | null; candidates: string[] | null; heard(o: Record<string, unknown>): void; pluck(midi: number): void };
  };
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
/** Listening pauses while the app sings (it never hears itself); every guitar input waits until it listens again. */
const live = (page: Page) => expectListening(page, 8000);
async function hear(page: Page, o: Record<string, unknown>): Promise<void> {
  await live(page);
  await page.evaluate((opts) => (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!.heard(opts), o);
}
/** A clearly identified chord: a verified match when it is what the listener expects, else a clear not-yet. */
async function play(page: Page, id: string): Promise<void> {
  await live(page);
  await page.evaluate((chord) => {
    const l = (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!;
    l.heard({ identified: chord, margin: 0.5, verdict: l.expectation === chord ? 'match' : 'not-yet' });
  }, id);
}
async function twice(page: Page, midi: number): Promise<void> {
  await live(page);
  await page.evaluate((m) => {
    const l = (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!;
    l.pluck(m);
    l.pluck(m);
  }, midi);
}
const inputs = (page: Page) => page.evaluate(() => (window as unknown as HookWindow).__inputs);
const candidates = (page: Page) => page.evaluate(() => (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!.candidates);

const STRING = { lowE: 40, A: 45, D: 50, G: 55, B: 59, highE: 64 };

/** One tap (on the title, not the button), wake the runes with a strum, then the D signpost: the mist to Moss Hollow. */
async function startAtMoss(page: Page): Promise<void> {
  await guitarOnly(page);
  await openFresh(page);
  await expect(page.getByTestId('session-gate')).toHaveText('Tap anywhere, then pick up your guitar');
  const box = (await page.getByTestId('title').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await live(page);
  await hear(page, { verdict: 'describe' });
  await expect(page.locator('button[data-rune][data-lit="true"]')).toHaveCount(6);
  await twice(page, STRING.D);
  await expect(page.getByRole('heading', { level: 1, name: 'Moss Hollow' })).toBeAttached();
}

/** The hub's B signpost unrolls the map; A (carved on the Falling Stones) travels there. */
async function toStonesByMap(page: Page): Promise<void> {
  await twice(page, STRING.B);
  await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
  await expect(page.getByRole('navigation', { name: 'Archipelago map' }).getByRole('button')).toHaveCount(8);
  await expect.poll(() => candidates(page)).toContain('a-open');
  await play(page, 'a-open');
  await expect(page.getByRole('heading', { level: 1, name: 'The Falling Stones' })).toBeAttached();
  await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'false');
}

test('guitar only: the map, then the Falling Stones rise in bass order and the sky-bridge crosses to the Loom', async ({ page }) => {
  test.setTimeout(90_000);
  await startAtMoss(page);
  await toStonesByMap(page);
  const invitation = page.getByTestId('world-invitation');
  const tablet = page.getByTestId('stones-tablet');
  await expect(invitation).toContainText('G');
  await expect(tablet).toHaveAttribute('data-risen', '0');

  // Out of order: the stone stays down and says what it listens for.
  await play(page, 'gb-open');
  await expect(tablet).toHaveAttribute('data-risen', '0');
  await expect(page.getByRole('heading', { level: 1, name: 'The Falling Stones' })).toBeAttached();
  // G (bass G2), G/B (B2), Em (E2).
  await play(page, 'g-open');
  await expect(currentChord(page)).toHaveText('G');
  await expect(tablet).toHaveAttribute('data-risen', '1');
  await play(page, 'gb-open');
  await expect(currentChord(page)).toHaveText('G/B');
  await expect(tablet).toHaveAttribute('data-risen', '2');
  await play(page, 'em-open');
  await expect(tablet).toHaveAttribute('data-risen', '3');
  await expect(invitation).toContainText('Play C');
  // Hear it again (low E twice) and help (high E twice) are guitar gestures too.
  await twice(page, STRING.highE);
  await expect(page.getByTestId('game-world')).toBeVisible();
  // C crosses the sky-bridge; the map opens by itself while Lumen travels.
  await play(page, 'c-open');
  await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
  await expect(page.getByRole('heading', { level: 1, name: 'The Loom' })).toBeAttached();
  await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'false', { timeout: 5000 });
  expect(await inputs(page)).toEqual({ clicks: 1, keys: 0 });
});

test('guitar only: the Loom weaves a walk into a song, the A signpost keeps it, the songbook plays it along', async ({ page }) => {
  test.setTimeout(90_000);
  await startAtMoss(page);
  // The Loom by the map (Dsus2 is carved on it).
  await twice(page, STRING.B);
  await expect.poll(() => candidates(page)).toContain('dsus2-open');
  await play(page, 'dsus2-open');
  await expect(page.getByRole('heading', { level: 1, name: 'The Loom' })).toBeAttached();
  const loom = page.locator('[data-island-art="loom"]');

  // Walk Em, C, G, then change the ending to D (step back by playing G's neighbour... a different last stone).
  await play(page, 'em-open');
  await play(page, 'c-open');
  await play(page, 'g-open');
  await expect(loom).toHaveAttribute('data-route', 'em-open,c-open,g-open');
  await play(page, 'c-open'); // step back onto C: the last thread loosens
  await play(page, 'd-open'); // a different last stone
  await expect(loom).toHaveAttribute('data-route', 'em-open,c-open,d-open');

  // The A signpost (pluck A twice) keeps the song.
  const signs = page.getByRole('navigation', { name: 'Signposts' });
  await expect(signs.getByRole('button', { name: /Keep this song/ })).toHaveAttribute('data-sign', 'A');
  await twice(page, STRING.A);
  await expect(loom).toHaveAttribute('data-kept', 'true');
  // Keeping again is idempotent (no second copy).
  await twice(page, STRING.A);

  // D opens the songbook at the song; G twice plays along; each heard chord moves Lumen on the stone path.
  await twice(page, STRING.D);
  const book = page.getByRole('dialog', { name: /songbook/i });
  await expect(book).toBeVisible();
  await expect(book.getByRole('heading', { name: 'Em – C – D' })).toBeVisible();
  await twice(page, STRING.G);
  const path = book.getByTestId('stone-path');
  await expect(path).toHaveAttribute('data-index', '0');
  await play(page, 'em-open');
  await expect(path).toHaveAttribute('data-index', '1');
  await play(page, 'c-open');
  await expect(path).toHaveAttribute('data-index', '2');
  await play(page, 'd-open');
  await expect(book.getByTestId('play-along-summary')).toBeVisible();
  // B twice closes the book; Lumen is still on the Loom.
  await twice(page, STRING.B);
  await expect(book).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'The Loom' })).toBeAttached();
  expect(await inputs(page)).toEqual({ clicks: 1, keys: 0 });
});

test('touch alternative: the map from the pause menu travels by tap; the stones tablet, the low path note, the songbook', async ({ page }) => {
  test.setTimeout(60_000);
  await openApp(page);
  await menuItem(page, 'Map');
  const map = page.getByRole('navigation', { name: 'Archipelago map' });
  await expect(map.getByRole('button')).toHaveCount(8);
  await map.getByRole('button', { name: /^6\. Falling Stones/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'The Falling Stones' })).toBeAttached();
  // The optional F# path says honestly that its shapes are untested.
  await page.getByTestId('stones-fs-marker').click();
  await expect(page.locator('#stones-fs-note')).toContainText('Neither shape has been checked on a real guitar yet');
  // The pause menu's Songbook opens the book as a dialog; Escape closes it.
  await menuItem(page, 'Songbook');
  const book = page.getByRole('dialog', { name: /songbook/i });
  await expect(book).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(book).toHaveCount(0);
});
