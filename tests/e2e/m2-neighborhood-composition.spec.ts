import { expect, test } from '@playwright/test';
import { currentChord, goTo, instrument, openApp, selectNeighbor, sequenceStrip, sequenceSymbols, tile } from './helpers';

// docs/ROADMAP.md M2: ranked reachable neighbors, sequence editor, tempo and playback; save/reload
// preserves voicing order; the learner can build a four-chord phrase.

test.beforeEach(async ({ page }) => {
  await instrument(page);
});

test('neighbor tiles: selecting changes the chord, Back restores it', async ({ page }) => {
  await openApp(page);
  // Icon button: "Back" while there is no history, "Back to <chord>" otherwise.
  const back = page.getByRole('group', { name: 'Chord controls' }).getByRole('button', { name: /^Back/ });
  await expect(back).toBeDisabled();

  // Three to five suggestions, deterministic order (no barre in the default filter).
  const tiles = page.getByRole('region', { name: 'Nearby chords' }).locator('button[data-neighbor-select]');
  const count = await tiles.count();
  expect(count).toBeGreaterThanOrEqual(3);
  expect(count).toBeLessThanOrEqual(5);
  await expect(tile(page, 'E')).toBeVisible();

  await selectNeighbor(page, 'E');
  await expect(page.getByRole('img', { name: 'E chord diagram' })).toBeVisible();
  // The change from Em is described in words: G string, fret 1, new finger.
  await expect(page.getByRole('list', { name: /^E, string by string/ }).getByRole('listitem').nth(3)).toContainText(
    'sounds G sharp — new',
  );
  await expect(back).toBeEnabled();
  await expect(back).toHaveAccessibleName('Back to Em');
  await back.click();
  await expect(currentChord(page)).toHaveText('Em');
  await expect(back).toBeDisabled();
});

test('build a four-chord phrase, set tempo, save, reload, open from Library in the same order', async ({ page }) => {
  await openApp(page);
  const add = page.getByRole('button', { name: 'Add to sequence' });

  await add.click(); // Em
  await selectNeighbor(page, 'G');
  await add.click(); // G
  await selectNeighbor(page, 'Dsus4');
  await add.click(); // Dsus4
  await selectNeighbor(page, 'D');
  await add.click(); // D
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'G', 'Dsus4', 'D']);

  // Reorder with the entry menu: move G later, then back.
  await sequenceStrip(page).getByRole('button', { name: 'More options for G, position 2' }).click();
  await page.getByRole('menuitem', { name: 'Move later' }).click();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'Dsus4', 'G', 'D']);
  await sequenceStrip(page).getByRole('button', { name: 'More options for G, position 3' }).click();
  await page.getByRole('menuitem', { name: 'Move earlier' }).click();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'G', 'Dsus4', 'D']);

  // Tempo 80 → 90.
  const tempo = page.getByRole('group', { name: 'Tempo' });
  await tempo.getByRole('button', { name: 'Faster' }).click();
  await tempo.getByRole('button', { name: 'Faster' }).click();
  await expect(tempo.getByText('90 BPM')).toBeVisible();

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByLabel('Name for this sequence').fill('Morning phrase');
  await page.getByRole('button', { name: 'Save sequence' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved “Morning phrase”' })).toBeAttached();

  await page.reload();
  await expect(currentChord(page)).toBeVisible();
  await goTo(page, 'Library');
  const item = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Morning phrase' }) });
  await expect(item).toBeVisible();
  await item.getByRole('button', { name: /^Open in Explore/ }).click();
  // The draft may be empty after reload, so no replace confirmation is expected; accept it if shown.
  const replace = page.getByRole('group', { name: 'Replace your current sequence?' });
  if (await replace.isVisible()) await replace.getByRole('button', { name: 'Replace and open' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Explore' })).toBeAttached();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'G', 'Dsus4', 'D']);
  await expect(page.getByRole('group', { name: 'Tempo' }).getByText('90 BPM')).toBeVisible();
  await expect(page.getByText('Editing “Morning phrase”')).toBeVisible();

  // Playback starts and stops promptly.
  await page.getByRole('button', { name: 'Enable sound' }).click();
  await page.getByRole('button', { name: 'Play all' }).click();
  const stop = page.getByRole('button', { name: 'Stop sequence' });
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(page.getByRole('button', { name: 'Play all' })).toBeVisible({ timeout: 1000 });
});
