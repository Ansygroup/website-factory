// The page, walked like a visitor walks it. Every other check in this factory reads the page; this one
// opens it in a browser, clicks what can be clicked, and listens for the errors a reader would hit and
// nobody would see in the source.
//
// It is a build gate, not a report: a console error, an anchor that points at nothing, a link to a
// file the build did not produce, or a form with nowhere to send its answers fails the build.
import { chromium } from 'playwright';
import { existsSync, createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { join } from 'node:path';

const INTERNAL = (href) => href && !/^(https?:|mailto:|tel:|#|data:)/i.test(href);

// A page opened from file:// is not the page a visitor gets: fonts are blocked by CORS, relative
// paths resolve differently, and the gate would fail on things that only happen without a server. The
// scan serves the build over http on a loopback port, which is what the browser does in production.
function serve(rootDir) {
  const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url || '/').split('?')[0]);
    let file = join(rootDir, path);
    try { if (statSync(file).isDirectory()) file = join(file, 'index.html'); } catch { res.writeHead(404); res.end('not found'); return; }
    if (!existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

export async function scanBehaviour(pageUrl, { rootDir = null, viewport = { width: 1440, height: 900 } } = {}) {
  // When the caller hands over a build directory, serve it and walk the served page.
  let local = null;
  if (rootDir) {
    local = await serve(rootDir);
    const rel = pageUrl.split('/').slice(-1)[0] || 'index.html';
    pageUrl = `http://127.0.0.1:${local.port}/${rel}`;
  }
  const consoleErrors = [];
  const pageErrors = [];
  const deadAnchors = [];
  const missingFiles = [];
  const forms = [];
  let clicked = 0;
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport });
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 200)); });
    page.on('pageerror', (err) => pageErrors.push(String(err.message || err).slice(0, 200)));
    await page.goto(pageUrl, { waitUntil: 'load' });
    await page.waitForTimeout(400);

    const links = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.getAttribute('href'), text: a.textContent.trim().slice(0, 40) })));
    const ids = await page.evaluate(() => [...document.querySelectorAll('[id]')].map((el) => el.id));
    const idSet = new Set(ids);
    for (const link of links) {
      if (link.href.startsWith('#') && link.href.length > 1 && !idSet.has(link.href.slice(1))) {
        deadAnchors.push(`${link.href} ("${link.text}")`);
      } else if (INTERNAL(link.href) && rootDir) {
        const target = join(rootDir, link.href.split('#')[0].split('?')[0]);
        if (!existsSync(target)) missingFiles.push(`${link.href} ("${link.text}")`);
      }
    }

    // A form with nowhere to send its answers is a dead end dressed as a booking.
    const formInfo = await page.evaluate(() => [...document.querySelectorAll('form')].map((f) => ({
      action: f.getAttribute('action') || '',
      method: (f.getAttribute('method') || 'get').toLowerCase(),
      fields: f.querySelectorAll('input, select, textarea').length,
      label: (f.closest('section')?.id || f.className || 'form')
    })));
    for (const f of formInfo) forms.push({ ...f, stores: /^https?:\/\//i.test(f.action) });

    const count = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll('a[href^="#"], button:not([type="submit"]), summary, [role="button"]')];
      nodes.forEach((el, i) => el.setAttribute('data-qa-click', String(i)));
      return nodes.length;
    });
    for (let i = 0; i < Math.min(count, 12); i += 1) {
      try {
        const el = page.locator(`[data-qa-click="${i}"]`).first();
        if (await el.count()) { await el.click({ timeout: 1500 }); clicked += 1; }
      } catch { /* an element that will not click is caught by its own gate, not by this loop */ }
    }
    await page.waitForTimeout(300);
    // Motion is measured in two browsers: one that allows it, one that asked for less. The page must
    // animate in the first and stand still, complete, in the second. A factory that only checked the
    // first would ship a page that hides its content from anyone with reduced motion set.
    const motion = { engine: false, applied: false, reducedApplied: false, hiddenWhenReduced: [], reducedVisible: 0 };
    try {
      const allowed = await browser.newPage({ viewport, reducedMotion: 'no-preference' });
      await allowed.goto(pageUrl, { waitUntil: 'load' });
      await allowed.waitForTimeout(1200);
      motion.engine = await allowed.evaluate(() => Boolean(window.Motion || window.motion));
      motion.applied = await allowed.evaluate(() => window.__motionApplied === true);
      // The hero library has to move the photographs, not just be loaded next to them.
      motion.carouselPresent = await allowed.evaluate(() => Boolean(document.querySelector('.hero__carousel .embla__container')));
      if (motion.carouselPresent) {
        const before = await allowed.evaluate(() => document.querySelector('.embla__container').style.transform || 'none');
        await allowed.click('[data-embla-next]').catch(() => {});
        await allowed.waitForTimeout(600);
        const after = await allowed.evaluate(() => document.querySelector('.embla__container').style.transform || 'none');
        motion.carouselMoved = before !== after;
      }
      await allowed.close();
      const still = await browser.newPage({ viewport, reducedMotion: 'reduce' });
      await still.goto(pageUrl, { waitUntil: 'load' });
      await still.waitForTimeout(500);
      motion.reducedApplied = await still.evaluate(() => window.__motionApplied === true);
      const probe = await still.evaluate(() => {
        const hidden = [...document.querySelectorAll('main *')].filter((el) => {
          const s = getComputedStyle(el);
          return (s.opacity === '0' || s.visibility === 'hidden') && el.textContent.trim().length > 0 && !el.matches('script,style');
        }).map((el) => `${el.tagName.toLowerCase()}.${String(el.className || '').split(' ')[0] || 'x'}`);
        const visible = [...document.querySelectorAll('main p, main h1, main h2, main li')].filter((el) => {
          const s = getComputedStyle(el);
          return s.opacity !== '0' && s.visibility !== 'hidden' && el.getBoundingClientRect().height > 0;
        }).length;
        return { hidden: hidden.slice(0, 4), visible };
      });
      motion.hiddenWhenReduced = probe.hidden;
      motion.reducedVisible = probe.visible;
      await still.close();
    } catch (error) {
      motion.error = String(error.message || error).slice(0, 200);
    }
    return { consoleErrors, pageErrors, deadAnchors, missingFiles, forms, clicked, links: links.length, motion };
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (local) await new Promise((resolve) => local.server.close(resolve));
  }
}
