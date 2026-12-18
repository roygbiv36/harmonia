import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { currentChord, expectListening, expectSourceStarts, instrument, menuItem, openApp, openFresh, playButton, probe, tile } from './helpers';

// G1 (docs/game/GAME-DESIGN.md, ADR 0017): the game world is home. These specs play it by touch and by keys; the
// listening-driven first minute and Lantern Bridge by listening are in l2-listening.spec.ts.

test.beforeEach(async ({ page }) => {
  await instrument(page);
});

async function axeSerious(page: Page): Promise<string[]> {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

test('first 60 seconds by touch: runes, the first bridge, the Hummer befriended, the sky-bridge', async ({ page }) => {
  await openFresh(page);
  await expect(page.getByRole('heading', { level: 1, name: 'The Listening Arch' })).toBeAttached();
  await page.getByRole('button', { name: 'Play on screen instead' }).click();
  const invitation = page.getByTestId('world-invitation');
  await expect(invitation).toContainText('Touch each string below');

  // Playing on screen opens the strings; a strum (its glyph, or a swipe across them): sound starts in that gesture and
  // all six runes light.
  await expect(page.getByTestId('game-world')).toHaveAttribute('data-neck', 'open');
  await playButton(page).click();
  await expectSourceStarts(page, 6);
  await expect(page.locator('button[data-rune][data-lit="true"]')).toHaveCount(6);
  await expect(invitation).toContainText('Tap the Em stone, then Go');

  // Aim (silent) and Go: the ghost bridge becomes solid and Lumen walks it.
  await page.waitForTimeout(300);
  const before = (await probe(page)).sourceStarts;
  await tile(page, 'Em').click();
  await expect(page.getByTestId('aim-card')).toContainText('2 fingers move');
  expect((await probe(page)).sourceStarts).toBe(before);
  await page.getByTestId('aim-go').click();
  await expect(currentChord(page)).toHaveText('Em');
  await expect(page.locator('[data-bridge="@landing~em-open"]')).toHaveAttribute('data-state', 'built');

  // The Hummer sings as Lumen arrives beside it; answer it by finding its stone (aim, then tap again to cross).
  await expect(invitation).toContainText('Answer the Hummer', { timeout: 8000 });
  await tile(page, 'Em7').click();
  await tile(page, 'Em7').click();
  await expect(currentChord(page)).toHaveText('Em7');
  await expect(page.getByTestId('companion')).toBeVisible();
  await expect(invitation).toContainText('A sky-bridge has risen from Em7');

  // The sky-bridge leads on to Lantern Bridge: its far stone rises out of frame, so a board beside Lumen names it.
  const board = page.locator('button[data-sky-stone="d-open"]');
  await expect(board).toHaveAccessibleName('D: sky-bridge to Lantern Bridge');
  await board.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lantern Bridge' })).toBeAttached();
  await expect(currentChord(page)).toHaveText('D');
});

/** Travels by the archipelago map (the hub keeps its seven mist paths on the map rather than on screen). */
async function visit(page: Page, island: string): Promise<void> {
  await page.keyboard.press('m');
  await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
  await page.locator(`button[data-island="${island}"]`).click();
}

test('island 2: the lanterns lit by touch, an ending chosen, the sky-bridge onward', async ({ page }) => {
  await openApp(page);
  await visit(page, 'lantern');
  await expect(currentChord(page)).toHaveText('D');
  const invitation = page.getByTestId('world-invitation');
  await expect(invitation).toContainText('Light the three lanterns');
  // The controller shows the first dark lantern's chord; tapping Lumen's own stone strums D.
  await expect(page.getByTestId('controller')).toHaveAttribute('data-ask', 'dsus2-open');
  await tile(page, 'D').click();
  await expect(page.getByRole('button', { name: /^D lantern: lit/ })).toBeAttached();
  // Truthful planks: D → Dsus2 one finger, D → Dsus4 two.
  await expect(tile(page, 'Dsus2')).toHaveAccessibleName(/^Dsus2: 1 finger moves/);
  await expect(tile(page, 'Dsus4')).toHaveAccessibleName(/^Dsus4: 2 fingers move/);
  await tile(page, 'Dsus2').click();
  await page.getByTestId('aim-go').click();
  await expect(currentChord(page)).toHaveText('Dsus2');
  await tile(page, 'Dsus4').click();
  await page.getByTestId('aim-go').click();
  await expect(currentChord(page)).toHaveText('Dsus4');
  await expect(page.locator('button[data-lantern][data-lit="true"]')).toHaveCount(3);
  await expect(invitation).toContainText('Which ending');
  await tile(page, 'Dsus4').click();
  // G2: the Color Garden is a place in the world, so the way onward is the sky-bridge's far stone (Am), on a board.
  const onward = page.locator('button[data-sky-stone="am-open"]');
  await expect(onward).toHaveAccessibleName('Am: sky-bridge to The Color Garden');
  await onward.click();
  // G2: the Color Garden is a place in the world: the sky-bridge lands on its Am stone.
  await expect(page.getByRole('heading', { level: 1, name: 'The Color Garden' })).toBeAttached();
  await expect(currentChord(page)).toHaveText('Am');
});

test('mist bypass: every puzzle can be walked around, and nothing is marked solved', async ({ page }) => {
  await openFresh(page);
  const mist = page.getByRole('navigation', { name: 'Signposts' });
  await page.getByRole('button', { name: 'Play on screen instead' }).click();
  await expect(mist.getByRole('button')).not.toHaveCount(0);
  // On a phone the full neck takes the lower screen and the camera keeps the runes in frame, so the arch's signposts
  // can sit past the edge: fold the strings away (the toggle any player has) to see the whole island.
  const sign = mist.getByRole('button', { name: /Lantern Bridge/ });
  if (!(await sign.isVisible()) || !(await sign.evaluate((el) => { const r = el.getBoundingClientRect(); return r.right <= innerWidth && r.left >= 0 && r.bottom <= innerHeight; }))) {
    await page.getByTestId('neck-toggle').click();
  }
  // The arch's mist path leads straight on to Lantern Bridge, around the runes and the Hummer.
  await sign.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lantern Bridge' })).toBeAttached();
  await expect(currentChord(page)).toHaveText('D');
  await expect(page.locator('button[data-lantern][data-lit="true"]')).toHaveCount(0);
  // ... and Lantern Bridge's walks around the lanterns to Moss Hollow.
  await page.getByRole('navigation', { name: 'Signposts' }).getByRole('button', { name: /Moss Hollow/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Moss Hollow' })).toBeAttached();
  // The map shows where Lumen is; nothing is locked.
  await page.keyboard.press('m');
  await expect(page.locator('button[data-island="moss"]')).toContainText('Lumen is here');
  await expect(page.locator('button[data-island]')).toHaveCount(8);
});

test('reload persistence: Lumen, the bridges, the lanterns and the companion come back exactly', async ({ page }) => {
  await openFresh(page);
  await page.getByRole('button', { name: 'Play on screen instead' }).click();
  await playButton(page).click();
  await tile(page, 'Em').click();
  await page.getByTestId('aim-go').click();
  await expect(page.getByTestId('world-invitation')).toContainText('Answer the Hummer', { timeout: 8000 });
  await tile(page, 'Em7').click();
  await tile(page, 'Em7').click();
  await expect(page.getByTestId('companion')).toBeVisible();
  await page.locator('button[data-sky-stone="d-open"]').click();
  await expect(currentChord(page)).toHaveText('D');
  await playButton(page).click();
  await expect(page.locator('button[data-lantern][data-lit="true"]')).toHaveCount(1);
  // Let the debounced save land.
  await page.waitForTimeout(400);

  await page.reload();
  await expect(currentChord(page)).toHaveText('D');
  await expect(page.getByRole('heading', { level: 1, name: 'Lantern Bridge' })).toBeAttached();
  await expect(page.locator('button[data-lantern][data-lit="true"]')).toHaveCount(1);
  await expect(page.getByTestId('companion')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Skip intro' })).toHaveCount(0);
  await page.keyboard.press('m');
  await expect(page.locator('button[data-island="arch"]')).toContainText('visited');
});

test('keyboard only: arrows aim, Enter crosses, Space strums, H hears, B steps back, M maps, I asks where', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Keyboard-only play is a desktop scenario.');
  await openApp(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  await page.keyboard.press('Space'); // strum the chord Lumen stands on (and turn sound on)
  await expectSourceStarts(page, 6);
  await page.keyboard.press('ArrowRight');
  const card = page.getByTestId('aim-card');
  await expect(card).toBeVisible();
  const aimed = (await card.getAttribute('data-aim')) ?? '';
  const before = (await probe(page)).sourceStarts;
  await page.keyboard.press('h'); // hear the aimed chord before committing
  await expectSourceStarts(page, before + 6);
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await expect(currentChord(page)).not.toHaveText('Em');
  if (aimed) await expect(currentChord(page)).toHaveText(aimed);
  await page.keyboard.press('b');
  await expect(currentChord(page)).toHaveText('Em');

  await page.keyboard.press('m');
  await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'false');

  await page.keyboard.press('i');
  const panel = page.getByTestId('where-panel');
  await expect(panel.getByRole('heading', { name: 'Where am I' })).toBeFocused();
  await expect(panel).toContainText('Lumen is at Moss Hollow, the Em stone.');
  await panel.getByRole('button', { name: 'Go to Em7' }).focus();
  await page.keyboard.press('Enter');
  await expect(currentChord(page)).toHaveText('Em7');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});

test('reduced motion: Lumen fades between stones and the camera cuts', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  await tile(page, 'Em7').click();
  await page.getByTestId('aim-go').click();
  await expect(currentChord(page)).toHaveText('Em7');
  // No CSS animation or real transition runs (the reduced-motion stylesheet leaves 0.01 ms transitions, which end at once).
  const running = await page.evaluate(() =>
    document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration ?? 0) > 1).length,
  );
  expect(running).toBe(0);
  await expect(page.getByTestId('world-view')).toHaveAttribute('data-motion', 'reduced');
});

test('axe: the world on first run, with the Where am I panel, and zoomed out', async ({ page }) => {
  test.setTimeout(60_000); // three axe scans
  await openFresh(page);
  expect(await axeSerious(page)).toEqual([]);
  await page.getByRole('button', { name: 'Skip intro' }).click();
  await menuItem(page, 'Where am I');
  expect(await axeSerious(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('m');
  expect(await axeSerious(page)).toEqual([]);
});

// ------------------------------------------------------------------------------------------ guitar-only play (§9)

type HookWindow = Window & {
  __HARMONIA_LISTEN_HOOK__: { result?: string; listener?: { heard(o: Record<string, unknown>): void; pluck(midi: number): void } };
  __inputs: { clicks: number; keys: number };
};

/** A scripted listener (the app's testing seam) and a count of every real click and key press after load. */
async function guitarOnly(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as HookWindow;
    w.__HARMONIA_LISTEN_HOOK__ = { result: 'granted' };
    w.__inputs = { clicks: 0, keys: 0 };
    document.addEventListener('click', (e) => e.isTrusted && (w.__inputs.clicks += 1), true);
    document.addEventListener('keydown', (e) => e.isTrusted && (w.__inputs.keys += 1), true);
  });
}
const hear = (page: Page, o: Record<string, unknown>) =>
  page.evaluate((opts) => (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!.heard(opts), o);
const pluck = (page: Page, midi: number) => page.evaluate((m) => (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!.pluck(m), midi);
const inputs = (page: Page) => page.evaluate(() => (window as unknown as HookWindow).__inputs);
/** Listening pauses while the app sings (it never hears itself); wait until it listens again. */
const listeningAgain = (page: Page) => expectListening(page, 8000);

/** The session's one tap, deliberately not on the invitation button: anywhere in the game counts (here, the title). */
async function oneTap(page: Page): Promise<void> {
  await expect(page.getByTestId('session-gate')).toHaveText('Tap anywhere, then pick up your guitar');
  const box = (await page.getByTestId('title').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await listeningAgain(page);
}

test('guitar only: one tap, then only the guitar from the arch runes through Lantern Bridge and onward', async ({ page }) => {
  test.setTimeout(60_000);
  await guitarOnly(page);
  await openFresh(page);
  await oneTap(page);
  const invitation = page.getByTestId('world-invitation');

  // The runes: one pluck per open string.
  for (const midi of [40, 45, 50, 55, 59, 64]) await pluck(page, midi);
  await expect(page.locator('button[data-rune][data-lit="true"]')).toHaveCount(6);
  await expect(invitation).toContainText('Play Em to raise the first bridge');
  await expect(tile(page, 'Em').locator('[data-fingering="em-open"]')).toBeAttached();

  // Em crosses; arriving beside the Hummer, it sings once.
  await hear(page, { verdict: 'match', expectedId: 'em-open' });
  await expect(currentChord(page)).toHaveText('Em');
  await expect(invitation).toContainText('Low E twice: hear it again');
  await listeningAgain(page);
  // Double-pluck the low E: it sings again.
  await pluck(page, 40);
  await pluck(page, 40);
  await expect(page.getByTestId('world-gesture')).toContainText('Low E twice: hear it again');
  await listeningAgain(page);
  // Answer with Em7: befriended, and the sky-bridge rises.
  await hear(page, { verdict: 'not-yet', identified: 'em7-open', margin: 0.5 });
  await expect(currentChord(page)).toHaveText('Em7');
  await expect(page.getByTestId('companion')).toBeVisible();
  await expect(invitation).toContainText('Play D, the chord on its far end, to cross');

  // The sky-bridge: play its far bridgehead (D).
  await expect(page.locator('button[data-sky-stone="d-open"] [data-fingering="d-open"]')).toBeAttached();
  await hear(page, { verdict: 'not-yet', identified: 'd-open', margin: 0.5 });
  await expect(page.getByRole('heading', { level: 1, name: 'Lantern Bridge' })).toBeAttached();
  await expect(page.locator('button[data-lantern][data-lit="true"]')).toHaveCount(1);

  // The lanterns: Dsus2, back to D by playing it, then Dsus4.
  await hear(page, { verdict: 'not-yet', identified: 'dsus2-open', margin: 0.5 });
  await expect(currentChord(page)).toHaveText('Dsus2');
  await hear(page, { verdict: 'not-yet', identified: 'd-open', margin: 0.5 });
  await expect(currentChord(page)).toHaveText('D');
  await hear(page, { verdict: 'not-yet', identified: 'dsus4-open', margin: 0.5 });
  await expect(currentChord(page)).toHaveText('Dsus4');
  await expect(page.locator('button[data-lantern][data-lit="true"]')).toHaveCount(3);
  await expect(invitation).toContainText('Which ending');
  // The ending, chosen by playing it.
  await hear(page, { verdict: 'match', expectedId: 'dsus4-open' });
  // G2: the Color Garden is a place in the world: its sky-bridge's far stone (Am) is on a board beside Lumen.
  const onward = page.locator('button[data-sky-stone="am-open"]');
  await expect(onward).toHaveAccessibleName('Am: sky-bridge to The Color Garden');
  await expect(onward.locator('[data-fingering="am-open"]')).toBeAttached();
  await expect(invitation).toContainText('Play Am, the chord on its far end, to cross');

  // Onward: play the far bridgehead chord.
  await hear(page, { verdict: 'not-yet', identified: 'am-open', margin: 0.5 });
  // G2: the Color Garden is a place in the world (tests/e2e/g2-islands.spec.ts plays it on).
  await expect(page.getByRole('heading', { level: 1, name: 'The Color Garden' })).toBeAttached();
  await expect(currentChord(page)).toHaveText('Am');

  // Nothing but the one tap.
  expect(await inputs(page)).toEqual({ clicks: 1, keys: 0 });
});

test('guitar only: a mist path taken by double-plucking the string carved on its signpost', async ({ page }) => {
  await guitarOnly(page);
  await openFresh(page);
  await oneTap(page);
  // Any strum wakes every rune (while they are dark, plucks light runes rather than choose signs).
  await hear(page, { verdict: 'describe' });
  await expect(page.locator('button[data-rune][data-lit="true"]')).toHaveCount(6);
  const signs = page.getByRole('navigation', { name: 'Signposts' });
  await expect(signs.getByTestId('sign-caption')).toHaveText('pluck its string twice');
  await expect(signs.getByRole('button', { name: /Lantern Bridge/ })).toHaveAttribute('data-sign', 'A');
  await pluck(page, 45);
  await pluck(page, 45);
  await expect(page.getByRole('heading', { level: 1, name: 'Lantern Bridge' })).toBeAttached();
  await expect(currentChord(page)).toHaveText('D');
  expect(await inputs(page)).toEqual({ clicks: 1, keys: 0 });
});
