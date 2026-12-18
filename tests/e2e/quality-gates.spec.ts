import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { addToPhrase, goTo, instrument, menuItem, openApp, openFresh, openMenu, openPhrase, openSettings, playButton, selectNeighbor, songbook, tile, turnToPage } from './helpers';

// docs/ROADMAP.md release gates: no critical accessibility bugs; no unexpected network or mic access.

/** Serious and critical axe violations (WCAG 2.x A/AA rules plus best practices). */
async function seriousViolations(page: Page, include?: string): Promise<string[]> {
  // Let opening transitions (sheet fade/slide) finish so contrast is measured on the final colours.
  // Ambient loops (lantern flicker, sky drift, destination pulse) never finish and are ignored.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']);
  if (include) builder = builder.include(include);
  const results = await builder.analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

/** The songbook dialog (scans are scoped to it: the world behind is covered by its own tests). */
const BOOK = '[role="dialog"][aria-label="Lumen’s songbook"]';

test.describe('axe-core', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('the game world (idle, pause menu, aiming, after a crossing, strings on screen, Where am I, archipelago map)', async ({ page }) => {
    test.setTimeout(90_000); // seven axe scans
    expect(await seriousViolations(page)).toEqual([]);
    // The pause menu, with its listening section open.
    const menu = await openMenu(page);
    await menu.getByRole('button', { name: /^Listening:/ }).click();
    expect(await seriousViolations(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await tile(page, 'Em7').click();
    await expect(page.getByTestId('aim-card')).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Cancel aim' }).click();
    await selectNeighbor(page, 'E');
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByTestId('neck-toggle').click();
    await expect(page.getByTestId('game-world')).toHaveAttribute('data-neck', 'open');
    expect(await seriousViolations(page)).toEqual([]);
    await menuItem(page, 'Where am I');
    await expect(page.getByTestId('where-panel')).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('m');
    await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
    expect(await seriousViolations(page)).toEqual([]);
  });

  test('Songbook: the page being written (tablets, entry editor, keep form, empty page)', async ({ page }) => {
    test.setTimeout(90_000); // two trips into the book, then four axe scans
    await addToPhrase(page);
    await selectNeighbor(page, 'E');
    await addToPhrase(page);
    const draft = await openPhrase(page);
    expect(await seriousViolations(page, BOOK)).toEqual([]);
    await page.getByRole('list', { name: 'Song chords' }).getByRole('button').first().click();
    await expect(page.getByTestId('entry-editor')).toBeVisible();
    expect(await seriousViolations(page, BOOK)).toEqual([]);
    await draft.getByRole('button', { name: 'Keep this song' }).click();
    await expect(page.getByLabel('Name for this song')).toBeVisible();
    expect(await seriousViolations(page, BOOK)).toEqual([]);
    await page.keyboard.press('Escape');
    await draft.getByRole('button', { name: 'New song' }).click();
    await page.getByRole('button', { name: 'Start new' }).click();
    await expect(page.getByTestId('draft-empty')).toBeVisible();
    expect(await seriousViolations(page, BOOK)).toEqual([]);
  });

  test('an island opened from the archipelago (G2: the Color Garden, in the world)', async ({ page }) => {
    await page.keyboard.press('m');
    await page.locator('button[data-island="garden"]').click();
    await expect(page.getByRole('heading', { level: 1, name: 'The Color Garden' })).toBeAttached();
    await expect(page.locator('[data-mechanisms="garden"]')).toBeAttached();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test('Songbook (empty, with a song, play-along, learned shapes, keep a copy)', async ({ page }) => {
    test.setTimeout(90_000); // seven axe scans and page turns
    await goTo(page, 'Library');
    expect(await seriousViolations(page, BOOK)).toEqual([]);
    const draft = await openPhrase(page);
    await page.locator('[data-phrase-add]').click();
    await page.locator('[data-phrase-add]').click(); // two chords, so play-along has a change to follow
    await draft.getByRole('button', { name: 'Keep this song' }).click();
    await page.getByRole('button', { name: 'Keep it in the songbook' }).click();
    await expect(draft.getByRole('button', { name: 'Save changes' })).toBeVisible();
    await goTo(page, 'Library');
    const song = songbook(page).getByTestId('song-page').first();
    await turnToPage(page, song);
    expect(await seriousViolations(page, BOOK)).toEqual([]);
    await song.getByText('Play from shapes').click();
    expect(await seriousViolations(page, BOOK)).toEqual([]);
    await song.getByRole('button', { name: 'Play along' }).click();
    await expect(song.getByTestId('stone-path')).toBeVisible();
    expect(await seriousViolations(page, BOOK)).toEqual([]);
    await turnToPage(page, songbook(page).getByTestId('shapes-page'));
    expect(await seriousViolations(page, BOOK)).toEqual([]);
    await turnToPage(page, songbook(page).getByTestId('copy-page'));
    expect(await seriousViolations(page, BOOK)).toEqual([]);
  });

  test('Settings overlay', async ({ page }) => {
    await openSettings(page);
    expect(await seriousViolations(page)).toEqual([]);
  });

  test('Practice overlays (chord, transition, note practice)', async ({ page }) => {
    await menuItem(page, 'Practice Em');
    const sheet = page.getByRole('dialog', { name: 'Practice Em' });
    await expect(sheet).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await sheet.getByRole('button', { name: 'Skip' }).click();
    await sheet.getByRole('button', { name: 'I’m ready' }).click();
    await expect(sheet.getByRole('button', { name: 'Got it' })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await sheet.getByRole('button', { name: 'Close' }).click();

    await tile(page, 'E').click();
    await menuItem(page, 'Practice Em to E');
    const transition = page.getByRole('dialog', { name: 'Practice Em to E' });
    await expect(transition).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await transition.getByRole('button', { name: 'Close' }).click();

    const settings = await openSettings(page);
    await settings.getByRole('checkbox', { name: 'Use the microphone for single-note practice' }).check();
    await settings.getByRole('button', { name: 'Close' }).click();
    await menuItem(page, 'Note practice (experimental)');
    await expect(page.getByRole('dialog', { name: 'Note practice (experimental)' })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
});

test('axe-core: the first run at the Listening Arch (title screen, runes lit, the first bridge offered)', async ({ page }) => {
  await openFresh(page);
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Play on screen instead' }).click();
  await playButton(page).click();
  await expect(page.getByTestId('world-invitation')).toContainText('Tap the Em stone');
  expect(await seriousViolations(page)).toEqual([]);
});

test('manual practice path: self-report is recorded and shown in the songbook’s learned shapes', async ({ page }) => {
  await instrument(page);
  await openApp(page);
  await menuItem(page, 'Practice Em');
  const sheet = page.getByRole('dialog', { name: 'Practice Em' });
  await sheet.getByRole('button', { name: 'Skip' }).click();
  await sheet.getByRole('button', { name: 'I’m ready' }).click();
  await sheet.getByRole('button', { name: 'Try again' }).click();
  await sheet.getByRole('button', { name: 'Got it' }).click();
  await expect(sheet.getByText(/This is your own report, not something Harmonia heard/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await goTo(page, 'Library');
  await turnToPage(page, songbook(page).getByTestId('shapes-page'));
  await expect(page.getByRole('list', { name: 'Comfortable shapes' }).getByRole('button', { name: 'Practice Em' })).toBeVisible();
  // The mic is never touched on the chord path.
  expect(await page.evaluate(() => (window as unknown as { __probe: { getUserMedia: number } }).__probe.getUserMedia)).toBe(0);
});

test('no requests leave the app origin', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const foreign: string[] = [];
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    if (new URL(url).origin !== origin) foreign.push(url);
  });
  await openApp(page);
  await playButton(page).click();
  await selectNeighbor(page, 'E');
  await page.keyboard.press('m');
  // G3: every island is a place in the world now (no discovery scene to leave): visit the Falling Stones.
  await page.locator('button[data-island="stones"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'The Falling Stones' })).toBeAttached();
  await goTo(page, 'Library');
  await goTo(page, 'Phrase');
  await openSettings(page);
  await page.waitForTimeout(500);
  expect(foreign).toEqual([]);
});
