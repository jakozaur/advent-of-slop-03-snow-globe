// Takes a still of the running page: node scripts/shot.mjs <url> <out.png> [width] [height] [seconds] [js]
import { chromium } from 'playwright-core';

const [url, out, width = '1200', height = '630', seconds = '3', js = ''] = process.argv.slice(2);
if (!url || !out) {
  console.error('usage: node scripts/shot.mjs <url> <out.png> [width] [height] [seconds] [js]');
  process.exit(2);
}
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) }, deviceScaleFactor: 1 });
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => console.log(`[pageerror] ${e.message}`));
page.on('requestfailed', (r) => console.log(`[requestfailed] ${r.url()}`));
await page.goto(url);
await page.waitForFunction('window.__ready === true', null, { timeout: 60000 });
if (js) await page.evaluate(js);
await page.waitForTimeout(Number(seconds) * 1000);
await page.screenshot({ path: out });
await browser.close();
