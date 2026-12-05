// Contrast, measured on the rendered page rather than on the stylesheet. A rule can look right in
// source and still leave a pale label on a bright band, because the colour that ends up behind the
// text comes from an ancestor, an inherited token and the cascade together. So this opens the built
// page, walks every visible text node, resolves the background it actually sits on, and reports the
// ones a reader cannot read.
//
// The repair is part of the same pass: each failure gets the ink token for the surface it sits on,
// the page is re-rendered, and anything still failing is a build failure rather than a note.
import { chromium } from 'playwright';

const parse = (value) => {
  const m = String(value || '').match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(',').map((n) => Number(n.trim()));
  return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
};
const lum = ({ r, g, b }) => {
  const f = (c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const hexOf = ({ r, g, b }) => `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;

const SCAN = () => {
  const parse = (value) => {
    const m = String(value || '').match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(',').map((n) => Number(n.trim()));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const lum = ({ r, g, b }) => {
    const f = (c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const path = (el) => {
    const parts = [];
    let e = el;
    for (let i = 0; i < 3 && e && e.tagName && e.tagName !== 'BODY'; i += 1) {
      const cls = [...e.classList].filter((c) => !/^(is|has)-/.test(c)).slice(0, 1);
      parts.unshift(`${e.tagName.toLowerCase()}${cls.length ? `.${cls[0]}` : ''}`);
      e = e.parentElement;
    }
    return parts.join(' ');
  };
  const bgOf = (el) => {
    let e = el;
    while (e) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c.a > 0.9) return c;
      e = e.parentElement;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };
  const out = [];
  const seen = new Set();
  for (const el of document.querySelectorAll('body *')) {
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (!hasText) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.5) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const fg = parse(cs.color);
    if (!fg || fg.a < 0.5) continue;
    const bg = bgOf(el);
    const c = ratio(fg, bg);
    const size = parseFloat(cs.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
    const need = large ? 3 : 4.5;
    if (c >= need) continue;
    const sel = path(el);
    if (seen.has(sel)) continue;
    seen.add(sel);
    out.push({ selector: sel, text: el.textContent.trim().slice(0, 60), color: `rgb(${fg.r}, ${fg.g}, ${fg.b})`, bg: `rgb(${bg.r}, ${bg.g}, ${bg.b})`, ratio: Math.round(c * 100) / 100, need });
  }
  return out;
};

// Open a built page and report every text node that fails WCAG AA against the surface it sits on.
export async function scanContrast(pageUrl) {
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(pageUrl, { waitUntil: 'load' });
    await page.waitForTimeout(300);
    const failures = await page.evaluate(SCAN);
    return failures;
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

// The ink a failure should take: the brand ink on the brand colour, otherwise the page's own ink or
// paper, whichever reads on the surface it found.
export function inkFor(background, { accent = null } = {}) {
  const bg = parse(background);
  if (!bg) return 'var(--ink)';
  if (accent) {
    const a = parse(accent.startsWith('#')
      ? `rgb(${parseInt(accent.slice(1, 3), 16)}, ${parseInt(accent.slice(3, 5), 16)}, ${parseInt(accent.slice(5, 7), 16)})`
      : accent);
    // Same surface, not a contrast ratio: two equal colours have a ratio of 1, so comparing the
    // ratio to a small number never matches and the brand ink is never chosen.
    if (a && Math.abs(a.r - bg.r) <= 2 && Math.abs(a.g - bg.g) <= 2 && Math.abs(a.b - bg.b) <= 2) {
      return 'var(--accent-ink)';
    }
  }
  return lum(bg) > 0.35 ? 'var(--ink)' : 'var(--paper)';
}

// Turn failures into the smallest stylesheet that fixes them, and report what was written.
export function repairCss(failures, { accent = null } = {}) {
  const rules = failures.map((f) => `${f.selector} { color: ${inkFor(f.bg, { accent })}; }`);
  return { css: rules.length ? `/* contrast repairs, measured on the built page */\n${rules.join('\n')}` : '', rules };
}

export const contrastOf = (a, b) => ratio(parse(a), parse(b));
export { hexOf };
