import { expect, test } from '@playwright/test';
import { closeSongbook, currentChord, goTo, instrument, menuItem, openApp, openNeck, openPhrase, openSettings, playButton, selectNeighbor, sequenceSymbols, songPage, tile, turnToPage } from './helpers';

// docs/ROADMAP.md M3: seven discoveries, local progress, library, offline cache, accessibility and
// error states. Completion is idempotent; the manual path is complete.

test.beforeEach(async ({ page }) => {
  await instrument(page);
});

/** Opens the archipelago map and an island's discovery (islands 3–7 open their discovery scenes in G1). */
async function openIsland(page: import('@playwright/test').Page, name: RegExp): Promise<void> {
  await page.keyboard.press('m');
  await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
  await page.locator('button[data-island]').filter({ hasText: name }).click();
}

/** Lumen crosses to a neighbor without the guitar: its stone (focused, as on a phone it may be past the frame's edge), then Go. */
async function crossByTouch(page: import('@playwright/test').Page, symbol: string): Promise<void> {
  await tile(page, symbol).focus();
  await page.keyboard.press('Enter');
  await page.getByTestId('aim-go').click();
  await expect(currentChord(page)).toHaveText(symbol);
}

test('journey: an island from the map, its discovery completed in the world, revisited, still one completion', async ({ page }) => {
  // G2: Twin Hearths ("Home and departure") is a place in the world: both hearths lit, home chosen by playing.
  test.setTimeout(60_000);
  await openApp(page);
  await openIsland(page, /Twin Hearths/);
  await expect(page.getByRole('heading', { level: 1, name: 'Twin Hearths' })).toBeAttached();
  await expect(currentChord(page)).toHaveText('Em');
  await page.getByTestId('world-view').getByRole('button', { name: /^Em: Lumen is here/ }).click(); // strum: the Em hearth
  await crossByTouch(page, 'G');
  await page.getByTestId('world-view').getByRole('button', { name: /^G: Lumen is here/ }).click(); // G again: home
  await expect(page.getByTestId('world-view').getByRole('img', { name: /^The camp: pitched by the G hearth/ })).toBeAttached();
  // The island is marked done on the map, with the home sign.
  await page.keyboard.press('m');
  await expect(page.locator('button[data-island="hearths"]')).toHaveAccessibleName(/done/);
  await page.keyboard.press('Escape');

  // Moving home later is free; the discovery stays completed once (the camp follows).
  await crossByTouch(page, 'Em');
  await page.getByTestId('world-view').getByRole('button', { name: /^Em: Lumen is here/ }).click();
  await expect(page.getByTestId('world-view').getByRole('img', { name: /^The camp: pitched by the Em hearth/ })).toBeAttached();

  // Survives a reload (local progress): the map still shows it done, and the camp still stands by Em.
  await page.reload();
  await expect(page.getByTestId('game-world')).toBeVisible();
  await page.keyboard.press('m');
  await expect(page.locator('button[data-island="hearths"]')).toHaveAccessibleName(/done/);
  await page.locator('button[data-island="hearths"]').click();
  await expect(page.getByTestId('world-view').getByRole('img', { name: /^The camp: pitched by the Em hearth/ })).toBeAttached();
});

test('journey: an island by touch, nothing locked, the map always one key away', async ({ page }) => {
  await openApp(page);
  // Any island opens directly from the map (the pause menu's Map; prerequisites are only suggestions).
  await menuItem(page, 'Map');
  await page.locator('button[data-island="hearths"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Twin Hearths' })).toBeAttached();

  // Touch the hearth beside Lumen: it plays its chord (it sings; nothing is judged).
  await page.getByTestId('world-view').getByRole('button', { name: /^Em hearth: cold/ }).click();
  await expect(page.getByRole('status').filter({ hasText: /Em/ }).first()).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);

  await page.keyboard.press('m');
  await page.locator('button[data-island="arch"]').click();
  await expect(page.getByTestId('game-world')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'The Listening Arch' })).toBeAttached();
});

test.describe('storage failure', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      IDBFactory.prototype.open = function open(): IDBOpenDBRequest {
        throw new DOMException('Storage is disabled for this test', 'SecurityError');
      };
    });
  });

  test('indexedDB.open throws → session-only warning, app still usable', async ({ page }) => {
    await openApp(page);
    const warning = page.getByRole('status').filter({ hasText: 'Storage is not available' });
    await expect(warning).toBeVisible();

    // Still usable: explore, compose, save for the session.
    await selectNeighbor(page, 'E');
    const draft = await openPhrase(page);
    await page.locator('[data-phrase-add]').click();
    await draft.getByRole('button', { name: 'Keep this song' }).click();
    await page.getByRole('button', { name: 'Keep it in the songbook' }).click();
    await expect(draft.getByRole('button', { name: 'Save changes' })).toBeVisible();
    await goTo(page, 'Library');
    await turnToPage(page, songPage(page, 'E'));
    await closeSongbook(page);

    await warning.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByText('Storage is not available')).toHaveCount(0);
  });
});

test('keyboard only: a string, Play, a stone (arrows, Escape, Enter) and writing a song in the songbook', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Keyboard-only use is a desktop scenario (mobile projects have no hardware keyboard).');
  test.setTimeout(60_000);
  await openApp(page);
  const tabTo = async (target: import('@playwright/test').Locator, max = 40) => {
    for (let i = 0; i < max && !(await target.evaluate((el) => el === document.activeElement)); i += 1) {
      await page.keyboard.press('Tab');
    }
    await expect(target).toBeFocused();
  };

  // Tab from the top of the page to the Menu glyph, open the pause menu and turn sound on there.
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute('tabindex');
  });
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  await tabTo(menu, 40);
  await page.keyboard.press('Enter');
  const paused = page.getByRole('dialog', { name: 'Paused' });
  const enable = paused.getByRole('button', { name: 'Enable sound' });
  await tabTo(enable, 10);
  await page.keyboard.press('Enter');
  await expect(paused).toHaveCount(0);
  await expect(menu).toBeFocused(); // focus returns to the glyph

  // The strings on screen, opened from the controller.
  await tabTo(page.getByTestId('neck-toggle'));
  await page.keyboard.press('Enter');

  // A string with the keyboard plays its pitch. The six strings are one Tab stop; arrow keys move between them.
  const strings = page.getByRole('group', { name: /^Strings of Em/ }).getByRole('button');
  await tabTo(strings.first());
  await page.keyboard.press('ArrowRight');
  const aString = strings.nth(1);
  await expect(aString).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Playing string 5' })).toBeAttached();

  await tabTo(playButton(page));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Playing Em' })).toBeAttached();

  // The world by keys: an arrow aims (silently), Escape cancels, Enter crosses.
  await page.locator('body').focus();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('aim-card')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('aim-card')).toHaveCount(0);
  const e = tile(page, 'E');
  await e.focus();
  await page.keyboard.press('Enter'); // aim
  await expect(page.getByTestId('aim-card')).toContainText('E');
  await page.keyboard.press('Enter'); // the aimed stone again: cross
  await expect(currentChord(page)).toHaveText('E');

  // The songbook from the pause menu (a page turn by arrow key to the page being written): add E, close the book, back
  // on Em by B, add Em, and reorder Em earlier on the page with the keyboard.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Escape'); // the pause menu
  const book = page.getByRole('dialog', { name: 'Lumen’s songbook' });
  const draftPage = page.getByTestId('draft-page');
  const openBookToDraft = async () => {
    await tabTo(paused.getByRole('button', { name: 'Songbook', exact: true }), 20);
    await page.keyboard.press('Enter');
    await expect(book).toBeVisible();
    await expect(book).toBeFocused();
    for (let i = 0; i < 10 && !(await draftPage.isVisible()); i += 1) await page.keyboard.press('ArrowRight');
    await expect(draftPage).toBeVisible();
  };
  await openBookToDraft();
  const add = page.locator('[data-phrase-add]');
  await expect(add).toHaveText(/Add E$/);
  await tabTo(add, 60);
  await page.keyboard.press('Enter');
  const orbit = page.getByRole('list', { name: 'Song chords' });
  await expect(orbit.getByRole('button', { name: /^E, 4 beats, position 1 of 1/ })).toBeAttached();
  await page.keyboard.press('Escape'); // closes the book
  await expect(book).toHaveCount(0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('b');
  await expect(currentChord(page)).toHaveText('Em');
  await page.keyboard.press('Escape');
  await openBookToDraft();
  await tabTo(add, 60);
  await page.keyboard.press('Enter');
  const em = orbit.getByRole('button', { name: /^Em, 4 beats, position 2 of 2/ });
  await expect(em).toBeAttached();
  const eFirst = orbit.getByRole('button', { name: /^E, 4 beats, position 1 of 2/ });
  await tabTo(eFirst);
  // Arrow keys move around the orbit.
  await page.keyboard.press('ArrowRight');
  await expect(em).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(em).toHaveAttribute('aria-pressed', 'true');
  const editor = page.getByTestId('entry-editor');
  const earlier = editor.getByRole('button', { name: /Move earlier/ });
  await tabTo(earlier, 15);
  await page.keyboard.press('Enter');
  await expect(orbit.getByRole('button', { name: /^Em, 4 beats, position 1 of 2/ })).toBeFocused();

  // Escape inside the editor closes it and returns focus to the chord on the orbit.
  await tabTo(editor.getByRole('button', { name: 'Fewer beats' }), 15);
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(orbit.getByRole('button', { name: /^Em, 4 beats, position 1 of 2/ })).toBeFocused();

  // The book's clasp returns to the world with the reordered song.
  const close = book.getByRole('button', { name: 'Close the book' });
  await tabTo(close, 80);
  await page.keyboard.press('Enter');
  await expect(book).toHaveCount(0);
  await expect(page.getByTestId('game-world')).toBeVisible();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'E']);
});

test('reduced motion: OS preference and the in-app override are applied', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true');
  const duration = (selector: string) =>
    page.locator(selector).first().evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration) || 0);
  const sceneButton = '[data-testid="controller"] button';
  expect(await duration(sceneButton)).toBeLessThan(0.001);
  // Ambient scene animations are off too (static highlights only).
  // (The reduced-motion stylesheet shortens transitions to 0.01 ms rather than removing them; those do not count.)
  const running = () =>
    page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getComputedTiming().duration ?? 0) > 1).length,
    );
  expect(await running()).toBe(0);

  // In-app "Off" overrides the OS preference; "On" forces it with full motion at OS level.
  const sheet = await openSettings(page);
  await sheet.getByRole('radio', { name: 'Off: gentle movement' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'false');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await sheet.getByRole('radio', { name: 'On: no movement' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true');
  await sheet.getByRole('button', { name: 'Close' }).click();
  expect(await duration(sceneButton)).toBeLessThan(0.001);
  expect(await running()).toBe(0);
});

test.describe('landscape', () => {
  test.use({ viewport: { width: 844, height: 390 } });

  test('horizontal neck beside the landscape: low E at the bottom, nut at the left, lanes on the strings', async ({ page }) => {
    await openApp(page);
    await openNeck(page);
    const neck = page.locator('[data-testid="instrument"][data-orientation="landscape"]');
    await expect(neck).toBeVisible();
    await expect(neck.getByRole('img', { name: 'Em chord diagram' })).toBeVisible();
    const box = async (sel: string) => (await neck.locator(sel).first().boundingBox())!;
    const lowE = await box('[data-string-line="0"]');
    const highE = await box('[data-string-line="5"]');
    expect(lowE.y).toBeGreaterThan(highE.y);
    const nut = await box('[data-fret-wire="0"]');
    const fret4 = await box('[data-fret-wire="4"]');
    expect(nut.x).toBeLessThan(fret4.x);

    // The instrument fits the short viewport, with no sideways scrolling.
    const n = (await neck.boundingBox())!;
    expect(n.y + n.height).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(844);

    // Each string lane (button) holds its whole string (the strings fan out slightly from the nut) and is at
    // least 44 px tall.
    const group = page.getByRole('group', { name: /^Strings of Em/ });
    for (const s of [0, 5]) {
      const b = (await group.locator(`[data-string="${s}"]`).boundingBox())!;
      const line = await box(`[data-string-line="${s}"]`);
      expect(line.y).toBeGreaterThanOrEqual(b.y - 1);
      expect(line.y + line.height).toBeLessThanOrEqual(b.y + b.height + 1);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    // The world stays beside the neck.
    await expect(tile(page, 'Em7')).toBeVisible();
  });
});

test.describe('portrait layout', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('vertical neck: low E on the left, nut at the top, no horizontal overflow', async ({ page }) => {
    await openApp(page);
    await openNeck(page);
    const neck = page.locator('[data-testid="instrument"][data-orientation="portrait"]');
    const lowE = (await neck.locator('[data-string-line="0"]').boundingBox())!;
    const highE = (await neck.locator('[data-string-line="5"]').boundingBox())!;
    expect(lowE.x).toBeLessThan(highE.x);
    const nut = (await neck.locator('[data-fret-wire="0"]').boundingBox())!;
    const fret4 = (await neck.locator('[data-fret-wire="4"]').boundingBox())!;
    expect(nut.y).toBeLessThan(fret4.y);
    expect((await neck.boundingBox())!.width).toBeGreaterThan(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test('offline: after the service worker is ready, a reload works without network', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Offline service-worker reload is verified on Chromium projects.');
  await openApp(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(currentChord(page)).toHaveText('Em');
  await expect(page.getByTestId('controller')).toHaveAttribute('data-ask', 'em-open');
  await goTo(page, 'Library');
  await context.setOffline(false);
});
