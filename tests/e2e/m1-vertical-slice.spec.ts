import { expect, test } from '@playwright/test';
import {
  announcements,
  currentChord,
  enableSound,
  expectSourceStarts,
  instrument,
  openApp,
  openFresh,
  playButton,
  probe,
  recordAnnouncements,
  selectNeighbor,
  stopControl,
  tile,
} from './helpers';

// docs/ROADMAP.md M1: a fresh mobile session can hear Em and compare Dsus2/D/Dsus4; the instrument matches the
// pitches; mute/stop work; no permission prompt on startup. R2: Explore is one illustrated scene; the first touch
// on a string turns sound on and plays, inside that gesture.

test.beforeEach(async ({ page }) => {
  await instrument(page);
});

/** The six string buttons of the instrument, in reading order. */
function strings(page: import('@playwright/test').Page) {
  return page.getByRole('group', { name: /^Strings of / }).getByRole('button');
}

test('fresh session: no mic, no AudioContext, the instrument describes Em string by string', async ({ page }) => {
  await openFresh(page);
  // Give any stray startup work a moment to run.
  await page.waitForTimeout(500);
  const p = await probe(page);
  expect(p.getUserMedia).toBe(0);
  expect(p.audioContexts).toBe(0);
  expect(p.sourceStarts).toBe(0);

  // No modal on startup; the quiet invitation instead.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('storyboard')).toContainText('Strum your guitar');
  await expect(page.getByRole('button', { name: 'Play on screen instead' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Em chord diagram' })).toBeVisible();

  await expect(strings(page)).toHaveCount(6);
  const names = await strings(page).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  expect(names.map((t) => /sounds ([A-G](?: sharp| flat)?)/.exec(t)?.[1])).toEqual(['E', 'B', 'E', 'G', 'B', 'E']);
  expect(names[0]).toBe('Play string 6, low E: open, sounds E');
  expect(names[1]).toBe('Play string 5, A: fret 2, middle finger (2), sounds B');
  expect(names[2]).toBe('Play string 4, D: fret 2, ring finger (3), sounds E');
});

test('first sound in one tap: touching a string enables sound and plays it', async ({ page }) => {
  await openFresh(page);
  expect((await probe(page)).audioContexts).toBe(0);
  await strings(page).nth(1).click(); // tap 1: the A string
  await expectSourceStarts(page, 1);
  const p = await probe(page);
  expect(p.audioContexts).toBe(1);
  expect(p.getUserMedia).toBe(0);
  await expect(page.getByRole('button', { name: 'Enable sound' })).toHaveCount(0);
  // The storyboard answers: the first change is offered.
  await expect(page.getByTestId('storyboard')).toContainText('Change one finger. Hear what happens.');
  await expect(tile(page, 'Em7')).toBeVisible();
});

test('first strum in one tap: Play enables sound and strums six notes', async ({ page }) => {
  await openApp(page);
  await recordAnnouncements(page);
  await playButton(page).click(); // tap 1
  await expectSourceStarts(page, 6);
  await expect.poll(() => announcements(page)).toContain('Playing Em');
  expect((await probe(page)).audioContexts).toBe(1);
  expect((await probe(page)).getUserMedia).toBe(0);
});

test('preview Em → Em7 and commit with Move here; Cancel and Back', async ({ page }) => {
  await openApp(page);
  await tile(page, 'Em7').click();
  const card = page.getByTestId('preview-card');
  await expect(card).toHaveAccessibleName('Preview of Em7');
  await expect(card).toContainText('Em7');
  await expect(card).toContainText('1 finger moves · keeps E, G, B');
  // Destination markers on the instrument: finger 3 departs, D string opens; finger 2 stays anchored.
  const neck = page.getByTestId('instrument');
  await expect(neck.locator('[data-dot="departing"][data-finger="3"]')).toHaveCount(1);
  await expect(neck.locator('[data-dot="anchored"][data-finger="2"]')).toHaveCount(1);
  await expect(neck.locator('[data-mark][data-next="open"]')).toHaveCount(1);
  await expect(currentChord(page)).toHaveText('Em');

  await card.getByRole('button', { name: 'Cancel preview' }).click();
  await expect(card).toHaveCount(0);
  await expect(currentChord(page)).toHaveText('Em');

  await selectNeighbor(page, 'Em7');
  await expect(page.getByTestId('transition-dock')).toContainText('From Em: 1 finger moved');
  await page.getByRole('button', { name: 'Back to Em' }).click();
  await expect(currentChord(page)).toHaveText('Em');
});

test('compare Dsus2 / D / Dsus4 is reachable and audible; Stop and mute work', async ({ page }) => {
  await openApp(page);
  await enableSound(page);

  // Em → G/B → G → Dsus4 through the constellation (G is no longer among Em's five nearest since Em7 joined
  // the catalog; G/B is one move away).
  await selectNeighbor(page, 'G/B');
  await selectNeighbor(page, 'G');
  await selectNeighbor(page, 'Dsus4');
  await expect(tile(page, 'Dsus2')).toBeVisible();
  await expect(tile(page, 'D')).toBeVisible();

  // While something plays, the dock's Play turns into Stop (no floating bar over the instrument).
  const stop = stopControl(page);

  // Compare Dsus4 with Dsus2 (A then B).
  await tile(page, 'Dsus2').click();
  let before = (await probe(page)).sourceStarts;
  await page.getByRole('button', { name: 'Compare with Dsus2' }).click();
  await expectSourceStarts(page, before + 8);
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(stop).toHaveCount(0);

  // Compare Dsus4 with D.
  await tile(page, 'D').click();
  before = (await probe(page)).sourceStarts;
  await page.getByRole('button', { name: 'Compare with D', exact: true }).click();
  await expectSourceStarts(page, before + 8);
  await stop.click();
  await expect(stop).toHaveCount(0);

  // D itself and the Dsus2 ↔ D comparison from D.
  await page.getByTestId('preview-card').getByRole('button', { name: 'Move here' }).click();
  await expect(currentChord(page)).toHaveText('D');
  await expect(page.getByRole('img', { name: 'D chord diagram' })).toBeVisible();
  await tile(page, 'Dsus2').click();
  before = (await probe(page)).sourceStarts;
  await page.getByRole('button', { name: 'Compare with Dsus2' }).click();
  await expectSourceStarts(page, before + 8);
  await stop.click();
  await expect(stop).toHaveCount(0);

  // Ambiguity is shown, not hidden.
  await page.getByTestId('preview-card').getByRole('button', { name: 'Move here' }).click();
  await expect(currentChord(page)).toHaveText('Dsus2');
  await expect(page.getByText('Also heard as Asus4/D')).toBeVisible();

  // Mute in Settings: Play schedules no notes.
  await page.getByRole('button', { name: 'Settings' }).click();
  const sheet = page.getByRole('dialog', { name: 'Settings' });
  await sheet.getByRole('checkbox', { name: 'Mute sound' }).check();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
  before = (await probe(page)).sourceStarts;
  await playButton(page).click();
  await strings(page).nth(3).click();
  await page.waitForTimeout(600);
  expect((await probe(page)).sourceStarts).toBe(before);
  await expect(currentChord(page)).toHaveText('Dsus2');
});
