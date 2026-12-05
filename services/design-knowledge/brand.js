// What colour a business's own site actually shows. The order is by strength of evidence:
//
//   1. the page's theme-color, which is the site stating its colour in one attribute
//   2. the rendered page, because the colour a visitor sees is a painted area, not a declaration:
//      the largest saturated background in the top of the page is what the site looks like
//   3. the site's own stylesheet, named custom properties first, then the most painted colour
//   4. the fills in the business's logo, which is the weakest signal: a mark is often drawn in black
//
// A template's palette is never a source. Only the business's own site is read, and the reason is
// recorded with the colour so a wrong read is visible rather than silent.

export const hexToHsl = (hex) => {
  const v = String(hex).replace('#', '');
  const full = v.length === 3 ? v.split('').map((c) => c + c).join('') : v.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return { s, l };
};

const isBrandLike = (hex) => {
  const { s, l } = hexToHsl(hex);
  return s >= 0.25 && l >= 0.12 && l <= 0.9;
};

// The colour of the largest painted area near the top of the rendered page. This is the closest thing
// to "the colour of the site" that exists: it is what covers the most pixels above the fold.
export async function brandFromRender(url, { timeoutMs = 25000 } = {}) {
  let browser;
  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await page.waitForTimeout(1200);
    const areas = await page.evaluate(() => {
      const hsl = (r, g, b) => {
        const [rr, gg, bb] = [r / 255, g / 255, b / 255];
        const max = Math.max(rr, gg, bb); const min = Math.min(rr, gg, bb);
        const l = (max + min) / 2; const d = max - min;
        return { s: d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), l };
      };
      const out = {};
      const els = [...document.querySelectorAll('body *')].slice(0, 3000);
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width < 60 || r.height < 24 || r.top > 900 || r.bottom < 0) continue;
        const cs = getComputedStyle(el);
        const bg = cs.backgroundColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
        if (bg && !(bg[4] !== undefined && Number(bg[4]) < 0.5)) {
          const { s, l } = hsl(+bg[1], +bg[2], +bg[3]);
          if (s >= 0.25 && l >= 0.12 && l <= 0.9) {
            const hex = `#${[bg[1], bg[2], bg[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
            out[hex] = (out[hex] || 0) + r.width * r.height;
          }
        }
        // A text-only accent (a coloured heading or button label) counts for less than painted area.
        const fg = cs.color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
        if (fg) {
          const { s, l } = hsl(+fg[1], +fg[2], +fg[3]);
          if (s >= 0.35 && l >= 0.15 && l <= 0.75) {
            const hex = `#${[fg[1], fg[2], fg[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
            out[hex] = (out[hex] || 0) + r.width * Math.min(r.height, 40) * 0.25;
          }
        }
      }
      return out;
    });
    const ranked = Object.entries(areas).sort((a, b) => b[1] - a[1])[0];
    if (ranked && ranked[1] > 2000) {
      return { color: ranked[0], source: 'largest painted area near the top of the rendered business site' };
    }
    return null;
  } catch {
    return null;
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

// The site's own stylesheet, when it can be read without a browser.
export async function brandFromCss(html, pageUrl, grab) {
  const inline = [...String(html).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
  const sheets = inline ? [{ name: 'inline styles on the business site', css: inline }] : [];
  const hrefs = [...String(html).matchAll(/<link[^>]+href=["']([^"']+\.css[^"']*)["']/gi)].map((m) => m[1]);
  for (const href of hrefs.slice(0, 4)) {
    let absolute;
    try { absolute = new URL(href, pageUrl).toString(); } catch { continue; }
    const css = await grab(absolute);
    if (css) sheets.push({ name: absolute.split('?')[0].split('/').pop(), css });
  }
  const named = [];
  for (const sheet of sheets) {
    for (const m of sheet.css.matchAll(/--([\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)) {
      const prop = m[1].toLowerCase();
      if (!/(brand|primary|accent|main|theme|secondary)/.test(prop)) continue;
      if (!isBrandLike(m[2])) continue;
      named.push({ color: m[2].toLowerCase(), prop: `--${m[1]}`, sheet: sheet.name });
    }
  }
  if (named.length) {
    const first = named[0];
    return { color: first.color, source: `CSS variable ${first.prop} in ${first.sheet}` };
  }
  for (const sheet of sheets) {
    const counts = new Map();
    for (const m of sheet.css.matchAll(/#([0-9a-fA-F]{6})\b/g)) {
      const hex = `#${m[1].toLowerCase()}`;
      if (!isBrandLike(hex)) continue;
      counts.set(hex, (counts.get(hex) || 0) + 1);
    }
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (ranked && ranked[1] >= 3) return { color: ranked[0], source: `most used colour in ${sheet.name} (${ranked[1]} times)` };
  }
  return null;
}
