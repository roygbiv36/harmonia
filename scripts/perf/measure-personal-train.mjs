// Personal chord model training time in a real browser (docs/adr/0019-personal-model-and-voice.md).
// Loads the app's own trainer (src/audio/listen/personal/train.ts) from the Vite dev server into Playwright's Chromium
// (Pixel 7 profile) and trains on calibration-sized synthetic feature sets, unthrottled and with a 4× and 6× CPU
// throttle (CDP Emulation.setCPUThrottlingRate) as a phone-class stand-in. Feature vectors are synthetic: this
// measures compute time only, not accuracy.
//
// Usage: npx vite --port 4410 --strictPort &
//        node scripts/perf/measure-personal-train.mjs http://localhost:4410/
import { chromium, devices } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:4410/';

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['Pixel 7'] });
const page = await ctx.newPage();
await page.goto(BASE);
const cdp = await ctx.newCDPSession(page);
const rows = [];
for (const chords of [11, 21]) {
  for (const rate of [1, 4, 6]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const ms = await page.evaluate(
      async ({ base, chords }) => {
        const mod = await import(`${base}src/audio/listen/personal/train.ts`);
        const ids = ['em-open', 'em7-open', 'dsus2-open', 'd-open', 'dsus4-open', 'am-open', 'am7-open', 'a-open', 'g-open', 'cmaj7-open', 'c-open', 'e-open', 'e7-open', 'g-easy', 'gb-open', 'd7-open', 'dfs-full', 'dfs-partial', 'asus2-open', 'bm7-open', 'bm7-d'].slice(0, chords);
        let seed = 7;
        const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        const ex = [];
        ids.forEach((id, c) => {
          for (let n = 0; n < 8; n++) ex.push({ label: id, features: Array.from({ length: 77 }, (_, i) => (i % 21 === c ? 1 : 0.05 * rnd())) });
        });
        for (let n = 0; n < 14; n++) ex.push({ label: 'other', features: Array.from({ length: 77 }, () => rnd()) });
        const t0 = performance.now();
        mod.trainPersonalModel(ex);
        return performance.now() - t0;
      },
      { base: BASE, chords },
    );
    rows.push({ chords, examples: chords * 8 + 14, throttle: `${rate}×`, ms: Math.round(ms) });
  }
}
console.table(rows);
await browser.close();
