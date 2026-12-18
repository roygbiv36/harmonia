import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  audioContextStates,
  addToPhrase,
  currentChord,
  enableSound,
  goTo,
  openSettings,
  closePhrase,
  instrument,
  openApp,
  openPhrase,
  phraseScene,
  stopControl,
  selectNeighbor,
  sequenceStrip,
  sequenceSymbols,
  songbook,
  suspendAudio,
  tile,
  turnToPage,
} from './helpers';

// Locks in the shell layout fixes from the post-build review (docs/adr/0009-ui-refinements-after-review.md and
// docs/testing/MANUAL_TESTS.md "Resolved: mobile-webkit axe failures"):
// - nothing focusable is ever covered by the world's controller or the strings on screen (WCAG 2.4.11, 2.5.8);
// - reflow without sideways scrolling at small/short viewports (WCAG 1.4.10);
// - the Left hand setting reaches every diagram, including the phrase instrument's chord medallions;
// - Stop stays in view (the controller's strum turns into Stop, never a floating bar over the instrument); an audio interruption offers
//   Resume without a reload.

/** Adds Em and E to the sequence (two entries, in the phrase scene); E is left as the current chord. */
async function addTwoEntries(page: Page): Promise<void> {
  await addToPhrase(page);
  await selectNeighbor(page, 'E');
  await addToPhrase(page);
  await openPhrase(page);
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'E']);
  await closePhrase(page);
}

interface FocusSample {
  label: string;
  inNav: boolean;
  overlapsNav: boolean;
}

/** The world's bottom controls: the controller, or (when open) the strings on screen. */
const CONTROLS = '[data-testid="controller"], [data-testid="aim-card"], #world-neck';

/** Describes the focused element and whether its border box intersects the bottom controls'. */
function sampleFocus(page: Page): Promise<FocusSample | null> {
  return page.evaluate(
    (selector) =>
      new Promise<FocusSample | null>((resolve) => {
        // Let any focus-induced scrolling settle first.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const el = document.activeElement as HTMLElement | null;
            const navEl = document.querySelector(selector);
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
    CONTROLS,
  );
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 320, height: 568 },
]) {
  test.describe(`focus is never under the scene controls at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    for (const neck of [false, true]) {
    test(`tab through the world with two sequence entries${neck ? ', strings on screen' : ''}`, async ({ page, browserName }) => {
      // Safari moves Tab focus only to fields unless "Press Tab to highlight each item" is on; Option+Tab
      // walks every control, which is what a keyboard user of the scene relies on.
      const tabKey = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
      await openApp(page);
      await addTwoEntries(page);
      const world = page.getByTestId('game-world');
      if (neck !== ((await world.getAttribute('data-neck')) === 'open')) await page.getByTestId('neck-toggle').click();
      await expect(world).toHaveAttribute('data-neck', neck ? 'open' : 'compact');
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

      // The walk really went through the scene's stones, then reached the controls.
      expect(reachedNav, `Tab reached the controls (visited: ${visited.join(' | ')})`).toBe(true);
      expect(visited.some((l) => /^[A-G][^:]*: (Lumen is here|\d+ fingers? moves?)/.test(l))).toBe(true);
      expect(covered).toEqual([]);
      if (neck) {
        // ... and the strings on screen are reachable after it.
        let strings = false;
        for (let i = 0; i < 20 && !strings; i += 1) {
          await page.keyboard.press(tabKey);
          strings = await page.evaluate(() => (document.activeElement?.getAttribute('aria-label') ?? '').startsWith('Play string'));
        }
        expect(strings).toBe(true);
      }
    });
    }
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

test('Left hand: the instrument and the phrase medallions are mirrored', async ({ page }) => {
  await openApp(page);
  const sheet = await openSettings(page);
  await sheet.getByRole('radio', { name: /^Left-handed/ }).check();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);

  // The controller's chord shapes, the stones' engraved shapes and the strings on screen are all mirrored.
  const world = page.getByTestId('game-world');
  if ((await world.getAttribute('data-neck')) !== 'open') await page.getByTestId('neck-toggle').click();
  await expect(page.getByText('Mirrored for left hand').first()).toBeVisible();
  const values = await world.locator('[data-handedness]').evaluateAll((els) => els.map((e) => e.getAttribute('data-handedness')));
  expect(values.length).toBeGreaterThanOrEqual(1);
  expect(values.filter((v) => v !== 'left')).toEqual([]);

  await openPhrase(page);
  await page.locator('[data-phrase-add]').click();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em']);
  const medallions = sequenceStrip(page).locator('[data-handedness]');
  await expect(medallions).toHaveCount(1);
  await expect(medallions).toHaveAttribute('data-handedness', 'left');
});

test('Stop is in view, in the controller (no floating bar over the instrument), after Compare from an aim', async ({ page }) => {
  await instrument(page);
  await openApp(page);
  await enableSound(page);
  await tile(page, 'E').click();
  await page.getByRole('button', { name: 'Compare with E', exact: true }).click();

  const stop = stopControl(page);
  await expect(stop).toBeVisible();
  await expect(stop).toBeInViewport();
  await expect(stop).toHaveAccessibleName('Stop');
  // It is part of the controller (the aimed stone's card), so nothing covers it and nothing floats over the neck.
  expect(await stop.evaluate((el) => Boolean(el.closest('[data-testid="aim-card"]')))).toBe(true);
  await expect(page.getByRole('region', { name: 'Playback' })).toHaveCount(0);
  await stop.click();
  await expect(stop).toHaveCount(0);
});

test('Stop stops sound promptly in the world and in the songbook (the page being written and a song’s page)', async ({ page }) => {
  await instrument(page);
  await openApp(page);
  await enableSound(page);
  await addToPhrase(page);
  await selectNeighbor(page, 'E');
  await addToPhrase(page);

  const stopsWithin = async (ms: number) => {
    const stop = stopControl(page);
    await expect(stop).toBeVisible();
    await stop.click();
    // The control (and the sound) is gone promptly after the press.
    await expect(stop).toHaveCount(0, { timeout: ms });
  };

  // The world: the controller (a comparison turns its strum into Stop).
  await tile(page, 'Em7').click();
  await page.getByRole('button', { name: 'Compare with Em7' }).click();
  await stopsWithin(1000);
  await page.getByRole('button', { name: 'Cancel aim' }).click();

  // The page being written: its brass Stop.
  const draft = await openPhrase(page);
  await draft.getByRole('button', { name: 'Play song' }).click();
  await stopsWithin(1000);
  await expect(draft.getByRole('button', { name: 'Play song' })).toBeVisible();

  // A song still playing when the book closes keeps its Stop, in the world's controller.
  await draft.getByRole('button', { name: 'Play song' }).click();
  await expect(stopControl(page)).toBeVisible();
  await closePhrase(page);
  await stopsWithin(1000);

  // A song's page: its own Stop while it plays.
  await openPhrase(page);
  await draft.getByRole('button', { name: 'Keep this song' }).click();
  await page.getByRole('button', { name: 'Keep it in the songbook' }).click();
  await expect(draft.getByRole('button', { name: 'Save changes' })).toBeVisible();
  await goTo(page, 'Library');
  const song = songbook(page).getByTestId('song-page').first();
  await turnToPage(page, song);
  await song.getByRole('button', { name: /^Play (?!along)/ }).click();
  await stopsWithin(1000);
});

test('interruption: a suspended AudioContext offers Resume, without a reload', async ({ page }) => {
  await instrument(page);
  await openApp(page);
  await enableSound(page);
  await addTwoEntries(page);
  await openPhrase(page);

  // Marker that disappears if the page reloads.
  await page.evaluate(() => {
    (window as unknown as { __sameDocument: boolean }).__sameDocument = true;
  });

  await phraseScene(page).getByRole('button', { name: 'Play song' }).click();
  await expect(page.getByTestId('songbook-stop')).toBeVisible();

  // Phone call / Siri / another app taking audio.
  await suspendAudio(page);

  // The songbook's page offers Resume beside its Stop; a quiet notice also offers Resume sound.
  const resume = page.getByRole('button', { name: 'Resume', exact: true });
  await expect(resume).toBeVisible();
  await expect(resume).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Resume sound' })).toBeVisible();

  await resume.click();
  await expect.poll(() => audioContextStates(page)).toContain('running');
  // Playback continues (the progression is no longer paused) and the page was never reloaded.
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(page.getByTestId('songbook-stop')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument)).toBe(true);

  await page.getByTestId('songbook-stop').click();
  await expect(phraseScene(page).getByRole('button', { name: 'Play song' })).toBeVisible();
});
