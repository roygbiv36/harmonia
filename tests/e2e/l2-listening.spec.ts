import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { currentChord, expectListening, menuItem, openApp, openFresh, openListening, openSettings, playButton, startListening } from './helpers';

// L2 (ADR 0016): the app is driven by listening. A real microphone cannot be used in CI, so these specs inject a
// scripted listener through the app's testing seam (window.__HARMONIA_LISTEN_HOOK__, set before the app loads) and
// emit strums deterministically. Real-microphone checks are manual (docs/testing/MANUAL_TESTS.md, section L).

type HookWindow = Window & {
  __HARMONIA_LISTEN_HOOK__: {
    result?: string;
    listener?: {
      expectation: string | null;
      candidates: string[] | null;
      tunerMode: boolean;
      heard(o: Record<string, unknown>): void;
      pluck(midi: number): void;
      emit(e: Record<string, unknown>): void;
    };
    withStrings?: (v: string, changes: Record<string, unknown>[]) => unknown[];
  };
};

async function installHook(page: Page, result = 'granted'): Promise<void> {
  await page.addInitScript((r) => {
    (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__ = { result: r };
  }, result);
}

/** Emit a strum through the scripted listener (in the page). */
async function strum(page: Page, o: Record<string, unknown> = {}): Promise<void> {
  await page.evaluate((opts) => (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!.heard(opts), o);
}

async function listenerState(page: Page) {
  return page.evaluate(() => {
    const l = (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!;
    return { expectation: l.expectation, candidates: l.candidates, tunerMode: l.tunerMode };
  });
}

async function seriousViolations(page: Page, include?: string): Promise<string[]> {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']);
  if (include) builder = builder.include(include);
  const results = await builder.analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

test('getUserMedia is never called before the Listen button; a refusal falls back to touch calmly', async ({ page }) => {
  // The real listener with a stubbed microphone that refuses (no scripted hook).
  await page.addInitScript(() => {
    const w = window as unknown as { __gum: number };
    w.__gum = 0;
    const md = (navigator.mediaDevices ?? {}) as MediaDevices;
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: md });
    md.getUserMedia = () => {
      w.__gum += 1;
      return Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
    };
  });
  await openFresh(page);
  const gum = () => page.evaluate(() => (window as unknown as { __gum: number }).__gum);
  // Wander: the pause menu's listening section, Settings, the map — never the microphone.
  await expect(await openListening(page)).toContainText('tested on synthetic audio');
  await page.keyboard.press('Escape');
  await openSettings(page);
  await expect(page.getByTestId('settings-listening-label')).toBeVisible();
  await page.keyboard.press('Escape');
  await menuItem(page, 'Map');
  await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
  await page.getByRole('button', { name: 'Close map' }).click();
  await page.waitForTimeout(300);
  expect(await gum()).toBe(0);

  const invitation = page.getByTestId('world-invitation');
  await expect(page.getByTestId('title')).toHaveText('Harmonia');
  await page.getByRole('button', { name: 'Tap anywhere, then pick up your guitar' }).click();
  await expect.poll(gum).toBeGreaterThan(0);
  await expect(invitation).toContainText('Touch each string below');
  await expect(page.getByTestId('listen-notice')).toContainText('that’s fine');
  await expect(page.getByRole('alert')).toHaveCount(0);
  // touch still drives the world: the strings open on screen, and a strum wakes the arch
  await expect(page.getByTestId('game-world')).toHaveAttribute('data-neck', 'open');
  await playButton(page).click();
  await expect(invitation).toContainText('The runes are awake');
});

test('listening-driven first 60 seconds: strum wakes the arch, Em raises the bridge, answering the Hummer befriends it', async ({ page }) => {
  await installHook(page);
  await openFresh(page);
  const invitation = page.getByTestId('world-invitation');
  await expect(page.getByRole('heading', { level: 1, name: 'The Listening Arch' })).toBeAttached();
  // The title screen carries the beta label beside its one line.
  await expect(page.getByTestId('listening-beta').first()).toBeVisible();
  await page.getByRole('button', { name: 'Tap anywhere, then pick up your guitar' }).click();
  await expectListening(page);
  await expect(invitation).toContainText('Pluck each open string, or strum all six');

  // 1. any strum: Lumen's lantern flares (a brief pose, recorded as it happens) and the six runes light. The
  //    acknowledgement budget (under 100 ms) is measured by scripts/perf/measure-g1.mjs.
  await page.evaluate(() => {
    const w = window as unknown as { __flares: number };
    w.__flares = 0;
    const lumen = document.querySelector('[data-testid="lumen"]')!;
    new MutationObserver(() => {
      if (lumen.getAttribute('data-pose') === 'flare') w.__flares += 1;
    }).observe(lumen, { attributes: true, attributeFilter: ['data-pose'] });
  });
  await strum(page, { verdict: 'describe' });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __flares: number }).__flares)).toBeGreaterThan(0);
  await expect(page.locator('button[data-rune][data-lit="true"]')).toHaveCount(6);
  await expect(invitation).toContainText('Play Em to raise the first bridge');
  expect((await listenerState(page)).expectation).toBe('em-open');

  // 2. uncertain is never an error: Lumen tilts its head
  await strum(page, { verdict: 'uncertain' });
  await expect(page.getByTestId('world-tilt')).toContainText('strum again');
  await expect(page.getByRole('alert')).toHaveCount(0);

  // 3. playing Em raises the first bridge and Lumen walks it
  await strum(page, { verdict: 'match', expectedId: 'em-open' });
  await expect(currentChord(page)).toHaveText('Em');
  await expect(page.locator('[data-bridge="@landing~em-open"][data-state="built"]')).toHaveCount(1);

  // 4. arriving beside the Hummer, it sings Em7 once; answering it by playing Em7 befriends it
  await expect(invitation).toContainText('Answer the Hummer');
  // Listening pauses while the Hummer sings (the app never hears itself), then the learner answers.
  await expectListening(page, 8000);
  await strum(page, { verdict: 'not-yet', identified: 'em7-open', margin: 0.5 });
  await expect(currentChord(page)).toHaveText('Em7');
  await expect(page.getByTestId('companion')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Skip intro' })).toHaveCount(0);
  await expect(invitation).toContainText('A sky-bridge has risen from Em7');
});

test('practice is judged by listening and recorded as detected', async ({ page }) => {
  await installHook(page);
  await openApp(page);
  await startListening(page);
  await menuItem(page, 'Practice Em');
  const dialog = page.getByRole('dialog', { name: 'Practice Em' });
  await expect(dialog.getByTestId('practice-listening')).toContainText('strum Em when you are ready');
  expect((await listenerState(page)).expectation).toBe('em-open');
  await strum(page, { verdict: 'uncertain' });
  await expect(dialog.getByTestId('practice-listening')).toContainText('Didn’t quite catch that — strum again.');
  await strum(page, { verdict: 'match' });
  await expect(dialog.getByTestId('practice-evidence')).toHaveAttribute('data-evidence', 'detected');
  await expect(dialog.getByTestId('practice-evidence')).toContainText('Heard by Harmonia');
  expect(await seriousViolations(page)).toEqual([]);
});

test('Lantern Bridge by listening: the three lanterns, the ending, and the Falling Stones still listens', async ({ page }) => {
  await installHook(page);
  await openApp(page);
  // The archipelago map travels straight to Lantern Bridge (nothing has to be solved first).
  await page.keyboard.press('m');
  await page.locator('button[data-island="lantern"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lantern Bridge' })).toBeAttached();
  await expect(currentChord(page)).toHaveText('D');
  await startListening(page);
  const invitation = page.getByTestId('world-invitation');
  await expect(invitation).toContainText('Light the three lanterns');

  await strum(page, { verdict: 'match', expectedId: 'd-open' });
  await expect(page.getByRole('button', { name: /^D lantern: lit/ })).toBeAttached();
  await strum(page, { verdict: 'not-yet', identified: 'dsus2-open', margin: 0.5 });
  await expect(currentChord(page)).toHaveText('Dsus2');
  await strum(page, { verdict: 'uncertain' });
  await expect(page.getByTestId('world-tilt')).toBeVisible();
  await strum(page, { verdict: 'not-yet', identified: 'dsus4-open', margin: 0.5 });
  await expect(currentChord(page)).toHaveText('Dsus4');
  await expect(page.locator('button[data-lantern][data-lit="true"]')).toHaveCount(3);
  await expect(invitation).toContainText('Which ending');
  // Choosing the ending by playing it: Dsus4 rings again.
  await strum(page, { verdict: 'match', expectedId: 'dsus4-open' });
  // G2: the Color Garden is a place in the world: the sky-bridge's far stone (Am) rises on a board beside Lumen.
  await expect(page.getByRole('button', { name: 'Am: sky-bridge to The Color Garden' })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  // G3: the Falling Stones (once a discovery scene) is a place in the world, and it still listens: G raises its first
  // stone.
  await page.keyboard.press('m');
  await page.locator('button[data-island="stones"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'The Falling Stones' })).toBeAttached();
  await expectListening(page, 8000); // the stones sing on arrival; listening resumes after
  await strum(page, { verdict: 'match', expectedId: 'g-open' });
  await expect(page.getByTestId('stones-tablet')).toHaveAttribute('data-risen', '1');
});

test('axe-core: the listening surfaces (pause menu, Lumen’s tip, the strings’ verdicts, tuner)', async ({ page }) => {
  await installHook(page);
  await openApp(page);
  await openListening(page);
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByTestId('listen-menu').getByRole('button', { name: 'Listen to my guitar' }).click();
  await expectListening(page);
  await page.getByTestId('listen-tip').getByRole('button', { name: 'Dismiss' }).click();
  // The strings on screen show what was heard on each string.
  await menuItem(page, 'Strings on screen');
  const perString = await page.evaluate(() =>
    (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.withStrings!('em-open', [
      { string: 2, status: 'wrong-note', heardMidi: 50 },
      { string: 5, status: 'missing' },
    ]),
  );
  await strum(page, { verdict: 'not-yet', perString });
  await expect(page.locator('[data-heard-string="2"]')).toHaveAttribute('data-heard', 'wrong-note');
  expect(await seriousViolations(page)).toEqual([]);
  await strum(page, { verdict: 'not-yet', identified: 'em7-open', margin: 0.5 });
  await expect(currentChord(page)).toHaveText('Em7');
  expect(await seriousViolations(page)).toEqual([]);
  await menuItem(page, 'Tune my guitar');
  const tuner = page.getByTestId('tuner');
  await expect(tuner).toBeVisible();
  await expect.poll(async () => (await listenerState(page)).tunerMode).toBe(true);
  await page.evaluate(() =>
    (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!.emit({
      type: 'note',
      time: 9,
      midi: 45,
      cents: -12,
      frequency: 109.2,
      confidence: 0.96,
      tuner: { frequency: 109.2, midi: 45, noteCents: -12, string: 1, stringMidi: 45, stringCents: -12, confidence: 0.96, stable: false },
    }),
  );
  await expect(tuner.getByTestId('tuner-readout')).toContainText('A string: 12 cents flat');
  expect(await seriousViolations(page)).toEqual([]);
});
