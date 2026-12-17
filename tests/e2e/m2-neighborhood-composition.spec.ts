import { expect, test } from '@playwright/test';
import {
  closePhrase,
  currentChord,
  goTo,
  instrument,
  neighbors,
  openApp,
  phraseScene,
  selectNeighbor,
  sequenceStrip,
  sequenceSymbols,
  tile,
} from './helpers';

// docs/ROADMAP.md M2: ranked reachable neighbors, sequence editor, tempo and playback; save/reload
// preserves voicing order; the learner can build a four-chord phrase.

test.beforeEach(async ({ page }) => {
  await instrument(page);
});

test('constellation: previewing never commits, Move here changes the chord, Back restores it', async ({ page }) => {
  await openApp(page);
  // "Back" while there is no history, "Back to <chord>" otherwise.
  const back = page.getByRole('navigation', { name: 'Scene controls' }).getByRole('button', { name: /^Back/ });
  await expect(back).toBeDisabled();

  // Three to five reachable chords, deterministic order (no barre in the default filter).
  const bodies = neighbors(page).getByRole('button', { name: /Preview/ });
  const count = await bodies.count();
  expect(count).toBeGreaterThanOrEqual(3);
  expect(count).toBeLessThanOrEqual(5);
  await expect(tile(page, 'E')).toBeVisible();

  await tile(page, 'E').click();
  await expect(page.getByTestId('preview-card')).toBeVisible();
  await expect(currentChord(page)).toHaveText('Em'); // previewing never commits
  await page.getByTestId('preview-card').getByRole('button', { name: 'Move here' }).click();
  await expect(currentChord(page)).toHaveText('E');
  await expect(page.getByRole('img', { name: 'E chord diagram' })).toBeVisible();
  // The change from Em is described in words on the G string button: fret 1, new finger.
  await expect(page.getByRole('group', { name: /^Strings of E/ }).getByRole('button').nth(3)).toHaveAccessibleName(
    /sounds G sharp — new/,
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
  await selectNeighbor(page, 'G/B'); // passing through: only what Add keeps enters the phrase
  await selectNeighbor(page, 'G');
  await add.click(); // G
  await selectNeighbor(page, 'Dsus4');
  await add.click(); // Dsus4
  await selectNeighbor(page, 'D');
  await add.click(); // D
  // The thin ribbon shows the kept chords; tapping it opens the phrase scene (the brass phrase instrument).
  await expect(page.getByRole('button', { name: /^Your phrase:\s*Em\s*,\s*G\s*,\s*Dsus4\s*,\s*D\s*\.\s*Open$/ })).toBeVisible();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'G', 'Dsus4', 'D']);

  // Reorder: select G on the orbit, move it later, then back (focus stays on G).
  await sequenceStrip(page).getByRole('button', { name: /^G, 4 beats, position 2 of 4/ }).click();
  const editor = page.getByTestId('entry-editor');
  await editor.getByRole('button', { name: /Move later/ }).click();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'Dsus4', 'G', 'D']);
  await expect(sequenceStrip(page).getByRole('button', { name: /^G, 4 beats, position 3 of 4/ })).toBeFocused();
  await editor.getByRole('button', { name: /Move earlier/ }).click();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'G', 'Dsus4', 'D']);
  await editor.getByRole('button', { name: 'Done editing' }).click();

  // Tempo 80 → 90.
  const tempo = page.getByRole('group', { name: 'Tempo' });
  await tempo.getByRole('button', { name: 'Faster' }).click();
  await tempo.getByRole('button', { name: 'Faster' }).click();
  await expect(tempo.getByText('90 BPM')).toBeVisible();

  await page.getByRole('button', { name: 'Save phrase' }).click();
  await page.getByLabel('Name for this phrase').fill('Morning phrase');
  await page.getByRole('button', { name: 'Keep this phrase' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved “Morning phrase”' })).toBeAttached();

  await page.reload();
  await expect(currentChord(page)).toBeVisible();
  await expect(page.getByRole('button', { name: /1 saved\s*\.\s*Open$/ })).toBeVisible();
  await goTo(page, 'Library');
  const item = page.getByTestId('path-plate').filter({ has: page.getByRole('heading', { name: 'Morning phrase' }) });
  await expect(item).toBeVisible();
  await expect(item.getByRole('list', { name: 'Chords of Morning phrase' }).getByRole('listitem')).toHaveCount(4);
  await item.getByRole('button', { name: 'Open in phrase' }).click();
  // The draft may be empty after reload, so no replace confirmation is expected; accept it if shown.
  const replace = page.getByRole('group', { name: 'Replace your current phrase?' });
  if (await replace.isVisible()) await replace.getByRole('button', { name: 'Replace and open' }).click();

  await expect(phraseScene(page)).toBeVisible();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'G', 'Dsus4', 'D']);
  await expect(page.getByRole('group', { name: 'Tempo' }).getByText('90 BPM')).toBeVisible();
  await expect(page.getByRole('banner')).toContainText('Morning phrase');

  // Playback starts and Stop is always visible while it plays, and stops promptly.
  await page.getByRole('button', { name: 'Play phrase' }).click();
  const stop = page.getByTestId('phrase-stop');
  await expect(stop).toBeVisible();
  await expect(sequenceStrip(page).locator('[aria-current="step"]')).toHaveCount(1);
  await stop.click();
  await expect(page.getByRole('button', { name: 'Play phrase' })).toBeVisible({ timeout: 1000 });

  // Back returns to the Library (route history), and Explore holds the same phrase.
  await closePhrase(page);
  await expect(page.getByRole('heading', { level: 1, name: /Library/ })).toBeAttached();
  await goTo(page, 'Explore');
  await expect(page.getByRole('button', { name: /^Your phrase:\s*Em\s*,\s*G\s*,\s*Dsus4\s*,\s*D\s*\./ })).toBeVisible();
});
