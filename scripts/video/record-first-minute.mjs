// Records the guitar-only first minute (docs/game/final/first-minute.webm) at 390 × 844.
//
//   npm run build && npx vite preview --port 4951 --strictPort &
//   node scripts/video/record-first-minute.mjs http://localhost:4951/ docs/game/final/first-minute.webm
//
// The guitar is the scripted listener (window.__HARMONIA_LISTEN_HOOK__), so the video has no sound; a caption pill
// says what the guitar just played. Frames come from a CDP screencast and are encoded to VP9 WebM with the ffmpeg
// that Playwright installs (FFMPEG=/path/to/ffmpeg overrides it). No new dependency.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:4951/';
const OUT = process.argv[3] ?? 'docs/game/final/first-minute.webm';
const FPS = 12;

function findFfmpeg() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  const root = join(homedir(), 'Library/Caches/ms-playwright');
  const alt = join(homedir(), '.cache/ms-playwright');
  for (const dir of [root, alt]) {
    if (!existsSync(dir)) continue;
    for (const d of readdirSync(dir).filter((n) => n.startsWith('ffmpeg')).sort().reverse()) {
      for (const bin of ['ffmpeg-mac', 'ffmpeg-linux', 'ffmpeg']) if (existsSync(join(dir, d, bin))) return join(dir, d, bin);
    }
  }
  return 'ffmpeg';
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
await context.addInitScript(() => {
  window.__HARMONIA_LISTEN_HOOK__ = { result: 'granted' };
});
const page = await context.newPage();

// Screencast: keep every frame with its timestamp, then resample to a constant frame rate.
const frames = [];
const cdp = await context.newCDPSession(page);
cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
  frames.push({ t: metadata.timestamp, data });
  await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined);
});

const wait = (ms) => page.waitForTimeout(ms);
const live = () => page.locator('[data-testid="game-world"][data-listening="live"]').waitFor({ timeout: 8000 });
const listener = (fn, arg) => page.evaluate(fn, arg);
const pluck = async (midi) => {
  await live();
  await listener((m) => window.__HARMONIA_LISTEN_HOOK__.listener.pluck(m), midi);
};
const hear = async (o) => {
  await live();
  await listener((opts) => window.__HARMONIA_LISTEN_HOOK__.listener.heard(opts), o);
};
const play = async (id) => {
  await live();
  await listener((chord) => {
    const l = window.__HARMONIA_LISTEN_HOOK__.listener;
    l.heard({ identified: chord, margin: 0.5, verdict: l.expectation === chord ? 'match' : 'not-yet' });
  }, id);
};
const caption = (text) =>
  page.evaluate((t) => {
    let el = document.getElementById('video-caption');
    if (!el) {
      el = document.createElement('div');
      el.id = 'video-caption';
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText =
        'position:fixed;left:50%;top:46%;transform:translate(-50%,-50%);z-index:9999;pointer-events:none;padding:6px 14px;' +
        'border-radius:999px;background:rgb(7 13 24/0.85);border:1px solid #d9a441;color:#f6ead2;' +
        'font:600 15px/1.3 system-ui,sans-serif;white-space:nowrap;transition:opacity .3s';
      document.body.appendChild(el);
    }
    el.textContent = t;
    el.style.opacity = t ? '1' : '0';
  }, text);
const say = async (text, ms) => {
  await caption(text);
  await wait(ms);
  await caption('');
};
const chord = () => page.locator('#world-current-chord').textContent();

await page.goto(BASE);
await page.getByTestId('game-world').waitFor();
await wait(1200);
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: 390, maxHeight: 844, everyNthFrame: 1 });
await wait(1800);
await say('One tap per session (the browser needs it)', 1400);
const box = await page.getByTestId('title').boundingBox();
await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
await live();
await wait(1400);
const names = ['low E', 'A', 'D', 'G', 'B', 'high E'];
for (const [i, midi] of [40, 45, 50, 55, 59, 64].entries()) {
  await caption(`Guitar: pluck the ${names[i]} string`);
  await pluck(midi);
  await wait(850);
}
await caption('');
await wait(1800);
await caption('Guitar: strum Em');
await hear({ verdict: 'match', expectedId: 'em-open' });
await page.waitForFunction(() => document.querySelector('#world-current-chord')?.textContent === 'Em');
await wait(1500);
await caption('');
await wait(4200); // the Hummer sings
await caption('Guitar: strum Em7 (lift one finger)');
await play('em7-open');
await page.waitForFunction(() => document.querySelector('#world-current-chord')?.textContent === 'Em7');
await wait(1500);
await caption('');
await wait(3200);
await caption('Guitar: strum D (cross the sky-bridge)');
await play('d-open');
await page.getByRole('heading', { level: 1, name: 'Lantern Bridge' }).waitFor({ state: 'attached', timeout: 8000 });
await wait(1500);
await caption('');
await wait(2600);
for (const [id, name] of [
  ['dsus2-open', 'Dsus2'],
  ['d-open', 'D'],
  ['dsus4-open', 'Dsus4'],
]) {
  await caption(`Guitar: strum ${name}`);
  await play(id);
  await wait(2500);
}
await caption('');
await wait(2400);
await caption('Guitar: Dsus4 again keeps it as the ending');
await hear({ verdict: 'match', expectedId: 'dsus4-open' });
await wait(2200);
await caption('');
await wait(2400);
console.log(`ended on ${await chord()}`);
await cdp.send('Page.stopScreencast');
await browser.close();

// Constant frame rate: at each tick, the latest frame received so far.
const t0 = frames[0].t;
const end = frames[frames.length - 1].t;
const ticks = Math.ceil((end - t0) * FPS) + 1;
const ff = spawn(
  findFfmpeg(),
  ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', 'pipe:0', '-an', '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '42', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', '-pix_fmt', 'yuv420p', OUT],
  { stdio: ['pipe', 'inherit', 'inherit'] },
);
let k = 0;
for (let i = 0; i < ticks; i += 1) {
  const t = t0 + i / FPS;
  while (k + 1 < frames.length && frames[k + 1].t <= t) k += 1;
  if (!ff.stdin.write(Buffer.from(frames[k].data, 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
}
ff.stdin.end();
const code = await new Promise((r) => ff.on('close', r));
console.log(`${frames.length} screencast frames → ${ticks} frames at ${FPS} fps (${(ticks / FPS).toFixed(1)} s) → ${OUT} (ffmpeg exit ${code})`);
