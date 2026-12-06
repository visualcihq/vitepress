// Screenshots pages of a static site build for VisualCI.
// usage: node shoot-static.mjs <site dir> <out dir> <pages.json>
// pages.json: [{"name": "guide/markdown", "path": "/guide/markdown", "widths": [1440]}, ...]
// ("widths" is optional: it limits a page to some of the widths, e.g. for a page too long
// for a phone screenshot: WebKit can't take one over 32767 px)
// Each page: full-page screenshots at 1440 (desktop) and 390 (phone) wide, light and dark
// (the site follows prefers-color-scheme). Only the local build loads; animations are off,
// Math.random and the clock are fixed, so two runs of the same commit give the same images.
// env: WIDTHS (default 1440,390), MODES (default light,dark), HIDE (CSS selectors to hide),
//      BROWSERS (default chromium; e.g. chromium,webkit: each browser's shots go under <out>/<browser>/)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const handler = require('serve-handler');
const playwright = require('playwright');

const [siteDir, outDir, pagesFile] = process.argv.slice(2);
const pages = JSON.parse(fs.readFileSync(pagesFile, 'utf8'));
const widths = (process.env.WIDTHS || '1440,390').split(',').map(Number);
const modes = (process.env.MODES || 'light,dark').split(',');
const hide = process.env.HIDE || '';
const server = http.createServer((req, res) => handler(req, res, { public: siteDir, cleanUrls: true }));
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browsers = (process.env.BROWSERS || 'chromium').split(',');
let n = 0, failed = 0;
for (const browserName of browsers) {
const browser = await playwright[browserName].launch();
const base = browsers.length > 1 ? path.join(outDir, browserName) : outDir;
for (const width of widths) for (const mode of modes) {
  const phone = width < 600;
  const ctx = await browser.newContext({
    viewport: { width, height: phone ? 844 : 900 }, deviceScaleFactor: 1,
    isMobile: phone && browserName !== 'firefox', hasTouch: phone, reducedMotion: 'reduce', colorScheme: mode,
  });
  await ctx.addInitScript(() => { let s = 42; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; });
  await ctx.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
  await ctx.clock.install({ time: new Date('2030-01-15T15:00:00Z') });
  const page = await ctx.newPage();
  for (const { name, path: p, widths: only } of pages) {
    if (only && !only.includes(width)) continue;
    try {
      await page.goto(origin + p, { waitUntil: 'networkidle' });
      await page.addStyleTag({ content: `*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}${hide ? `${hide}{visibility:hidden!important}` : ''}` });
      await page.evaluate(async () => {
        await document.fonts.ready;
        for (const img of document.images) { img.loading = 'eager'; if (!img.complete) await new Promise(r => { img.onload = img.onerror = r; }); }
      });
      await page.waitForTimeout(300);
      const file = path.join(base, name, `${width}-${mode}.png`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await page.screenshot({ path: file, fullPage: true, animations: 'disabled', caret: 'hide' });
      n++;
    } catch (e) { failed++; console.error(browserName, name, width, mode, e.message.split('\n')[0]); }
  }
  await ctx.close();
}
await browser.close();
}
server.close();
console.log(`${n} screenshots, ${failed} failed`);
if (failed) process.exitCode = 1;
