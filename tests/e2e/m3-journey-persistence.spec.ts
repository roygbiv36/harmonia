import { expect, test } from '@playwright/test';
import { currentChord, goTo, instrument, neighbors, openApp, openPhrase, playButton, selectNeighbor, tile } from './helpers';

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
    await openPhrase(page);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: 'Save sequence' }).click();
    await goTo(page, 'Library');
    await expect(page.getByRole('heading', { level: 3, name: 'E' })).toBeVisible();

    await warning.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByText('Storage is not available')).toHaveCount(0);
  });
});

test('keyboard only: a string, Play, a neighbor body (arrows, Enter, Escape, Move here) and the sequence menu', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Keyboard-only use is a desktop scenario (mobile projects have no hardware keyboard).');
  await openApp(page);
  const tabTo = async (target: import('@playwright/test').Locator, max = 40) => {
    for (let i = 0; i < max && !(await target.evaluate((el) => el === document.activeElement)); i += 1) {
      await page.keyboard.press('Tab');
    }
    await expect(target).toBeFocused();
  };

  // Tab from the top of the page to the Enable sound glyph, then press it.
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute('tabindex');
  });
  const enable = page.getByRole('button', { name: 'Enable sound' });
  await tabTo(enable, 10);
  await page.keyboard.press('Enter');
  await expect(enable).toHaveCount(0);

  // A string with the keyboard plays its pitch.
  const aString = page.getByRole('group', { name: /^Strings of Em/ }).getByRole('button').nth(1);
  await tabTo(aString);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Playing string 5' })).toBeAttached();

  await tabTo(playButton(page));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Playing Em' })).toBeAttached();

  // Add Em to the sequence with the keyboard.
  const add = page.getByRole('button', { name: 'Add to sequence' });
  await tabTo(add, 10);
  await page.keyboard.press('Space');

  // Bodies: arrows move around the ring, Enter previews, Escape cancels, Move here commits.
  const first = neighbors(page).getByRole('button', { name: /Preview/ }).first();
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(first).not.toBeFocused();
  await expect(neighbors(page).locator(':focus')).toHaveCount(1);
  await page.keyboard.press('ArrowLeft');
  await expect(first).toBeFocused();
  const e = tile(page, 'E');
  await e.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('preview-card')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('preview-card')).toHaveCount(0);
  await expect(e).toBeFocused();
  await page.keyboard.press('Space');
  const moveHere = page.getByRole('button', { name: 'Move here' });
  await tabTo(moveHere, 10);
  await page.keyboard.press('Enter');
  await expect(currentChord(page)).toHaveText('E');
  // Focus lands on the new current chord.
  await expect(page.getByRole('button', { name: 'E, current chord. Play' })).toBeFocused();

  // Add E as well, then reorder E earlier with the menu: Enter opens, arrows move, Enter activates.
  await add.focus();
  await page.keyboard.press('Enter');
  const ribbon = page.getByRole('button', { name: /^Your phrase/ });
  await ribbon.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Your phrase' });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(':focus')).toHaveCount(1); // the sheet moves focus inside
  const menuButton = page.getByRole('button', { name: 'More options for E, position 2' });
  await tabTo(menuButton);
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
  const sceneButton = 'nav[aria-label="Scene controls"] button';
  expect(await duration(sceneButton)).toBeLessThan(0.001);
  // Ambient scene animations are off too (static highlights only).
  const running = () =>
    page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
  expect(await running()).toBe(0);

  // In-app "Off" overrides the OS preference; "On" forces it with full motion at OS level.
  await page.getByRole('button', { name: 'Settings' }).click();
  const sheet = page.getByRole('dialog', { name: 'Settings' });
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
    // The landscape (constellation) stays beside the neck.
    await expect(tile(page, 'Em7')).toBeVisible();
  });
});

test.describe('portrait layout', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('vertical neck: low E on the left, nut at the top, no horizontal overflow', async ({ page }) => {
    await openApp(page);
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
  await expect(page.getByRole('img', { name: 'Em chord diagram' })).toBeVisible();
  await goTo(page, 'Journey');
  await context.setOffline(false);
});
