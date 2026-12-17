import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  audioContextStates,
  currentChord,
  enableSound,
  closePhrase,
  instrument,
  openApp,
  openPhrase,
  stopControl,
  selectNeighbor,
  sequenceSymbols,
  suspendAudio,
  tile,
} from './helpers';

// Locks in the shell layout fixes from the post-build review (docs/adr/0009-ui-refinements-after-review.md and
// docs/testing/MANUAL_TESTS.md "Resolved: mobile-webkit axe failures"):
// - nothing focusable is ever covered by the scene's bottom controls (WCAG 2.4.11, 2.5.8);
// - reflow without sideways scrolling at small/short viewports (WCAG 1.4.10);
// - the Left hand setting reaches every diagram, including the phrase instrument's chord medallions;
// - Stop stays in view (in the dock, never a floating bar over the instrument); an audio interruption offers
//   Resume without a reload.

/** Adds Em and E to the sequence (two entries); E is left as the current chord. */
async function addTwoEntries(page: Page): Promise<void> {
  const add = page.getByRole('button', { name: 'Add to sequence' });
  await add.click();
  await selectNeighbor(page, 'E');
  await add.click();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'E']);
  await closePhrase(page);
}

interface FocusSample {
  label: string;
  inNav: boolean;
  overlapsNav: boolean;
}

/** Describes the focused element and whether its border box intersects the main navigation's. */
function sampleFocus(page: Page): Promise<FocusSample | null> {
  return page.evaluate(
    () =>
      new Promise<FocusSample | null>((resolve) => {
        // Let any focus-induced scrolling settle first.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const el = document.activeElement as HTMLElement | null;
            const navEl = document.querySelector('nav[aria-label="Scene controls"]');
            if (!el || el === document.body || !navEl) {
              resolve(null);
              return;
            }
            const a = el.getBoundingClientRect();
            const b = navEl.getBoundingClientRect();
            const overlapsNav =
              a.width > 0 && a.height > 0 && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
            const label =
              el.getAttribute('aria-label') ?? `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 40)}"`;
            resolve({ label, inNav: navEl.contains(el), overlapsNav });
          }),
        );
      }),
  );
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 320, height: 568 },
]) {
  test.describe(`focus is never under the scene controls at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('tab through Explore with two sequence entries', async ({ page, browserName }) => {
      // Safari moves Tab focus only to fields unless "Press Tab to highlight each item" is on; Option+Tab
      // walks every control, which is what a keyboard user of the scene relies on.
      const tabKey = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
      await openApp(page);
      await addTwoEntries(page);
      // Start from the top of the document.
      // (Closing the phrase view returned focus to the ribbon, so move the starting point to the body.)
      await page.evaluate(() => {
        document.body.tabIndex = -1;
        document.body.focus();
        document.body.removeAttribute('tabindex');
      });

      const visited: string[] = [];
      const covered: string[] = [];
      let reachedNav = false;
      for (let i = 0; i < 120 && !reachedNav; i += 1) {
        await page.keyboard.press(tabKey);
        const s = await sampleFocus(page);
        if (!s) continue;
        if (s.inNav) {
          reachedNav = true;
          break;
        }
        visited.push(s.label);
        if (s.overlapsNav) covered.push(s.label);
      }

      // The walk really went through the scene: neighbor bodies and string buttons, then the controls.
      expect(reachedNav, `Tab reached the scene controls (visited: ${visited.join(' | ')})`).toBe(true);
      expect(visited.some((l) => / Preview$/.test(l))).toBe(true);
      expect(visited.some((l) => l.startsWith('Play string'))).toBe(true);
      expect(covered).toEqual([]);
    });
  });
}

for (const viewport of [
  { width: 320, height: 256 },
  { width: 400, height: 300 },
]) {
  test.describe(`reflow at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('no horizontal scrolling and the current chord is visible', async ({ page }) => {
      await openApp(page);
      const widths = await page.evaluate(() => {
        const main = document.querySelector('main');
        return {
          doc: document.documentElement.scrollWidth,
          inner: window.innerWidth,
          mainScroll: main?.scrollWidth ?? 0,
          mainClient: main?.clientWidth ?? 0,
        };
      });
      expect(widths.doc).toBeLessThanOrEqual(widths.inner);
      // main is the scroll container, so overflow inside it would not show on the document.
      expect(widths.mainScroll).toBeLessThanOrEqual(widths.mainClient);

      const chord = currentChord(page);
      await expect(chord).toBeVisible();
      await chord.scrollIntoViewIfNeeded();
      await expect(chord).toBeInViewport();
    });
  });
}

test('Left hand: the instrument, the constellation shapes and the phrase medallions are mirrored', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const sheet = page.getByRole('dialog', { name: 'Settings' });
  await sheet.getByRole('radio', { name: /^Left-handed/ }).check();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);

  await page.getByRole('button', { name: 'Add to sequence' }).click();
  await expect(page.getByText('Mirrored for left hand').first()).toBeVisible();
  const main = page.getByRole('main');
  const values = await main.locator('[data-handedness]').evaluateAll((els) => els.map((e) => e.getAttribute('data-handedness')));
  // Instrument + landscape + at least three neighbor shapes.
  expect(values.length).toBeGreaterThanOrEqual(5);
  expect(values.filter((v) => v !== 'left')).toEqual([]);

  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em']);
  const medallions = page.getByTestId('orrery').locator('[data-handedness]');
  await expect(medallions).toHaveCount(1);
  await expect(medallions).toHaveAttribute('data-handedness', 'left');
});

test('Stop is in view, in the dock (no floating bar over the instrument), after Compare from a preview', async ({ page }) => {
  await instrument(page);
  await openApp(page);
  await enableSound(page);
  await tile(page, 'E').click();
  await page.getByRole('button', { name: 'Compare with E', exact: true }).click();

  const stop = stopControl(page);
  await expect(stop).toBeVisible();
  await expect(stop).toBeInViewport();
  await expect(stop).toHaveAccessibleName('Stop');
  // It is part of the scene controls (Play turned into Stop), so nothing covers it and nothing floats over the neck.
  expect(await stop.evaluate((el) => Boolean(el.closest('nav[aria-label="Scene controls"]')))).toBe(true);
  await expect(page.getByRole('region', { name: 'Playback' })).toHaveCount(0);
  await stop.click();
  await expect(stop).toHaveCount(0);
});

test('Stop stops sound promptly in Explore, the phrase scene and the Library', async ({ page }) => {
  await instrument(page);
  await openApp(page);
  await enableSound(page);
  await page.getByRole('button', { name: 'Add to sequence' }).click();
  await selectNeighbor(page, 'E');
  await page.getByRole('button', { name: 'Add to sequence' }).click();

  const stopsWithin = async (ms: number) => {
    const stop = stopControl(page);
    await expect(stop).toBeVisible();
    await stop.click();
    // The control (and the sound) is gone promptly after the press.
    await expect(stop).toHaveCount(0, { timeout: ms });
  };

  // Explore: the dock.
  await page.getByRole('navigation', { name: 'Scene controls' }).getByRole('button', { name: 'Play', exact: true }).click();
  await stopsWithin(1000);

  // Phrase scene: its brass Stop.
  await openPhrase(page);
  await page.getByRole('button', { name: 'Play phrase' }).click();
  await stopsWithin(1000);
  await expect(page.getByRole('button', { name: 'Play phrase' })).toBeVisible();

  // Leaving the phrase scene while it plays stops the sound.
  await page.getByRole('button', { name: 'Play phrase' }).click();
  await expect(stopControl(page)).toBeVisible();
  await closePhrase(page);
  await expect(stopControl(page)).toHaveCount(0);

  // Library: "Stop sound" in the top bar while a saved path plays.
  await openPhrase(page);
  await page.getByRole('button', { name: 'Save phrase' }).click();
  await page.getByRole('button', { name: 'Keep this phrase' }).click();
  await page.getByRole('banner').getByRole('button', { name: 'Map' }).click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByTestId('path-plate').getByRole('button', { name: /^Play / }).click();
  await stopsWithin(1000);
});

test('interruption: a suspended AudioContext offers Resume, without a reload', async ({ page }) => {
  await instrument(page);
  await openApp(page);
  await enableSound(page);
  await page.getByRole('button', { name: 'Add to sequence' }).click();
  await selectNeighbor(page, 'E');
  await page.getByRole('button', { name: 'Add to sequence' }).click();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'E']);
  await openPhrase(page);

  // Marker that disappears if the page reloads.
  await page.evaluate(() => {
    (window as unknown as { __sameDocument: boolean }).__sameDocument = true;
  });

  await page.getByRole('button', { name: 'Play phrase' }).click();
  await expect(page.getByTestId('phrase-stop')).toBeVisible();

  // Phone call / Siri / another app taking audio.
  await suspendAudio(page);

  // The phrase scene offers Resume beside its Stop; a quiet notice also offers Resume sound.
  const resume = page.getByRole('button', { name: 'Resume', exact: true });
  await expect(resume).toBeVisible();
  await expect(resume).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Resume sound' })).toBeVisible();

  await resume.click();
  await expect.poll(() => audioContextStates(page)).toContain('running');
  // Playback continues (the progression is no longer paused) and the page was never reloaded.
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(page.getByTestId('phrase-stop')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument)).toBe(true);

  await page.getByTestId('phrase-stop').click();
  await expect(page.getByRole('button', { name: 'Play phrase' })).toBeVisible();
});
