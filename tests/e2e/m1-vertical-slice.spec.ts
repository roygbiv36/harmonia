import { expect, test } from '@playwright/test';
import {
  currentChord,
  enableSound,
  expectSourceStarts,
  instrument,
  openApp,
  playbackBar,
  probe,
  selectNeighbor,
  tile,
} from './helpers';

// docs/ROADMAP.md M1: a fresh mobile session can hear Em and compare Dsus2/D/Dsus4; the diagram
// matches the pitches; mute/stop work; no permission prompt on startup.

test.beforeEach(async ({ page }) => {
  await instrument(page);
});

test('fresh session: no mic, no AudioContext, Em described string by string', async ({ page }) => {
  await openApp(page);
  // Give any stray startup work a moment to run.
  await page.waitForTimeout(500);
  const p = await probe(page);
  expect(p.getUserMedia).toBe(0);
  expect(p.audioContexts).toBe(0);
  expect(p.sourceStarts).toBe(0);

  // No modal on startup.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Em chord diagram' })).toBeVisible();

  const items = page.getByRole('list', { name: 'Em, string by string, low E first' }).getByRole('listitem');
  await expect(items).toHaveCount(6);
  const texts = await items.allTextContents();
  expect(texts.map((t) => /sounds ([A-G](?: sharp| flat)?)/.exec(t)?.[1])).toEqual(['E', 'B', 'E', 'G', 'B', 'E']);
  expect(texts[0]).toBe('String 6, low E: open, sounds E');
  expect(texts[1]).toBe('String 5, A: fret 2, middle finger (2), sounds B');
  expect(texts[2]).toBe('String 4, D: fret 2, ring finger (3), sounds E');
});

test('first sound in two taps: Enable sound → Play', async ({ page }) => {
  await openApp(page);
  const play = page.getByRole('group', { name: 'Chord controls' }).getByRole('button', { name: 'Play', exact: true });

  // Play while locked makes no sound and creates no context.
  await play.click();
  expect((await probe(page)).audioContexts).toBe(0);

  await enableSound(page); // tap 1
  const afterUnlock = await probe(page);
  expect(afterUnlock.audioContexts).toBe(1);
  expect(afterUnlock.resumes + afterUnlock.audioContexts).toBeGreaterThan(0);

  await play.click(); // tap 2
  // A strum is six notes.
  await expectSourceStarts(page, afterUnlock.sourceStarts + 6);
  await expect(page.getByRole('status').filter({ hasText: /Playing Em/ })).toBeAttached();
  expect((await probe(page)).getUserMedia).toBe(0);
});

test('compare Dsus2 / D / Dsus4 is reachable and audible; Stop and mute work', async ({ page }) => {
  await openApp(page);
  await enableSound(page);

  // Em → G → Dsus4 through the neighbor tiles.
  await selectNeighbor(page, 'G');
  await selectNeighbor(page, 'Dsus4');
  await expect(tile(page, 'Dsus2')).toBeVisible();
  await expect(tile(page, 'D')).toBeVisible();

  const controls = page.getByRole('group', { name: 'Chord controls' });
  // Stop lives in the always-visible playback bar (shown only while something plays).
  const stop = playbackBar(page).getByRole('button', { name: 'Stop', exact: true });

  // Compare Dsus4 with Dsus2 (A then B: 12 notes).
  let before = (await probe(page)).sourceStarts;
  await page.getByRole('button', { name: 'Compare with Dsus2' }).click();
  await expectSourceStarts(page, before + 8);
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(stop).toHaveCount(0);

  // Compare Dsus4 with D.
  before = (await probe(page)).sourceStarts;
  await page.getByRole('button', { name: 'Compare with D', exact: true }).click();
  await expectSourceStarts(page, before + 8);
  await stop.click();
  await expect(stop).toHaveCount(0);

  // D itself and the Dsus2 ↔ D comparison from D.
  await selectNeighbor(page, 'D');
  await expect(page.getByRole('img', { name: 'D chord diagram' })).toBeVisible();
  await expect(tile(page, 'Dsus2')).toBeVisible();
  before = (await probe(page)).sourceStarts;
  await page.getByRole('button', { name: 'Compare with Dsus2' }).click();
  await expectSourceStarts(page, before + 8);
  await stop.click();
  await expect(stop).toHaveCount(0);

  // Ambiguity is shown, not hidden.
  await selectNeighbor(page, 'Dsus2');
  await expect(page.getByText('Also heard as Asus4/D')).toBeVisible();

  // Mute in Settings: Play schedules no notes.
  await page.getByRole('button', { name: 'Settings' }).click();
  const sheet = page.getByRole('dialog', { name: 'Settings' });
  await sheet.getByRole('checkbox', { name: 'Mute sound' }).check();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
  before = (await probe(page)).sourceStarts;
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Compare with D', exact: true }).click();
  await page.waitForTimeout(600);
  expect((await probe(page)).sourceStarts).toBe(before);
  await expect(currentChord(page)).toHaveText('Dsus2');
});
