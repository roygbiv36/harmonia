import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { currentChord, openApp, openFresh } from './helpers';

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
  // Wander: the listening menu, Settings, the map — never the microphone.
  await page.getByRole('button', { name: /^Listening:/ }).click();
  await expect(page.getByTestId('listen-menu')).toContainText('tested on synthetic audio');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('settings-listening-label')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('banner').getByRole('button', { name: 'Map' }).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  expect(await gum()).toBe(0);

  await expect(page.getByTestId('storyboard')).toContainText('Strum your guitar');
  await page.getByTestId('storyboard').getByRole('button', { name: 'Listen to my guitar' }).click();
  await expect.poll(gum).toBeGreaterThan(0);
  await expect(page.getByTestId('storyboard')).toContainText('Touch a string');
  await expect(page.getByTestId('listen-notice')).toContainText('that’s fine');
  await expect(page.getByRole('alert')).toHaveCount(0);
  // touch still drives the scene
  await page.getByRole('group', { name: /^Strings of Em/ }).getByRole('button').first().click();
  await expect(page.getByTestId('storyboard')).toContainText('Change one finger');
});

test('listening-driven first 60 seconds: strum, Em7 emerges, play Em7, choose by playing, keep the path', async ({ page }) => {
  await installHook(page);
  await openFresh(page);
  const story = page.getByTestId('storyboard');
  await expect(story).toContainText('Strum your guitar');
  await story.getByRole('button', { name: 'Listen to my guitar' }).click();
  await expect(page.getByRole('button', { name: 'Listening: Listening to your guitar' })).toBeVisible();
  await expect(story.getByTestId('listening-beta')).toBeVisible();

  // 1. any strum: the scene answers, Em7 emerges with the hand movement in words
  await strum(page, { verdict: 'match' });
  await expect(story).toContainText('Lift your ring finger, then strum.');
  await expect(page.getByTestId('heard-glow')).toHaveCount(1);
  expect((await listenerState(page)).candidates).toEqual(['em-open', 'em7-open']);

  // 2. a strum with a wrong note is said on the neck and in words
  const close = await page.evaluate(() =>
    (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.withStrings!('em-open', [{ string: 2, status: 'wrong-note', heardMidi: 50 }]),
  );
  await strum(page, { verdict: 'not-yet', perString: close });
  await expect(page.locator('[data-heard-string="2"]')).toHaveAttribute('data-heard', 'wrong-note');
  await expect(page.getByTestId('heard-caption')).toContainText('D string: heard D');

  // 3. playing Em7 moves there with a bloom and an Undo chip
  await strum(page, { verdict: 'not-yet', identified: 'em7-open', margin: 0.4 });
  await expect(currentChord(page)).toHaveText('Em7');
  await expect(page.getByTestId('heard-move')).toContainText('Heard Em7 — moved here');
  await expect(story).toHaveAttribute('data-step', 'choose');

  // 4. two more choices: play one of them
  const { candidates } = await listenerState(page);
  const next = candidates!.find((id) => id !== 'em7-open')!;
  expect(candidates!.length).toBe(3);
  await strum(page, { verdict: 'not-yet', identified: next, margin: 0.4 });
  await expect(story).toHaveAttribute('data-step', 'phrase');

  // 5. keep the path
  await story.getByRole('button', { name: 'Keep this path' }).click();
  await expect(page.getByTestId('storyboard')).toHaveCount(0);
});

test('practice is judged by listening and recorded as detected', async ({ page }) => {
  await installHook(page);
  await openApp(page);
  await page.getByRole('button', { name: /^Listening:/ }).click();
  await page.getByTestId('listen-menu').getByRole('button', { name: 'Listen to my guitar' }).click();
  await expect(page.getByRole('button', { name: 'Listening: Listening to your guitar' })).toBeVisible();
  await page.getByRole('button', { name: /^Practice/ }).first().click();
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

test('a discovery advances when it hears the targets (Lantern Bridge: Dsus2, D, Dsus4)', async ({ page }) => {
  await installHook(page);
  await openApp(page);
  await page.getByRole('banner').getByRole('button', { name: 'Map' }).click();
  await page.getByRole('button', { name: 'Journey' }).click();
  await page.getByRole('button', { name: /One finger/ }).first().click();
  const scene = page.getByTestId('discovery-scene');
  await expect(scene).toBeVisible();
  // the microphone opens only from the tap in the panel
  await scene.getByTestId('discovery-listen').getByRole('button', { name: 'Listen to my guitar' }).click();
  await expect(scene.getByTestId('discovery-listen')).toContainText('Strum Dsus2, then D, then Dsus4');
  expect((await listenerState(page)).candidates?.sort()).toEqual(['d-open', 'dsus2-open', 'dsus4-open']);
  await strum(page, { verdict: null, expectedId: null, identified: 'dsus2-open', margin: 0.5 });
  await expect(scene.locator('[data-heard="true"]')).toHaveCount(1);
  await strum(page, { verdict: 'uncertain', expectedId: null });
  await expect(scene.getByTestId('discovery-listen')).toContainText('Didn’t quite catch that — strum again.');
  await strum(page, { verdict: null, expectedId: null, identified: 'd-open', margin: 0.5 });
  await strum(page, { verdict: null, expectedId: null, identified: 'dsus4-open', margin: 0.5 });
  await expect(scene.getByTestId('discovery-listen')).toContainText('Heard Dsus4. On to the next step');
  // it moves on by itself, and the next step listens for its own shapes
  await expect(scene.getByTestId('discovery-listen')).toContainText('Strum Dsus2, then D.', { timeout: 4000 });
  await expect.poll(async () => (await listenerState(page)).candidates?.slice().sort()).toEqual(['d-open', 'dsus2-open']);
  expect(await seriousViolations(page)).toEqual([]);
});

test('axe-core: the listening surfaces (glyph menu, heard strip, neck verdicts, tuner)', async ({ page }) => {
  await installHook(page);
  await openApp(page);
  await page.getByRole('button', { name: /^Listening:/ }).click();
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByTestId('listen-menu').getByRole('button', { name: 'Listen to my guitar' }).click();
  await expect(page.getByRole('button', { name: 'Listening: Listening to your guitar' })).toBeVisible();
  await page.getByTestId('listen-tip').getByRole('button', { name: 'Dismiss' }).click();
  const perString = await page.evaluate(() =>
    (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.withStrings!('em-open', [
      { string: 2, status: 'wrong-note', heardMidi: 50 },
      { string: 5, status: 'missing' },
    ]),
  );
  await strum(page, { verdict: 'not-yet', perString });
  await expect(page.getByTestId('heard-caption')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await strum(page, { verdict: 'not-yet', identified: 'em7-open', margin: 0.5 });
  await expect(page.getByTestId('heard-move')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByRole('button', { name: /^Listening:/ }).click();
  await page.getByTestId('listen-menu').getByRole('button', { name: 'Tune my guitar' }).click();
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
