import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { currentChord, goTo, menuItem, openApp, openFresh, openMenu, openNeck, openSettings, songPage, songbook, tile, turnToPage } from './helpers';

// R4 release checks (docs/CREATIVE-DIRECTION.md "R4" and "Acceptance and visual review"):
// axe clean on every scene and overlay including moderate issues, a keyboard-only flow through the core loop, and
// the whole world working offline after one visit.

/** Moderate, serious and critical axe violations (WCAG 2.x A/AA plus best practices). */
/** The songbook dialog (its scans are scoped to it). */
const BOOK = '[role="dialog"][aria-label="Lumen’s songbook"]';

async function axeViolations(page: Page, include?: string): Promise<string[]> {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']);
  if (include) builder = builder.include(include);
  const results = await builder.analyze();
  return results.violations
    .filter((v) => v.impact === 'moderate' || v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

/** Islands 3–7 open their discovery scenes from the world (G1); islands 1–2 are played in the world itself. */
const DISCOVERIES: [island: string, title: string, inWorld?: boolean][] = [
  // G2: islands 3–5 are places in the world (their island's name is the page title; there is no scene to leave).
  ['garden', 'The Color Garden', true],
  ['hearths', 'Twin Hearths', true],
  ['observatory', 'The Quiet Observatory', true],
  // G3: islands 6–7 too.
  ['stones', 'The Falling Stones', true],
  ['loom', 'The Loom', true],
];

/** Waits until the world layer's transform (the camera) holds still for a few frames. */
async function cameraSettled(page: Page): Promise<void> {
  const layer = page.getByTestId('world-layer');
  let last = '';
  await expect
    .poll(async () => {
      // Rounded, so sub-pixel easing at the very end counts as still.
      const now = await layer.evaluate((el) => (getComputedStyle(el).transform.match(/-?[\d.]+/g) ?? []).map((n) => Math.round(Number(n) * 2) / 2).join(','));
      const still = now === last;
      last = now;
      return still;
    }, { intervals: [250], timeout: 15_000 })
    .toBe(true);
}

async function openIsland(page: Page, island: string): Promise<void> {
  await page.keyboard.press('m');
  await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
  await page.locator(`button[data-island="${island}"]`).click();
}

test.describe('axe (moderate and above)', () => {
  test('the world: first run, idle, aiming, after a crossing, Where am I, the archipelago', async ({ page }) => {
    test.setTimeout(90_000); // six axe scans
    await openFresh(page);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Skip intro' }).click();
    await expect(currentChord(page)).toHaveText('Em');
    expect(await axeViolations(page)).toEqual([]);
    await tile(page, 'Em7').click();
    await expect(page.getByTestId('aim-card')).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByTestId('aim-go').click();
    await expect(currentChord(page)).toHaveText('Em7');
    expect(await axeViolations(page)).toEqual([]);
    await menuItem(page, 'Where am I');
    expect(await axeViolations(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('m');
    await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
    expect(await axeViolations(page)).toEqual([]);
  });

  test('the five discovery islands', async ({ page }) => {
    test.setTimeout(120_000);
    await openApp(page);
    for (const [island, title, inWorld] of DISCOVERIES) {
      await openIsland(page, island);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeAttached();
      // G3: the camera glides in from the map (stones overlap while it is zoomed out); scan once it has settled.
      if (inWorld) await cameraSettled(page);
      expect(await axeViolations(page), title).toEqual([]);
      if (inWorld) continue;
      await page.getByRole('banner').getByRole('button', { name: 'Back to the world' }).click();
      await expect(page.getByTestId('game-world')).toBeVisible();
    }
  });

  test('the songbook (title, the page being written, learned shapes, keep a copy) and Settings', async ({ page }) => {
    test.setTimeout(90_000); // five axe scans and page turns
    await openApp(page);
    await goTo(page, 'Library');
    expect(await axeViolations(page, BOOK)).toEqual([]);
    await goTo(page, 'Phrase');
    expect(await axeViolations(page, BOOK)).toEqual([]);
    await turnToPage(page, songbook(page).getByTestId('shapes-page'));
    expect(await axeViolations(page, BOOK)).toEqual([]);
    await turnToPage(page, songbook(page).getByTestId('copy-page'));
    expect(await axeViolations(page, BOOK)).toEqual([]);
    await openSettings(page);
    expect(await axeViolations(page)).toEqual([]);
  });

  test('Practice overlay', async ({ page }) => {
    await openApp(page);
    await menuItem(page, 'Practice Em');
    await expect(page.getByRole('dialog', { name: 'Practice Em' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });

  test('the pause menu', async ({ page }) => {
    await openApp(page);
    const menu = await openMenu(page);
    await menu.getByRole('button', { name: /^Listening:/ }).click();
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

test('keyboard only: Em → Em7 aim and cross, a discovery, saving a phrase, the library', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Keyboard-only flow is verified on the desktop project.');
  await openFresh(page);
  await page.getByRole('button', { name: 'Skip intro' }).focus();
  await page.keyboard.press('Enter');
  await expect(currentChord(page)).toHaveText('Em');

  // Aim at Em7 (Tab to its stone), cancel with Escape: focus stays on the stone.
  const em7 = tile(page, 'Em7');
  await tabTo(page, em7);
  await expectVisibleFocus(page);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('aim-card')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('aim-card')).toHaveCount(0);
  await expect(em7).toBeFocused();

  // Aim again and cross with the aim card's Go.
  await page.keyboard.press('Enter');
  const go = page.getByTestId('aim-card').getByRole('button', { name: 'Go' });
  await tabTo(page, go);
  await page.keyboard.press('Enter');
  await expect(currentChord(page)).toHaveText('Em7');

  // The strings on screen (the controller's toggle) are one Tab stop; arrows move between them.
  await tabTo(page, page.getByTestId('neck-toggle'));
  await page.keyboard.press('Enter');
  const strings = page.getByRole('group', { name: /^Strings of Em7/ }).getByRole('button');
  await tabTo(page, strings.first());
  await page.keyboard.press('ArrowRight');
  await expect(strings.nth(1)).toBeFocused();

  // The pause menu (its corner glyph) → Songbook: turn to the page being written (Page Down), add Em7 and keep it.
  const menuGlyph = page.getByRole('button', { name: 'Menu', exact: true });
  const paused = page.getByRole('dialog', { name: 'Paused' });
  const book = songbook(page);
  await tabTo(page, menuGlyph, 80, true);
  await page.keyboard.press('Enter');
  await tabTo(page, paused.getByRole('button', { name: 'Songbook', exact: true }), 30);
  await page.keyboard.press('Enter');
  await expect(book).toBeFocused();
  const draftPage = page.getByTestId('draft-page');
  for (let i = 0; i < 10 && !(await draftPage.isVisible()); i += 1) await page.keyboard.press('PageDown');
  await expect(draftPage).toBeVisible();
  await tabTo(page, page.locator('[data-phrase-add]'));
  await page.keyboard.press('Enter');
  const save = draftPage.getByRole('button', { name: 'Keep this song' });
  await tabTo(page, save);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Name for this song')).toBeFocused();
  await page.keyboard.type('Evening');
  const keep = page.getByRole('button', { name: 'Keep it in the songbook' });
  await tabTo(page, keep);
  await page.keyboard.press('Enter');
  await expect(draftPage.getByRole('button', { name: 'Save changes' })).toBeFocused();
  await page.keyboard.press('Escape'); // closes the book
  await expect(book).toHaveCount(0);
  await expect(page.getByTestId('game-world')).toBeVisible();

  // The archipelago map by keyboard (the pause menu's Map) → a discovery, and back to the world.
  await tabTo(page, menuGlyph, 80, true);
  await page.keyboard.press('Enter');
  await tabTo(page, paused.getByRole('button', { name: 'Map', exact: true }), 30);
  await page.keyboard.press('Enter');
  const garden = page.locator('button[data-island="garden"]');
  await tabTo(page, garden, 120);
  await page.keyboard.press('Enter');
  // G2: the Color Garden is a place in the world: Lumen walks there (no scene to leave).
  await expect(page.getByRole('heading', { level: 1, name: 'The Color Garden' })).toBeAttached();
  await expect(page.getByTestId('game-world')).toBeVisible();

  // The songbook keeps the song on its own page (arrow keys turn to it).
  await tabTo(page, menuGlyph, 80, true);
  await page.keyboard.press('Enter');
  await tabTo(page, paused.getByRole('button', { name: 'Songbook', exact: true }), 30);
  await page.keyboard.press('Enter');
  await expect(book).toBeFocused();
  // On a phone the song is the next page; on a two-page spread it faces the title page already.
  if (!(await songPage(page, 'Evening').isVisible())) await page.keyboard.press('ArrowRight');
  await expect(songPage(page, 'Evening')).toBeVisible();
});

test('offline after one visit: the world, the art kit, an island and the songbook all load', async ({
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
  // G4: the world's static art is drawn from standalone symbol files (public/art/sym), precached like the rest.
  expect(expected.some((u) => /art\/sym\/land-hub\.svg$/.test(u))).toBe(true);
  expect(expected.some((u) => /art\/game-kit\.svg$/.test(u))).toBe(true);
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
  expect(await page.evaluate(async () => (await fetch('art/game-kit.svg')).ok && (await fetch('art/sym/land-hub.svg')).ok)).toBe(true);
  // G3: the Falling Stones is a place in the world; its island art is served from the precache.
  await openIsland(page, 'stones');
  await expect(page.getByRole('heading', { level: 1, name: 'The Falling Stones' })).toBeAttached();
  const artOk = await page.evaluate(async () => (await fetch('art/isl-stones.svg')).ok && (await fetch('art/isl-loom.svg')).ok);
  expect(artOk).toBe(true);
  await goTo(page, 'Phrase');
  await expect(page.getByTestId('draft-page')).toBeVisible();
  expect(await page.evaluate(async () => (await fetch('art/songbook-leather.svg')).ok)).toBe(true);
  await goTo(page, 'Library');
  await expect(songbook(page).getByTestId('songbook-title')).toBeVisible();
  await context.setOffline(false);
});

test('the world at 320 × 568: the title, the aim card and the strings fit without scrolling or horizontal overflow', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await openFresh(page);
  // First run: the title screen and its choices fit.
  for (const name of ['Tap anywhere, then pick up your guitar', 'Play on screen instead', 'Skip intro']) {
    await expect(page.getByRole('button', { name })).toBeInViewport();
  }
  await openApp(page);
  await tile(page, 'Em7').click();
  const card = page.getByTestId('aim-card');
  await expect(card).toBeVisible();
  const box = (await card.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await expect(card.getByRole('button', { name: 'Go' })).toBeInViewport();
  await expect(page.getByTestId('aim-go')).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeInViewport();
  await card.getByRole('button', { name: 'Cancel aim' }).click();
  await openNeck(page);
  const strings = page.getByRole('group', { name: /^Strings of Em/ });
  await expect(strings).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
  // Every control in the world, the controller and the strings on screen is at least 44 px.
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="game-world"] button')]
      .filter((b) => (b as HTMLElement).offsetParent !== null)
      .map((b) => ({ r: b.getBoundingClientRect(), n: b.getAttribute('aria-label') ?? b.textContent }))
      .filter(({ r }) => r.width > 0 && (r.width < 43.5 || r.height < 43.5))
      .map(({ n, r }) => `${n} ${Math.round(r.width)}×${Math.round(r.height)}`),
  );
  expect(small).toEqual([]);
  await context.close();
});
