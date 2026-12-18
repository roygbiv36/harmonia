import { expect, test } from '@playwright/test';
import {
  closePhrase,
  currentChord,
  goTo,
  instrument,
  neighbors,
  openApp,
  openPhrase,
  phraseScene,
  selectNeighbor,
  sequenceStrip,
  sequenceSymbols,
  songPage,
  songbook,
  tile,
  turnToPage,
} from './helpers';

// docs/ROADMAP.md M2: ranked reachable neighbors, sequence editor, tempo and playback; save/reload
// preserves voicing order; the learner can build a four-chord phrase.

test.beforeEach(async ({ page }) => {
  await instrument(page);
});

test('world: aiming never crosses, Go changes the chord and builds the bridge, B steps back', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('b'); // nowhere to step back to yet
  await expect(currentChord(page)).toHaveText('Em');

  // Three to five reachable stones, deterministic order (no barre in the default filter).
  const count = await neighbors(page).count();
  expect(count).toBeGreaterThanOrEqual(3);
  expect(count).toBeLessThanOrEqual(5);
  await expect(tile(page, 'E')).toBeVisible();

  await tile(page, 'E').click();
  await expect(page.getByTestId('aim-card')).toBeVisible();
  await expect(currentChord(page)).toHaveText('Em'); // aiming never crosses
  await page.getByTestId('aim-go').click();
  await expect(currentChord(page)).toHaveText('E');
  await expect(page.getByTestId('controller')).toHaveAttribute('data-ask', 'e-open');
  await expect(page.locator('[data-bridge="e-open~em-open"], [data-bridge="em-open~e-open"]')).toHaveAttribute('data-state', 'built');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('b');
  await expect(currentChord(page)).toHaveText('Em');
});

test('build a four-chord song, set tempo, keep it, reload, open from the songbook in the same order', async ({ page }) => {
  test.setTimeout(60_000); // four visits to the songbook's writing page, a save, a reload and the song's page
  await openApp(page);
  // Chords are added on the songbook's writing page (pause menu → Songbook): it adds the chord Lumen stands on.
  const add = async () => {
    await openPhrase(page);
    await page.locator('[data-phrase-add]').click();
    await closePhrase(page);
  };

  await add(); // Em
  await selectNeighbor(page, 'G/B'); // passing through: only what Add keeps enters the phrase
  await selectNeighbor(page, 'G');
  await add(); // G
  await selectNeighbor(page, 'Dsus4');
  await add(); // Dsus4
  await selectNeighbor(page, 'D');
  await add(); // D
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'G', 'Dsus4', 'D']);

  // Reorder: select G on the page, move it later, then back (focus stays on G).
  await sequenceStrip(page).getByRole('button', { name: /^G, 4 beats, position 2 of 4/ }).click();
  const editor = page.getByTestId('entry-editor');
  await editor.getByRole('button', { name: /Move later/ }).click();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'Dsus4', 'G', 'D']);
  await expect(sequenceStrip(page).getByRole('button', { name: /^G, 4 beats, position 3 of 4/ })).toBeFocused();
  await editor.getByRole('button', { name: /Move earlier/ }).click();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'G', 'Dsus4', 'D']);
  await editor.getByRole('button', { name: 'Done editing' }).click();

  // Tempo 80 → 90.
  const tempo = phraseScene(page).getByRole('group', { name: 'Tempo' });
  await tempo.getByRole('button', { name: 'Faster' }).click();
  await tempo.getByRole('button', { name: 'Faster' }).click();
  await expect(tempo.getByText('90 BPM')).toBeVisible();

  await phraseScene(page).getByRole('button', { name: 'Keep this song' }).click();
  await page.getByLabel('Name for this song').fill('Morning phrase');
  await page.getByRole('button', { name: 'Keep it in the songbook' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved “Morning phrase”' })).toBeAttached();
  await closePhrase(page);

  await page.reload();
  await expect(currentChord(page)).toBeVisible();
  await goTo(page, 'Library');
  const item = songPage(page, 'Morning phrase');
  await turnToPage(page, item);
  await expect(item.getByRole('list', { name: 'Chords of Morning phrase' }).getByRole('listitem')).toHaveCount(4);
  await expect(item).toContainText('4 chords · 90 BPM');

  // Playback starts in place and Stop is always visible while it plays, and stops promptly.
  await item.getByRole('button', { name: 'Play Morning phrase' }).click();
  const stop = item.getByTestId('songbook-stop');
  await expect(stop).toBeVisible();
  await expect(item.locator('[data-lit="true"]').first()).toBeVisible();
  await stop.click();
  await expect(item.getByRole('button', { name: 'Play Morning phrase' })).toBeVisible({ timeout: 1000 });

  await item.getByRole('button', { name: 'Edit this page' }).click();
  // The draft may be empty after reload, so no replace confirmation is expected; accept it if shown.
  const replace = page.getByRole('group', { name: 'Replace the song you are writing?' });
  if (await replace.isVisible()) await replace.getByRole('button', { name: 'Replace and edit' }).click();
  await expect(phraseScene(page)).toBeVisible();
  await expect(phraseScene(page).getByRole('heading', { level: 2, name: 'Editing “Morning phrase”' })).toBeVisible();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'G', 'Dsus4', 'D']);
  await expect(phraseScene(page).getByRole('group', { name: 'Tempo' }).getByText('90 BPM')).toBeVisible();
  await phraseScene(page).getByRole('button', { name: 'Play song' }).click();
  await expect(sequenceStrip(page).locator('[aria-current="step"]')).toHaveCount(1);
  await phraseScene(page).getByTestId('songbook-stop').click();

  // Closing the book returns to the world, which holds the same song.
  await closePhrase(page);
  await expect(songbook(page)).toHaveCount(0);
  await expect(currentChord(page)).toBeVisible();
  await expect.poll(() => sequenceSymbols(page)).toEqual(['Em', 'G', 'Dsus4', 'D']);
});
