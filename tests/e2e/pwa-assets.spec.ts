import { expect, test } from '@playwright/test';
import reactDomPkg from '../../node_modules/react-dom/package.json' with { type: 'json' };
import reactPkg from '../../node_modules/react/package.json' with { type: 'json' };
import schedulerPkg from '../../node_modules/scheduler/package.json' with { type: 'json' };
import wbCorePkg from '../../node_modules/workbox-core/package.json' with { type: 'json' };
import wbPrecachingPkg from '../../node_modules/workbox-precaching/package.json' with { type: 'json' };
import wbRoutingPkg from '../../node_modules/workbox-routing/package.json' with { type: 'json' };
import wbWindowPkg from '../../node_modules/workbox-window/package.json' with { type: 'json' };
import { currentChord, openApp } from './helpers';

// PWA install assets and the shipped license file (docs/adr/0010-pwa-update-policy.md; ARCHITECTURE "document
// licenses"). iOS ignores SVG manifest icons, so PNGs and an apple-touch-icon must exist and be precached.

/** Width and height from a PNG's IHDR chunk. */
function pngSize(bytes: Uint8Array): { width: number; height: number } {
  expect(String.fromCharCode(bytes[1]!, bytes[2]!, bytes[3]!)).toBe('PNG');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

test('manifest lists PNG icons (any + maskable) that exist with the declared sizes', async ({ page, request, baseURL }) => {
  await openApp(page);
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const manifestUrl = new URL(href!, baseURL);
  const manifest = (await (await request.get(manifestUrl.href)).json()) as { icons: ManifestIcon[] };

  const pngs = manifest.icons.filter((i) => i.type === 'image/png');
  expect(pngs.filter((i) => (i.purpose ?? 'any').split(' ').includes('any')).map((i) => i.sizes)).toEqual(
    expect.arrayContaining(['192x192', '512x512']),
  );
  expect(pngs.filter((i) => i.purpose?.split(' ').includes('maskable')).map((i) => i.sizes)).toContain('512x512');
  // The SVG must not be offered as maskable (its artwork exceeds the safe zone).
  expect(manifest.icons.filter((i) => i.type === 'image/svg+xml' && i.purpose?.includes('maskable'))).toEqual([]);

  for (const icon of pngs) {
    const res = await request.get(new URL(icon.src, manifestUrl).href);
    expect(res.ok(), icon.src).toBe(true);
    const { width, height } = pngSize(await res.body());
    expect(`${width}x${height}`, icon.src).toBe(icon.sizes);
  }
});

test('apple-touch-icon is a 180x180 PNG', async ({ page, request, baseURL }) => {
  await openApp(page);
  const href = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect(href).toBeTruthy();
  const res = await request.get(new URL(href!, baseURL).href);
  expect(res.ok()).toBe(true);
  expect(pngSize(await res.body())).toEqual({ width: 180, height: 180 });
});

test('third-party licenses ship with the app and match the installed runtime versions', async ({ request, baseURL }) => {
  const res = await request.get(new URL('third-party-licenses.txt', baseURL).href);
  expect(res.ok()).toBe(true);
  const text = await res.text();
  const shipped = [reactPkg, reactDomPkg, schedulerPkg, wbWindowPkg, wbCorePkg, wbPrecachingPkg, wbRoutingPkg];
  for (const { name, version } of shipped) {
    expect(text, `${name}@${version} is listed (regenerate with tests/e2e/tools/third-party-licenses.mjs)`).toContain(
      `- ${name} ${version} (MIT)`,
    );
  }
  expect(text).toContain('Permission is hereby granted, free of charge');
});

test('icons and the license file are precached and load offline', async ({ page, context, browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'Offline service-worker behaviour is verified on Chromium projects.');
  await openApp(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Wait until the precache holds the icons (install may still be filling it).
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const keys: string[] = [];
        for (const name of await caches.keys()) {
          for (const req of await (await caches.open(name)).keys()) keys.push(new URL(req.url).pathname);
        }
        return keys;
      }),
    )
    .toEqual(
      expect.arrayContaining([
        expect.stringMatching(/\/icon-192\.png$/),
        expect.stringMatching(/\/icon-512\.png$/),
        expect.stringMatching(/\/icon-maskable-512\.png$/),
        expect.stringMatching(/\/apple-touch-icon\.png$/),
        expect.stringMatching(/\/third-party-licenses\.txt$/),
      ]),
    );

  await context.setOffline(true);
  await page.reload();
  await expect(currentChord(page)).toHaveText('Em');
  const loaded = await page.evaluate(async (base) => {
    const res = await fetch(new URL('apple-touch-icon.png', base));
    return res.ok;
  }, baseURL!);
  expect(loaded).toBe(true);
  await context.setOffline(false);
});
