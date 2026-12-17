import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { goTo, instrument, openApp, openFresh, openPhrase, playButton, selectNeighbor, tile } from './helpers';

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

test.describe('axe-core', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('Explore scene (idle, map, previewing, after a change, legend)', async ({ page }) => {
    expect(await seriousViolations(page)).toEqual([]);
    // The map menu drops over the landscape: checked while the scene is idle (a later discovery notice shifts the
    // bodies under the open menu, which axe would report as obscured targets of a transient popover).
    await page.getByRole('banner').getByRole('button', { name: 'Map' }).click();
    expect(await seriousViolations(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Add to sequence' }).click();
    await tile(page, 'Em7').click();
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Cancel preview' }).click();
    await selectNeighbor(page, 'E');
    await page.getByRole('button', { name: 'Add to sequence' }).click();
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Legend' }).click();
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Legend' }).click();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test('Phrase scene (orbit, entry editor, save form, empty orbit)', async ({ page }) => {
    await page.getByRole('button', { name: 'Add to sequence' }).click();
    await selectNeighbor(page, 'E');
    await page.getByRole('button', { name: 'Add to sequence' }).click();
    await openPhrase(page);
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole('list', { name: 'Phrase chords' }).getByRole('button').first().click();
    await expect(page.getByTestId('entry-editor')).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Save phrase' }).click();
    await expect(page.getByLabel('Name for this phrase')).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'New phrase' }).click();
    await page.getByRole('button', { name: 'Start new' }).click();
    await expect(page.getByTestId('phrase-empty')).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });


  test('Journey and a discovery', async ({ page }) => {
    await goTo(page, 'Journey');
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Open: One finger changes everything' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'One finger changes everything' })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test('Library (empty and with a phrase)', async ({ page }) => {
    await goTo(page, 'Library');
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Back to Explore' }).click();
    await page.getByRole('button', { name: 'Add to sequence' }).click();
    await openPhrase(page);
    await page.getByRole('button', { name: 'Save phrase' }).click();
    await page.getByRole('button', { name: 'Keep this phrase' }).click();
    await goTo(page, 'Library');
    await expect(page.getByTestId('path-plate')).toHaveCount(1);
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByTestId('path-plate').getByText('Play from shapes').click();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test('Settings overlay', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test('Practice overlays (chord, transition, note practice)', async ({ page }) => {
    await page.getByRole('button', { name: 'Practice', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Practice Em' });
    await expect(sheet).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await sheet.getByRole('button', { name: 'Skip' }).click();
    await sheet.getByRole('button', { name: 'I’m ready' }).click();
    await expect(sheet.getByRole('button', { name: 'Got it' })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await sheet.getByRole('button', { name: 'Close' }).click();

    await selectNeighbor(page, 'E');
    await page.getByRole('button', { name: 'Practice Em to E' }).click();
    const transition = page.getByRole('dialog', { name: 'Practice Em to E' });
    await expect(transition).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await transition.getByRole('button', { name: 'Close' }).click();

    await page.getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('checkbox', { name: 'Use the microphone for single-note practice' }).check();
    await settings.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('banner').getByRole('button', { name: 'Map' }).click();
    await page.getByRole('button', { name: 'Note practice (experimental)' }).click();
    await expect(page.getByRole('dialog', { name: 'Note practice (experimental)' })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
});

test('axe-core: first-run storyboard (Touch a string, then the first change offered)', async ({ page }) => {
  await openFresh(page);
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByRole('group', { name: /^Strings of Em/ }).getByRole('button').first().click();
  await expect(page.getByTestId('storyboard')).toContainText('Change one finger');
  expect(await seriousViolations(page)).toEqual([]);
});

test('manual practice path: self-report is recorded and shown in the Library', async ({ page }) => {
  await instrument(page);
  await openApp(page);
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Practice Em' });
  await sheet.getByRole('button', { name: 'Skip' }).click();
  await sheet.getByRole('button', { name: 'I’m ready' }).click();
  await sheet.getByRole('button', { name: 'Try again' }).click();
  await sheet.getByRole('button', { name: 'Got it' }).click();
  await expect(sheet.getByText(/This is your own report — Harmonia does not listen to chords/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await goTo(page, 'Library');
  await expect(page.getByRole('list', { name: 'Comfortable shapes' }).getByRole('button', { name: 'Practise Em' })).toBeVisible();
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
  await goTo(page, 'Journey');
  await goTo(page, 'Library');
  await goTo(page, 'Phrase');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.waitForTimeout(500);
  expect(foreign).toEqual([]);
});
