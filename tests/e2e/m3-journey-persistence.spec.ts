import { expect, test } from '@playwright/test';
import { currentChord, goTo, instrument, openApp, selectNeighbor, tile } from './helpers';

// docs/ROADMAP.md M3: seven discoveries, local progress, library, offline cache, accessibility and
// error states. Completion is idempotent; the manual path is complete.

test.beforeEach(async ({ page }) => {
  await instrument(page);
});

test('journey: open a discovery, complete it, revisit, complete again → still one completion', async ({ page }) => {
  await openApp(page);
  await goTo(page, 'Journey');
  await expect(page.getByText('Nothing to catch up on: start wherever you like.')).toBeVisible();

  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: '1. First sound' }) });
  await card.getByRole('button', { name: 'Open: First sound' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'First sound' })).toBeVisible();

  const steps = page.getByRole('navigation', { name: 'Discovery steps' });
  const finish = steps.getByRole('button', { name: 'Got it, finish' });
  while (!(await finish.isVisible())) await steps.getByRole('button', { name: /Next/ }).click();
  await finish.click();
  await expect(page.getByText('Discovery complete: First sound.')).toBeVisible();
  await page.getByRole('button', { name: 'Back to all discoveries' }).click();

  await expect(page.getByText('You have completed 1 of 7.')).toBeVisible();
  await expect(card.getByText('Completed')).toBeVisible();
  // Focus returns to the discovery that was open.
  await expect(card.getByRole('button', { name: 'Open again: First sound' })).toBeFocused();

  // Revisit: shown as completed, with its date.
  await card.getByRole('button', { name: 'Open again: First sound' }).click();
  await expect(page.getByText(/You completed this discovery/)).toBeVisible();
  const firstDate = await page.getByText(/You completed this discovery/).textContent();

  while (!(await finish.isVisible())) await steps.getByRole('button', { name: /Next/ }).click();
  await finish.click();
  await expect(page.getByText('Discovery complete: First sound.')).toBeVisible();
  await expect(page.getByText(/You completed this discovery/)).toHaveText(firstDate ?? '');
  await page.getByRole('button', { name: 'Back to all discoveries' }).click();
  await expect(page.getByText('You have completed 1 of 7.')).toBeVisible();

  // Survives a reload (local progress).
  await page.reload();
  await goTo(page, 'Journey');
  await expect(page.getByText('You have completed 1 of 7.')).toBeVisible();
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
    await page.getByRole('button', { name: 'Add to sequence' }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: 'Save sequence' }).click();
    await goTo(page, 'Library');
    await expect(page.getByRole('heading', { level: 3, name: 'E' })).toBeVisible();

    await warning.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByText('Storage is not available')).toHaveCount(0);
  });
});

test('keyboard only: Play, a neighbor tile and the sequence menu', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Keyboard-only use is a desktop scenario (mobile projects have no hardware keyboard).');
  await openApp(page);

  // Tab from the top of the page until Enable sound has focus, then press it.
  const enable = page.getByRole('button', { name: 'Enable sound' });
  for (let i = 0; i < 10 && !(await enable.evaluate((el) => el === document.activeElement)); i += 1) {
    await page.keyboard.press('Tab');
  }
  await expect(enable).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(enable).toHaveCount(0);

  const play = page.getByRole('group', { name: 'Chord controls' }).getByRole('button', { name: 'Play', exact: true });
  for (let i = 0; i < 20 && !(await play.evaluate((el) => el === document.activeElement)); i += 1) {
    await page.keyboard.press('Tab');
  }
  await expect(play).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Playing Em' })).toBeAttached();

  // Add Em to the sequence with the keyboard.
  const add = page.getByRole('button', { name: 'Add to sequence' });
  for (let i = 0; i < 10 && !(await add.evaluate((el) => el === document.activeElement)); i += 1) {
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Space');

  // Neighbor tile with Space.
  const e = tile(page, 'E');
  for (let i = 0; i < 10 && !(await e.evaluate((el) => el === document.activeElement)); i += 1) {
    await page.keyboard.press('Tab');
  }
  await expect(e).toBeFocused();
  await page.keyboard.press('Space');
  await expect(currentChord(page)).toHaveText('E');
  // Focus stays inside the tile list after the set changes.
  await expect(page.getByRole('region', { name: 'Nearby chords' }).locator(':focus')).toHaveCount(1);

  // Add E as well, then reorder E earlier with the menu: Enter opens, arrows move, Enter activates.
  await add.focus();
  await page.keyboard.press('Enter');
  const menuButton = page.getByRole('button', { name: 'More options for E, position 2' });
  for (let i = 0; i < 40 && !(await menuButton.evaluate((el) => el === document.activeElement)); i += 1) {
    await page.keyboard.press('Tab');
  }
  await expect(menuButton).toBeFocused();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Move earlier' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Remove' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'E, 4 beats, position 1' })).toBeVisible();

  // Escape closes the menu and returns focus to its button.
  const again = page.getByRole('button', { name: 'More options for Em, position 2' });
  await again.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(again).toBeFocused();
});

test('reduced motion: OS preference and the in-app override are applied', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true');
  const duration = (selector: string) =>
    page.locator(selector).first().evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration) || 0);
  expect(await duration('nav button')).toBeLessThan(0.001);

  // In-app "Off" overrides the OS preference; "On" forces it with full motion at OS level.
  await page.getByRole('button', { name: 'Settings' }).click();
  const sheet = page.getByRole('dialog', { name: 'Settings' });
  await sheet.getByRole('radio', { name: 'Off: gentle movement' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'false');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await sheet.getByRole('radio', { name: 'On: no movement' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true');
  await sheet.getByRole('button', { name: 'Close' }).click();
  expect(await duration('nav button')).toBeLessThan(0.001);
});

test.describe('landscape', () => {
  test.use({ viewport: { width: 844, height: 390 } });

  test('horizontal fretboard: low E at the bottom, nut at the left, buttons aligned with strings', async ({ page }) => {
    await openApp(page);
    const diagram = page.locator('[data-orientation="landscape"]').filter({ has: page.getByRole('img', { name: 'Em chord diagram' }) });
    await expect(diagram).toBeVisible();
    const box = async (sel: string) => (await diagram.locator(sel).boundingBox())!;
    const lowE = await box('[data-string="0"]');
    const highE = await box('[data-string="5"]');
    expect(lowE.y).toBeGreaterThan(highE.y);
    const nut = await box('[data-fret-wire="0"]');
    const fret4 = await box('[data-fret-wire="4"]');
    expect(nut.x).toBeLessThan(fret4.x);

    // The diagram fits the short viewport.
    const svg = (await diagram.locator('svg').boundingBox())!;
    expect(svg.height).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(844);

    // String buttons form a column in the same order, each centred on its string.
    const row = page.getByRole('group', { name: 'Play single strings' });
    await expect(row).toHaveAttribute('data-orientation', 'landscape');
    for (const s of [0, 5]) {
      const b = (await row.locator(`[data-string="${s}"]`).boundingBox())!;
      const line = await box(`[data-string="${s}"]`);
      expect(Math.abs(b.y + b.height / 2 - (line.y + line.height / 2))).toBeLessThan(4);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe('portrait layout', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('vertical fretboard: low E on the left, nut at the top, no horizontal overflow', async ({ page }) => {
    await openApp(page);
    const diagram = page.locator('[data-orientation="portrait"]').filter({ has: page.getByRole('img', { name: 'Em chord diagram' }) });
    const lowE = (await diagram.locator('[data-string="0"]').boundingBox())!;
    const highE = (await diagram.locator('[data-string="5"]').boundingBox())!;
    expect(lowE.x).toBeLessThan(highE.x);
    const svg = (await diagram.locator('svg').boundingBox())!;
    expect(svg.width).toBeGreaterThan(300);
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
  await expect(page.getByRole('img', { name: 'Em chord diagram' })).toBeVisible();
  await goTo(page, 'Journey');
  await context.setOffline(false);
});
