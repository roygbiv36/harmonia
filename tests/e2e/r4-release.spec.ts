import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { currentChord, goTo, openApp, openFresh, tile } from './helpers';

// R4 release checks (docs/CREATIVE-DIRECTION.md "R4" and "Acceptance and visual review"):
// axe clean on every scene and overlay including moderate issues, a keyboard-only flow through the core loop, and
// the whole world working offline after one visit.

/** Moderate, serious and critical axe violations (WCAG 2.x A/AA plus best practices). */
async function axeViolations(page: Page): Promise<string[]> {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  return results.violations
    .filter((v) => v.impact === 'moderate' || v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

const DISCOVERIES = [
  'First sound',
  'One finger changes everything',
  'A new color',
  'Home and departure',
  'Open question',
  'Bass motion',
  'Make a phrase',
];

test.describe('axe (moderate and above)', () => {
  test('Explore: first run, idle, preview, after a move, legend', async ({ page }) => {
    await openFresh(page);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Skip intro' }).click();
    expect(await axeViolations(page)).toEqual([]);
    await tile(page, 'Em7').click();
    await expect(page.getByTestId('preview-card')).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByTestId('preview-card').getByRole('button', { name: 'Move here' }).click();
    await expect(currentChord(page)).toHaveText('Em7');
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Legend' }).click();
    expect(await axeViolations(page)).toEqual([]);
  });

  test('Journey atlas, Moments, and all seven discoveries', async ({ page }) => {
    test.setTimeout(120_000); // nine axe scans
    await openApp(page);
    await goTo(page, 'Journey');
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: /Moments so far/ }).click();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: /Moments so far/ }).click();
    for (const title of DISCOVERIES) {
      await page.getByRole('button', { name: new RegExp(`^(Open|Continue|Open again): ${title}$`) }).click();
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      expect(await axeViolations(page), title).toEqual([]);
      await page.getByRole('banner').getByRole('button', { name: 'Back to Journey' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Journey' })).toBeAttached();
    }
  });

  test('Library, Phrase and Settings', async ({ page }) => {
    await openApp(page);
    await goTo(page, 'Library');
    expect(await axeViolations(page)).toEqual([]);
    await goTo(page, 'Phrase');
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('banner').getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });

  test('Practice overlay', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Practice', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Practice Em' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });
});

/** Presses Tab (or Shift+Tab) until `target` has focus: proves it is reachable from the keyboard alone. */
async function tabTo(page: Page, target: Locator, max = 80, back = false): Promise<void> {
  for (let i = 0; i < max; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
  }
  throw new Error(`could not reach ${target.toString()} with ${back ? 'Shift+Tab' : 'Tab'} in ${max} presses`);
}

/** The focused element shows a visible focus indicator (outline or box-shadow ring). */
async function expectVisibleFocus(page: Page): Promise<void> {
  const ring = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return 'none';
    const s = getComputedStyle(el);
    const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
    return outline || (s.boxShadow && s.boxShadow !== 'none') ? 'ring' : 'none';
  });
  expect(ring).toBe('ring');
}

test('keyboard only: Em → Em7 preview and commit, a discovery, saving a phrase, the library', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Keyboard-only flow is verified on the desktop project.');
  await openFresh(page);
  await page.getByRole('button', { name: 'Skip intro' }).focus();
  await page.keyboard.press('Enter');

  // Preview Em7 from the constellation, then cancel with Escape: focus returns to the body.
  const em7 = tile(page, 'Em7');
  await tabTo(page, em7);
  await expectVisibleFocus(page);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('preview-card')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('preview-card')).toHaveCount(0);
  await expect(em7).toBeFocused();

  // Preview again and commit with "Move here".
  await page.keyboard.press('Enter');
  const move = page.getByTestId('preview-card').getByRole('button', { name: 'Move here' });
  await tabTo(page, move);
  await page.keyboard.press('Enter');
  await expect(currentChord(page)).toHaveText('Em7');

  // The strings are one Tab stop; arrows move between them.
  const strings = page.getByRole('group', { name: /^Strings of Em7/ }).getByRole('button');
  await tabTo(page, strings.first(), 80, true);
  await page.keyboard.press('ArrowRight');
  await expect(strings.nth(1)).toBeFocused();

  // Add Em7 to the phrase, open the phrase scene, save it.
  const add = page.getByRole('navigation', { name: 'Scene controls' }).getByRole('button', { name: 'Add to sequence' });
  await tabTo(page, add);
  await page.keyboard.press('Enter');
  const ribbon = page.getByRole('button', { name: /^Your phrase: Em7\./ });
  await tabTo(page, ribbon, 80, true);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('phrase-scene')).toBeVisible();
  const save = page.getByRole('button', { name: 'Save phrase' });
  await tabTo(page, save);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Name for this phrase')).toBeFocused();
  await page.keyboard.type('Evening');
  const keep = page.getByRole('button', { name: 'Keep this phrase' });
  await tabTo(page, keep);
  await page.keyboard.press('Enter');

  // Journey → a discovery by keyboard, and back.
  const map = page.getByRole('banner').getByRole('button', { name: 'Map', exact: true });
  await tabTo(page, map, 80, true);
  await page.keyboard.press('Enter');
  await tabTo(page, page.getByRole('button', { name: 'Journey', exact: true }));
  await page.keyboard.press('Enter');
  const open = page.getByRole('button', { name: 'Open: One finger changes everything' });
  await tabTo(page, open);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'One finger changes everything' })).toBeFocused();
  const back = page.getByRole('banner').getByRole('button', { name: 'Back to Journey' });
  await tabTo(page, back, 80, true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Continue: One finger changes everything' })).toBeFocused();

  // The Library shows the saved phrase.
  await tabTo(page, map, 80, true);
  await page.keyboard.press('Enter');
  await tabTo(page, page.getByRole('button', { name: 'Library', exact: true }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeAttached();
  await expect(page.getByTestId('path-plate').filter({ hasText: 'Evening' })).toHaveCount(1);
});

test('offline after one visit: Explore, the atlas, a discovery, the phrase scene and the library all load', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Offline service-worker behaviour is verified on Chromium projects.');
  await openApp(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Wait until the precache holds every lazy scene chunk and the art.
  const expected = await page.evaluate(async () => {
    const res = await fetch('sw.js');
    const text = await res.text();
    return [...text.matchAll(/url:"([^"]+)"/g)].map((m) => m[1]!).filter((u) => /\.(js|svg|woff2|css)$/.test(u));
  });
  expect(expected.some((u) => /assets\/discoveries-.*\.js$/.test(u))).toBe(true);
  expect(expected.some((u) => /art\/discovery-1\.svg$/.test(u))).toBe(true);
  await expect
    .poll(
      () =>
        page.evaluate(async (want) => {
          const keys: string[] = [];
          for (const name of await caches.keys()) {
            for (const req of await (await caches.open(name)).keys()) keys.push(new URL(req.url).pathname);
          }
          return want.filter((u) => !keys.some((k) => k.endsWith(`/${u}`))).length;
        }, expected),
      { timeout: 30_000 },
    )
    .toBe(0);

  await context.setOffline(true);
  await page.reload();
  await expect(currentChord(page)).toHaveText('Em');
  await goTo(page, 'Journey');
  await page.getByRole('button', { name: /^(Open|Continue|Open again): Bass motion$/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bass motion' })).toBeVisible();
  // Discovery art is served from the precache.
  const artOk = await page.evaluate(async () => (await fetch('art/discovery-6.svg')).ok);
  expect(artOk).toBe(true);
  await page.getByRole('banner').getByRole('button', { name: 'Back to Journey' }).click();
  await goTo(page, 'Phrase');
  await expect(page.getByTestId('phrase-scene')).toBeVisible();
  await goTo(page, 'Library');
  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeAttached();
  await context.setOffline(false);
});

test('Explore at 320 × 568: the dock, preview card and strings fit without scrolling or horizontal overflow', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await openApp(page);
  await tile(page, 'Em7').click();
  const card = page.getByTestId('preview-card');
  await expect(card).toBeVisible();
  const box = (await card.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await expect(card.getByRole('button', { name: 'Move here' })).toBeInViewport();
  const strings = page.getByRole('group', { name: /^Strings of Em/ });
  await expect(strings).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
  await context.close();
});
