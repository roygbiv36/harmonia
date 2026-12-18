import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { currentChord, expectListening, openFresh } from './helpers';

// G4 review screenshots (docs/game/final): the whole journey played with the guitar alone (scripted listener), every
// island at 390×844 and 1440×900, plus the title, the map and the songbook. At every stop it also checks the layout:
// no world control off screen, no two controls overlapping. Not a gate by default: runs with FINAL_SHOTS=1
// (E2E_PORT=4951 FINAL_SHOTS=1 npx playwright test zz-final-shots --project=desktop-chromium --workers=1); the layout
// problems are printed at the end. The first-minute video is recorded by scripts/video/record-first-minute.mjs.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const OUT = 'docs/game/final';

type HookWindow = Window & {
  __HARMONIA_LISTEN_HOOK__: {
    result?: string;
    listener?: { expectation: string | null; candidates: string[] | null; heard(o: Record<string, unknown>): void; pluck(midi: number): void };
  };
};
const live = (page: Page) => expectListening(page, 8000);
async function hear(page: Page, o: Record<string, unknown>): Promise<void> {
  await live(page);
  await page.evaluate((opts) => (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!.heard(opts), o);
}
async function play(page: Page, id: string): Promise<void> {
  await live(page);
  await page.evaluate((chord) => {
    const l = (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!;
    l.heard({ identified: chord, margin: 0.5, verdict: l.expectation === chord ? 'match' : 'not-yet' });
  }, id);
}
async function pluck(page: Page, midi: number): Promise<void> {
  await live(page);
  await page.evaluate((m) => (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!.pluck(m), midi);
}
async function twice(page: Page, midi: number): Promise<void> {
  await live(page);
  await page.evaluate((m) => {
    const l = (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__.listener!;
    l.pluck(m);
    l.pluck(m);
  }, midi);
}
const island = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeAttached({ timeout: 8000 });

/** Visible controls that are off screen or overlap another control (world and HUD). */
export async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const name = (b: Element) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().slice(0, 40) || b.outerHTML.slice(0, 60);
    const els = [...document.querySelectorAll('[data-testid="game-world"] button, [data-testid="game-world"] a')].filter((b) => {
      if (b.closest('[inert], .sr-only, [aria-hidden="true"]')) return false;
      const r = b.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      const s = getComputedStyle(b);
      return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
    });
    const out: string[] = [];
    const rects = els.map((b) => ({ b, r: b.getBoundingClientRect() }));
    for (const { b, r } of rects) {
      if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) {
        out.push(`off screen: ${name(b)} [${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}]`);
      }
    }
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i]!;
        const c = rects[j]!;
        if (a.b.contains(c.b) || c.b.contains(a.b)) continue;
        const w = Math.min(a.r.right, c.r.right) - Math.max(a.r.left, c.r.left);
        const h = Math.min(a.r.bottom, c.r.bottom) - Math.max(a.r.top, c.r.top);
        if (w <= 0 || h <= 0) continue;
        const small = Math.min(a.r.width * a.r.height, c.r.width * c.r.height);
        if ((w * h) / small > 0.2) out.push(`overlap: ${name(a.b)} × ${name(c.b)} (${Math.round(((w * h) / small) * 100)} %)`);
      }
    }
    return out;
  });
}

for (const vp of [
  { width: 390, height: 844, tag: 'mobile' },
  { width: 1440, height: 900, tag: 'desktop' },
]) {
  test(`final journey screenshots at ${vp.width}`, async ({ page }) => {
    test.skip(!env.FINAL_SHOTS, 'screenshots only on demand');
    test.setTimeout(240_000);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.addInitScript(() => {
      (window as unknown as HookWindow).__HARMONIA_LISTEN_HOOK__ = { result: 'granted' };
    });
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    const shot = async (name: string, settle = 2200) => {
      await page.waitForTimeout(settle);
      for (const p of await layoutProblems(page)) problems.push(`${name}: ${p}`);
      await page.screenshot({ path: `${OUT}/${name}-${vp.tag}.jpg`, type: 'jpeg', quality: 82 });
    };

    await openFresh(page);
    await shot('01-title', 1500);
    const box = (await page.getByTestId('title').boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await live(page);
    for (const midi of [40, 45, 50]) await pluck(page, midi);
    await shot('02-arch-runes');
    for (const midi of [55, 59, 64]) await pluck(page, midi);
    await expect(page.locator('button[data-rune][data-lit="true"]')).toHaveCount(6);
    await hear(page, { verdict: 'match', expectedId: 'em-open' });
    await expect(currentChord(page)).toHaveText('Em');
    await shot('03-arch-hummer', 3000);
    await play(page, 'em7-open');
    await expect(currentChord(page)).toHaveText('Em7');
    await shot('04-arch-skybridge');

    await play(page, 'd-open');
    await island(page, 'Lantern Bridge');
    await shot('05-lantern', 3200);
    await play(page, 'dsus2-open');
    await play(page, 'd-open');
    await play(page, 'dsus4-open');
    await expect(page.locator('button[data-lantern][data-lit="true"]')).toHaveCount(3);
    await shot('06-lantern-ending');
    await hear(page, { verdict: 'match', expectedId: 'dsus4-open' });

    await play(page, 'am-open');
    await island(page, 'The Color Garden');
    await shot('07-garden', 3200);
    await play(page, 'a-open');
    await play(page, 'am-open');
    await play(page, 'am7-open');
    await expect(currentChord(page)).toHaveText('Am7');

    await play(page, 'em-open');
    await island(page, 'Twin Hearths');
    await shot('08-hearths', 3200);
    await play(page, 'g-open');
    await expect(currentChord(page)).toHaveText('G');
    await shot('09-hearths-home');
    await hear(page, { verdict: 'match', expectedId: 'g-open' });

    await play(page, 'cmaj7-open');
    await island(page, 'The Quiet Observatory');
    await play(page, 'c-open');
    await expect(currentChord(page)).toHaveText('C');
    await shot('10-observatory', 3200);
    await pluck(page, 59);
    await pluck(page, 60);
    await shot('11-observatory-open');

    // The Falling Stones by the map (its carved chord: A).
    await page.keyboard.press('m');
    await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'true');
    await shot('12-map', 2600);
    await page.locator('button[data-island="stones"]').click();
    await island(page, 'The Falling Stones');
    await shot('13-stones', 3200);
    await play(page, 'g-open');
    await play(page, 'gb-open');
    await play(page, 'em-open');
    await shot('14-stones-risen');
    await play(page, 'c-open');
    await island(page, 'The Loom');
    await expect(page.getByTestId('world-view')).toHaveAttribute('data-map', 'false', { timeout: 6000 });
    await shot('15-loom', 3200);
    await play(page, 'em-open');
    await play(page, 'c-open');
    await play(page, 'd-open');
    await play(page, 'g-open');
    await shot('16-loom-woven');
    await twice(page, 45);
    await page.waitForTimeout(600);
    await twice(page, 50);
    await expect(page.getByRole('dialog', { name: /songbook/i })).toBeVisible();
    await shot('17-songbook', 2000);
    await twice(page, 59);
    await expect(page.getByRole('dialog', { name: /songbook/i })).toHaveCount(0);

    // Moss Hollow, the hub (by the map).
    await page.keyboard.press('m');
    await page.locator('button[data-island="moss"]').click();
    await island(page, 'Moss Hollow');
    await shot('18-moss', 3200);

    console.log(`layout problems at ${vp.width}:\n${problems.join('\n') || '(none)'}`);
  });
}

