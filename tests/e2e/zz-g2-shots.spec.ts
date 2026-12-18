import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { currentChord, expectListening, instrument, openFresh } from './helpers';

// G2 review screenshots (docs/game/g2): each island mid-puzzle at 390×844 and 1440×900. Not a gate: runs only with
// G2_SHOTS=1 (E2E_PORT=4701 G2_SHOTS=1 npx playwright test zz-g2-shots --project=desktop-chromium).
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const OUT = 'docs/game/g2';

type HookWindow = Window & {
  __HARMONIA_LISTEN_HOOK__: { result?: string; listener?: { heard(o: Record<string, unknown>): void; pluck(midi: number): void } };
};
const hear = async (page: Page, o: Record<string, unknown>) => {
  await expectListening(page, 8000);
  await page.evaluate((opts) => (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!.heard(opts), o);
};
const pluck = async (page: Page, midi: number) => {
  await expectListening(page, 8000);
  await page.evaluate((m) => (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!.pluck(m), midi);
};
const play = (page: Page, id: string) => hear(page, { verdict: 'not-yet', identified: id, margin: 0.5 });

async function start(page: Page): Promise<void> {
  await instrument(page);
  await page.addInitScript(() => {
    (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__ = { result: 'granted' };
  });
  await openFresh(page);
  const box = (await page.getByTestId('title').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await hear(page, { verdict: 'describe' });
  await expect(page.locator('button[data-rune][data-lit="true"]')).toHaveCount(6);
}
async function visit(page: Page, island: string, title: string): Promise<void> {
  await page.keyboard.press('m');
  await page.locator(`button[data-island="${island}"]`).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeAttached();
}
const settle = (page: Page) => page.waitForTimeout(2600);

for (const vp of [
  { width: 390, height: 844, tag: 'mobile' },
  { width: 1440, height: 900, tag: 'desktop' },
]) {
  test(`G2 islands mid-puzzle at ${vp.width}`, async ({ page }) => {
    test.skip(!env.G2_SHOTS, 'screenshots only on demand');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await start(page);

    // The Color Garden: the Am flower open, the Bloomwing befriended by A; the gate still closed.
    await visit(page, 'garden', 'The Color Garden');
    await hear(page, { verdict: 'match', expectedId: 'am-open' });
    await play(page, 'a-open');
    await expect(currentChord(page)).toHaveText('A');
    await play(page, 'am-open');
    await expect(currentChord(page)).toHaveText('Am');
    await settle(page);
    await page.screenshot({ path: `${OUT}/garden-${vp.tag}.jpg`, type: 'jpeg', quality: 86 });

    // Twin Hearths: both hearths burning, home not chosen yet.
    await visit(page, 'hearths', 'Twin Hearths');
    await hear(page, { verdict: 'match', expectedId: 'em-open' });
    await play(page, 'g-open');
    await expect(currentChord(page)).toHaveText('G');
    await settle(page);
    await page.screenshot({ path: `${OUT}/hearths-${vp.tag}.jpg`, type: 'jpeg', quality: 86 });

    // The Observatory: the telescope swung up by Cmaj7 → C, the B star lit; the dome still closed.
    await visit(page, 'observatory', 'The Quiet Observatory');
    await hear(page, { verdict: 'match', expectedId: 'cmaj7-open' });
    await play(page, 'c-open');
    await expect(currentChord(page)).toHaveText('C');
    await pluck(page, 59);
    await settle(page);
    await page.screenshot({ path: `${OUT}/observatory-${vp.tag}.jpg`, type: 'jpeg', quality: 86 });
    // …and solved: the dome open on the constellation (an extra, after the puzzle).
    await pluck(page, 60);
    await settle(page);
    await page.screenshot({ path: `${OUT}/observatory-open-${vp.tag}.jpg`, type: 'jpeg', quality: 86 });
  });
}
