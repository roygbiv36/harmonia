import { expect, test } from '@playwright/test';
import {
  closePhrase,
  announcements,
  currentChord,
  enableSound,
  expectSourceStarts,
  instrument,
  openApp,
  openFresh,
  openPhrase,
  openSettings,
  playButton,
  probe,
  recordAnnouncements,
  selectNeighbor,
  stopControl,
  tile,
} from './helpers';

// docs/ROADMAP.md M1: a fresh mobile session can hear Em and compare Dsus2/D/Dsus4; the instrument matches the
// pitches; mute/stop work; no permission prompt on startup. G1: the game world is home; the first touch on a string
// turns sound on and plays, inside that gesture.

test.beforeEach(async ({ page }) => {
  await instrument(page);
});

/** The six string buttons of the instrument, in reading order. */
function strings(page: import('@playwright/test').Page) {
  return page.getByRole('group', { name: /^Strings of / }).getByRole('button');
}

/** Opens the strings on screen (the world shows a compact controller until asked). */
async function openNeck(page: import('@playwright/test').Page): Promise<void> {
  const world = page.getByTestId('game-world');
  if ((await world.getAttribute('data-neck')) !== 'open') await page.getByTestId('neck-toggle').click();
  await expect(world).toHaveAttribute('data-neck', 'open');
}

test('fresh session: no mic, no AudioContext, the instrument describes the open strings, then Em string by string', async ({ page }) => {
  await openFresh(page);
  // Give any stray startup work a moment to run.
  await page.waitForTimeout(500);
  const p = await probe(page);
  expect(p.getUserMedia).toBe(0);
  expect(p.audioContexts).toBe(0);
  expect(p.sourceStarts).toBe(0);

  // No modal on startup; a title screen over the Listening Arch instead, and a quiet way to play on screen.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('title')).toHaveText('Harmonia');
  await page.getByRole('button', { name: 'Play on screen instead' }).click();
  await expect(page.getByTestId('world-invitation')).toContainText('Touch each string below');
  expect((await probe(page)).audioContexts).toBe(0);
  await expect(page.getByRole('img', { name: 'Open strings chord diagram' }).first()).toBeVisible();
  await expect(strings(page)).toHaveCount(6);
  const open = await strings(page).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  expect(open.map((t) => /sounds ([A-G])/.exec(t)?.[1])).toEqual(['E', 'A', 'D', 'G', 'B', 'E']);

  await openApp(page); // Skip intro: Moss Hollow, on Em
  await openNeck(page);
  await expect(page.getByRole('img', { name: 'Em chord diagram' }).first()).toBeVisible();
  const names = await strings(page).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  expect(names.map((t) => /sounds ([A-G](?: sharp| flat)?)/.exec(t)?.[1])).toEqual(['E', 'B', 'E', 'G', 'B', 'E']);
  expect(names[0]).toBe('Play string 6, low E: open, sounds E');
  expect(names[1]).toBe('Play string 5, A: fret 2, middle finger (2), sounds B');
  expect(names[2]).toBe('Play string 4, D: fret 2, ring finger (3), sounds E');
});

test('first sound in one tap: touching a string enables sound, plays it and lights its rune', async ({ page }) => {
  await openFresh(page);
  await page.getByRole('button', { name: 'Play on screen instead' }).click();
  expect((await probe(page)).audioContexts).toBe(0);
  await strings(page).nth(1).click(); // the first sounding tap: the A string
  await expectSourceStarts(page, 1);
  // Playing on screen never asks for the microphone; the one AudioContext plays. (A tap on the title screen instead is
  // the session's one tap for guitar-only play, ADR 0017: it opens the microphone, whose capture has its own context.)
  await page.waitForTimeout(300);
  const p = await probe(page);
  expect(p.getUserMedia).toBe(0);
  expect(p.audioContexts).toBe(1);
  await expect(page.getByRole('button', { name: /^Rune of the A string: glowing/ })).toBeVisible();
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

test('aim Em → Em7 (silent preview on the instrument) and cross with Go; Cancel and step back', async ({ page }) => {
  await openApp(page);
  await openNeck(page); // the strings on screen show where the fingers go
  const before = (await probe(page)).sourceStarts;
  await tile(page, 'Em7').click();
  const card = page.getByTestId('aim-card');
  await expect(card).toContainText('Em7');
  await expect(card).toContainText('1 finger moves · keeps E G B');
  expect((await probe(page)).sourceStarts).toBe(before); // aiming is silent
  // Destination markers on the instrument (the strings on screen): finger 3 departs, D string opens; finger 2 stays anchored.
  const neck = page.getByTestId('instrument');
  await expect(neck.locator('[data-dot="departing"][data-finger="3"]')).toHaveCount(1);
  await expect(neck.locator('[data-dot="anchored"][data-finger="2"]')).toHaveCount(1);
  await expect(neck.locator('[data-mark][data-next="open"]')).toHaveCount(1);
  await expect(currentChord(page)).toHaveText('Em');

  await card.getByRole('button', { name: 'Cancel aim' }).click();
  await expect(card).toHaveCount(0);
  await expect(currentChord(page)).toHaveText('Em');

  await selectNeighbor(page, 'Em7');
  await expect(page.locator('[data-bridge="em-open~em7-open"][data-state="built"]')).toHaveCount(1);
  // Stepping back by touch: the stone Lumen came from (aim, then tap again); the B key does the same.
  await tile(page, 'Em').click();
  await tile(page, 'Em').click();
  await expect(currentChord(page)).toHaveText('Em');
});

test('compare Dsus2 / D / Dsus4 is reachable and audible; Stop and mute work', async ({ page }) => {
  test.setTimeout(60_000); // five crossings, three comparisons, a phrase and Settings
  await openApp(page);
  await enableSound(page);

  // Em → G/B → G → Dsus4 across Moss Hollow's bridges.
  await selectNeighbor(page, 'G/B');
  await selectNeighbor(page, 'G');
  await selectNeighbor(page, 'Dsus4');
  await expect(tile(page, 'Dsus2')).toBeVisible();
  await expect(tile(page, 'D')).toBeVisible();

  const stop = stopControl(page);

  // Compare Dsus4 with Dsus2 (A then B).
  await tile(page, 'Dsus2').click();
  let before = (await probe(page)).sourceStarts;
  await page.getByRole('button', { name: 'Compare with Dsus2' }).click();
  await expectSourceStarts(page, before + 8);

  // Compare Dsus4 with D.
  await tile(page, 'D').click();
  before = (await probe(page)).sourceStarts;
  await page.getByRole('button', { name: 'Compare with D', exact: true }).click();
  await expectSourceStarts(page, before + 8);

  // D itself and the Dsus2 ↔ D comparison from D.
  await page.getByTestId('aim-go').click();
  await expect(currentChord(page)).toHaveText('D');
  await expect(page.getByTestId('controller')).toHaveAttribute('data-ask', 'd-open');
  await tile(page, 'Dsus2').click();
  before = (await probe(page)).sourceStarts;
  await page.getByRole('button', { name: 'Compare with Dsus2' }).click();
  await expectSourceStarts(page, before + 8);

  // Ambiguity is shown, not hidden.
  await page.getByTestId('aim-go').click();
  await expect(currentChord(page)).toHaveText('Dsus2');
  await expect(page.getByText('Also heard as Asus4/D')).toBeVisible();

  // A song plays until Stop (written in the songbook).
  const draft = await openPhrase(page);
  await page.locator('[data-phrase-add]').click();
  await draft.getByRole('button', { name: 'Play song' }).click();
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(stop).toHaveCount(0);
  await closePhrase(page);

  // Mute in Settings: a strum schedules no notes.
  const sheet = await openSettings(page);
  await sheet.getByRole('checkbox', { name: 'Mute sound' }).check();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
  before = (await probe(page)).sourceStarts;
  await playButton(page).click();
  await openNeck(page);
  await strings(page).nth(3).click();
  await page.waitForTimeout(600);
  expect((await probe(page)).sourceStarts).toBe(before);
  await expect(currentChord(page)).toHaveText('Dsus2');
});
