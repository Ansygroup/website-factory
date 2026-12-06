// Screenshot every built preview: one mobile full-page and one desktop full-page.
// Scrolls the page first so lazy images load, then hides the fixed mobile call bar
// (it is position:fixed, so it would otherwise sit over the middle of a stitched capture).
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const outDir = process.env.SHOT_DIR || '/downloads/preview-shots';
fs.mkdirSync(outDir, { recursive: true });

const slugs = process.argv.slice(2).length
  ? process.argv.slice(2)
  : fs
      .readdirSync(new URL('./clients', import.meta.url))
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(fs.readFileSync(new URL(`./clients/${f}`, import.meta.url), 'utf8')).slug);

const browser = await chromium.launch();
for (const slug of slugs) {
  const url = `file://${path.resolve(new URL(`../preview/${slug}/index.html`, import.meta.url).pathname)}`;
  for (const [label, width, height] of [
    ['mobile', 390, 844],
    ['desktop', 1440, 900],
  ]) {
    const ctx = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: label === 'mobile' ? 2 : 1,
      reducedMotion: 'reduce',
      isMobile: label === 'mobile',
      hasTouch: label === 'mobile',
    });
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'load' });
    // walk the page so every lazy image is requested, then return to the top
    await page.evaluate(async () => {
      const step = window.innerHeight * 0.8;
      for (let y = 0; y < document.body.scrollHeight; y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
      window.scrollTo(0, 0);
      await new Promise((r) => setTimeout(r, 300));
    });
    await page.waitForLoadState('networkidle');
    const broken = await page.evaluate(() =>
      [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.getAttribute('src'))
    );
    // the mobile call bar is position:fixed and would land mid-page in a stitched capture
    await page.evaluate(() => {
      const bar = document.querySelector('.callbar');
      if (bar) { bar.dataset.prev = bar.style.display || ''; bar.style.display = 'none'; }
    });
    await page.screenshot({ path: path.join(outDir, `${slug}-${label}.png`), fullPage: true });
    if (label === 'mobile') {
      // one true viewport capture, call bar included, for checking the sticky bar
      await page.evaluate(() => {
        const bar = document.querySelector('.callbar');
        if (bar) bar.style.display = bar.dataset.prev || '';
      });
      await page.screenshot({ path: path.join(outDir, `${slug}-mobile-viewport.png`), fullPage: false });
    }
    const dims = await page.evaluate(() => ({
      h: document.documentElement.scrollHeight,
      w: document.documentElement.scrollWidth,
      vw: window.innerWidth,
    }));
    console.log(label.padEnd(8), slug.padEnd(24), JSON.stringify(dims), 'overflowX:', dims.w > dims.vw, 'broken:', broken);
    await ctx.close();
  }
}
await browser.close();
