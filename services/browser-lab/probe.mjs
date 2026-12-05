// Browser lab: a real Chromium run against the built site, served over a loopback HTTP server so
// fonts, relative links and navigation behave exactly as they will on a static host.
// Used by functional QA (navigation, console, overflow) and visual QA (screenshots).
import { readFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json'
};

function serve(root) {
  const server = createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    let rel = normalize(urlPath).replace(/^([/\\])+/, '');
    if (rel === '' || rel.endsWith('/')) rel = `${rel}index.html`;
    const abs = join(root, rel);
    if (!abs.startsWith(root) || !existsSync(abs) || statSync(abs).isDirectory()) {
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[extname(abs)] || 'application/octet-stream' });
    res.end(readFileSync(abs));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

const jobPath = process.argv[2];
if (!jobPath) {
  console.error('usage: node probe.mjs <job.json>');
  process.exit(2);
}
const job = JSON.parse(readFileSync(jobPath, 'utf8'));
mkdirSync(job.outDir, { recursive: true });

const { server, port } = await serve(job.siteDir);
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const results = [];
const screenshots = [];

for (const viewport of job.viewports) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    reducedMotion: viewport.reducedMotion ? 'reduce' : 'no-preference'
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 300)); });
  page.on('pageerror', (err) => consoleErrors.push(String(err).slice(0, 300)));

  for (const pagePath of job.pages) {
    const slug = pagePath.replace(/\.html$/, '') || 'index';
    const errorsBefore = consoleErrors.length;
    const url = `${base}/${pagePath}`;
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(400);

    const metrics = await page.evaluate(() => {
      const doc = document.documentElement;
      const h1s = [...document.querySelectorAll('h1')].map((el) => el.textContent.trim().slice(0, 160));
      return {
        title: document.title,
        lang: doc.lang,
        dir: doc.dir,
        h1Count: h1s.length,
        h1Text: h1s[0] || '',
        scrollWidth: doc.scrollWidth,
        innerWidth: window.innerWidth,
        overflowPx: Math.max(0, doc.scrollWidth - window.innerWidth),
        navLinks: [...document.querySelectorAll('.nav a')].map((a) => a.getAttribute('href')),
        hasSkipLink: Boolean(document.querySelector('.skip')),
        fontsLoaded: document.fonts ? document.fonts.status : 'unknown',
        bodyTextLength: document.body.innerText.trim().length
      };
    });

    const navigation = { checked: 0, failures: [] };
    if (job.mode === 'smoke' && metrics.navLinks.length) {
      for (const href of metrics.navLinks) {
        if (!href || href.startsWith('#') || href.startsWith('http') || href === pagePath) continue;
        navigation.checked += 1;
        try {
          await page.goto(url, { waitUntil: 'load', timeout: 15000 });
          await page.click(`.nav a[href="${href}"]`, { timeout: 5000 });
          await page.waitForURL(`**/${href}`, { timeout: 10000 });
        } catch (err) {
          navigation.failures.push(`nav link ${href}: ${String(err.message).split('\n')[0].slice(0, 160)}`);
        }
      }
    }

    if (job.mode === 'shots') {
      // Capture the composed state: reveal-on-scroll elements are forced visible so a full-page
      // screenshot shows the page as a reader sees it, not a half-hidden first frame.
      await page.evaluate(() => {
        document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible'));
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(350);
      const file = join(job.outDir, `${slug}-${viewport.name}.png`);
      await page.screenshot({ path: file, fullPage: true });
      screenshots.push({ file, page: pagePath, viewport: viewport.name, width: viewport.width, height: viewport.height });
    }

    results.push({
      page: pagePath, viewport: viewport.name, width: viewport.width, height: viewport.height,
      url, metrics, navigation, consoleErrors: consoleErrors.slice(errorsBefore)
    });
  }
  await context.close();
}

await browser.close();
server.close();
process.stdout.write(JSON.stringify({ ok: true, mode: job.mode, base, results, screenshots }, null, 2));
