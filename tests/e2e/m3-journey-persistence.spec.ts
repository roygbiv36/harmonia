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

  const atlas = page.getByRole('list', { name: 'Seven discoveries' });
  const place = atlas.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name: 'First sound' }) });
  await expect(place).toContainText('Not visited yet');
  await place.getByRole('button', { name: 'Open: First sound' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'First sound' })).toBeVisible();

  const finish = page.getByRole('button', { name: 'Got it' });
  while (!(await finish.isVisible())) await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText(/Choose Got it; this is your own report\. Harmonia listens only when you choose Listen to my guitar\./)).toBeVisible();
  await finish.click();
  await expect(page.getByText('Discovery complete: First sound.')).toBeVisible();
  await page.getByRole('button', { name: 'Back to the atlas' }).click();

  await expect(page.getByText('You have completed 1 of 7.')).toBeVisible();
  await expect(place).toContainText('Completed');
  // Focus returns to the discovery that was open.
  await expect(place.getByRole('button', { name: 'Open again: First sound' })).toBeFocused();

  // Revisit: shown as completed, with its date.
  await place.getByRole('button', { name: 'Open again: First sound' }).click();
  const completed = page.getByTestId('discovery-completed');
  await expect(completed).toContainText('Completed');
  const firstDate = await completed.textContent();

  while (!(await finish.isVisible())) await page.getByRole('button', { name: 'Next', exact: true }).click();
  await finish.click();
  await expect(page.getByText('Discovery complete: First sound.')).toBeVisible();
  await expect(completed).toHaveText(firstDate ?? '');
  await page.getByRole('button', { name: 'Back to the atlas' }).click();
  await expect(page.getByText('You have completed 1 of 7.')).toBeVisible();

  // Survives a reload (local progress).
  await page.reload();
  await goTo(page, 'Journey');
  await expect(page.getByText('You have completed 1 of 7.')).toBeVisible();
});

test('journey: a discovery challenge by touch, nothing locked, back to the atlas from the top bar', async ({ page }) => {
  await openApp(page);
  await goTo(page, 'Journey');
  // Any discovery opens directly (prerequisites are only suggestions).
  await page.getByRole('button', { name: 'Open: Home and departure' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Home and departure' })).toBeVisible();

  // Touch a medallion on the island: it plays, and the neck shows the shape.
  await page.getByRole('button', { name: 'Hear G' }).first().click();
  await expect(page.getByRole('status').filter({ hasText: /Playing G/ })).toBeAttached();
  await expect(page.getByTestId('discovery-neck')).toContainText('G');

  // Choose which feels like home: any answer completes this discovery.
  await page.getByRole('navigation', { name: 'Discovery steps' }).getByRole('button', { name: /^Step 4 of 5/ }).click();
  const choice = page.getByRole('group', { name: 'Which feels like home to you?' });
  await choice.getByRole('radio', { name: 'Em' }).check();
  await expect(page.getByText('Discovery complete: Home and departure.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);

  await page.getByRole('button', { name: 'Back to Journey' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Journey' })).toBeAttached();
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
    await page.getByRole('button', { name: 'Save phrase' }).click();
    await page.getByRole('button', { name: 'Keep this phrase' }).click();
    await goTo(page, 'Library');
    await expect(page.getByRole('heading', { level: 3, name: 'E' })).toBeVisible();

    await warning.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByText('Storage is not available')).toHaveCount(0);
  });
});

test('keyboard only: a string, Play, a neighbor body (arrows, Enter, Escape, Move here) and the phrase orbit', async ({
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

  // Add E as well, open the phrase scene from the ribbon and reorder E earlier on the orbit with the keyboard.
  await add.focus();
  await page.keyboard.press('Enter');
  const ribbon = page.getByRole('button', { name: /^Your phrase/ });
  await ribbon.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('phrase-scene')).toBeVisible();
  const orbit = page.getByRole('list', { name: 'Phrase chords' });
  const em = orbit.getByRole('button', { name: /^Em, 4 beats, position 1 of 2/ });
  await tabTo(em);
  // Arrow keys move around the orbit.
  await page.keyboard.press('ArrowRight');
  const eEntry = orbit.getByRole('button', { name: /^E, 4 beats, position 2 of 2/ });
  await expect(eEntry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(eEntry).toHaveAttribute('aria-pressed', 'true');
  const editor = page.getByTestId('entry-editor');
  const earlier = editor.getByRole('button', { name: /Move earlier/ });
  await tabTo(earlier, 15);
  await page.keyboard.press('Enter');
  await expect(orbit.getByRole('button', { name: /^E, 4 beats, position 1 of 2/ })).toBeFocused();

  // Escape inside the editor closes it and returns focus to the chord on the orbit.
  await tabTo(editor.getByRole('button', { name: 'Fewer beats' }), 15);
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(orbit.getByRole('button', { name: /^E, 4 beats, position 1 of 2/ })).toBeFocused();

  // The explicit Back control returns to Explore with the reordered phrase.
  const back = page.getByRole('banner').getByRole('button', { name: 'Back to Explore' });
  await tabTo(back, 60);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Your phrase: E, Em\./ })).toBeVisible();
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
