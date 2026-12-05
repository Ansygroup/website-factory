import { mkdirSync, writeFileSync, readFileSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';

const FONT_DIR = new URL('./fonts/', import.meta.url).pathname;

// Deterministic renderer for the static_story_v1 stack preset. It turns a brief, the selected
// Design DNA and the UX blueprint into real, responsive, accessible static pages. Nothing here
// calls a model: the design decisions arrive as typed artifacts, this code renders them.
export function renderSite({ brief, requirements, profile, ux, strategy, outDir, baseUrl = '/', generatedAt, photos }) {
  const pack = brief.contentPack || {};
  const dna = profile.dna;
  const brand = pack.brand || { name: brief.name, latin: '', tagline: '', city: '' };
  const pages = (ux?.pages || []).map((p) => p.slug);
  const files = [];

  const write = (relPath, content) => {
    const abs = join(outDir, relPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
    files.push({ path: relPath, bytes: Buffer.byteLength(content) });
  };

  // Self-hosted webfonts: the site makes no third-party requests at all.
  cpSync(FONT_DIR, join(outDir, 'assets/fonts'), { recursive: true, filter: (src) => { const base = src.split('/').pop(); return !base.includes('.') || base.endsWith('.woff2') || base.startsWith('LICENSE-'); } });
  write('assets/fonts.css', readFileSync(join(FONT_DIR, 'fonts.css'), 'utf8'));
  write('assets/styles.css', styles({ dna, pack }));
  write('assets/site.js', SITE_JS);
  write('favicon.svg', FAVICON(dna));
  write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${abs(baseUrl, 'sitemap.xml')}\n`);

  const nav = [
    { slug: 'index', label: 'الرئيسية', href: 'index.html' },
    { slug: 'menu', label: 'القائمة', href: 'menu.html' },
    { slug: 'story', label: 'الحكاية', href: 'story.html' },
    { slug: 'visit', label: 'زورنا', href: 'visit.html' }
  ].filter((item) => pages.includes(item.slug) || item.slug === 'index');

  const has = (slug) => pages.includes(slug) || (!pages.length && slug === 'index');
  const photoImages = (photos?.images || []).filter((img) => (img.derivatives || []).length);
  const ctx = { dna, pack, brand, nav, brief, baseUrl, generatedAt, has, photos: photoImages };

  if (pages.includes('index') || !pages.length) {
    write('index.html', page({ ctx, slug: 'index', title: `${brand.name} — ${pack.tagline || brief.name}`, description: pack.meta?.description || brief.business.slice(0, 150), body: homeBody(ctx) }));
  }
  if (pages.includes('menu')) write('menu.html', page({ ctx, slug: 'menu', title: `القائمة — ${brand.name}`, description: pack.menu?.lede || 'القائمة الكاملة.', body: menuBody(ctx) }));
  if (pages.includes('story')) write('story.html', page({ ctx, slug: 'story', title: `الحكاية — ${brand.name}`, description: pack.story?.lede || 'من أين بدأنا.', body: storyBody(ctx) }));
  if (pages.includes('visit')) write('visit.html', page({ ctx, slug: 'visit', title: `زورنا — ${brand.name}`, description: pack.visit?.lede || 'العنوان والمواعيد.', body: visitBody(ctx) }));
  write('404.html', page({ ctx, slug: '404', title: `الصفحة غير موجودة — ${brand.name}`, description: `الرابط الذي فتحته غير موجود في موقع ${brand.name}. ارجع إلى الصفحة الرئيسية أو افتح القائمة.`, body: notFoundBody(ctx) }));

  const urls = files.filter((f) => f.path.endsWith('.html') && f.path !== '404.html').map((f) => f.path);
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${abs(baseUrl, u)}</loc><lastmod>${(generatedAt || new Date().toISOString()).slice(0, 10)}</lastmod></url>`).join('\n')}\n</urlset>\n`);

  return { files, pages: urls, bytes: files.reduce((sum, f) => sum + f.bytes, 0) };
}

// Real photography, referenced from the local derivatives the photo curator wrote into the site.
// Every image carries its licence and author into the page: attribution is part of the licence.
function picture(img, { kind = 'hero', sizes = '100vw', priority = false, alt } = {}) {
  const files = (img?.derivatives || []).filter((f) => f.kind === kind).sort((a, b) => a.width - b.width);
  if (!files.length) return '';
  const widest = files[files.length - 1];
  const [rw, rh] = String(widest.ratio || '3:2').split(':').map(Number);
  const height = Math.round(widest.width * ((rh || 2) / (rw || 3)));
  const src = files[Math.min(files.length - 1, 1)].path;
  const srcset = files.map((f) => `assets/photos/${f.path} ${f.width}w`).join(', ');
  return `<img src="assets/photos/${src}" srcset="${srcset}" sizes="${sizes}" width="${widest.width}" height="${height}" alt="${esc(alt || img.alt || img.title)}" style="aspect-ratio:${rw}/${rh}"${priority ? ' fetchpriority="high"' : ' loading="lazy" decoding="async"'}>`;
}

function credit(img) {
  if (!img) return '';
  const licence = img.licenceUrl
    ? `<a href="${esc(img.licenceUrl)}" rel="license noopener noreferrer">${esc(img.licence)}</a>`
    : esc(img.licence);
  return `<figcaption>صورة: <a href="${esc(img.sourceUrl)}" rel="noopener noreferrer">${esc(img.author)}</a> · ${licence} · ${esc(img.source)}</figcaption>`;
}

function abs(base, path) {
  if (!base || base === '/') return path;
  return `${base.replace(/\/$/, '')}/${path}`;
}

/* ------------------------------------------------------------------ css */

function styles({ dna, pack }) {
  const p = dna.palette;
  const t = dna.type;
  const s = dna.space;
  const m = dna.motion;
  const dir = pack.dir === 'ltr' ? 'ltr' : 'rtl';
  const side = dir === 'rtl' ? 'right' : 'left';
  const sideOpposite = dir === 'rtl' ? 'left' : 'right';
  // The type scale comes from the DNA: its own ratio, opened up to the display ceiling the ratio
  // band allows, so a hero headline lands at real poster scale instead of heading scale.
  const scale = (t.scale && t.scale.length >= 7) ? t.scale : [0.85, 1, 1.25, 1.6, 2.1, 2.8, 3.6];
  const dnaRatio = Math.pow(scale[scale.length - 1] / scale[1], 1 / (scale.length - 2));
  const ratio = Math.min(1.5, Math.max(1.3, Number((dnaRatio * 1.16).toFixed(3))));
  const anchorPx = 18;
  const rem = (px) => `${Number((px / 16).toFixed(4))}rem`;
  const scaleSteps = [0, 1, 2, 3, 4, 5].map((i) => `  --step-${i}: ${rem(anchorPx * Math.pow(ratio, i))};`).join('\n');

  return `/* Generated by Website Factory. Design DNA: ${dna.palette.ground} / ${dna.palette.accent}. */
:root {
  --ground: ${p.ground};
  --ground-2: ${shade(p.ground, -4)};
  --ink: ${p.ink};
  --ink-soft: ${mix(p.ink, p.ground, 0.28)};
  --muted: ${p.muted};
  --accent: ${p.accent};
  --support: ${p.support || p.accent};
  --rule: ${mix(p.ink, p.ground, 0.82)};
  --font-display: '${t.display}', 'Almarai', system-ui, sans-serif;
  --font-body: '${t.body}', 'IBM Plex Sans Arabic', system-ui, sans-serif;
  --unit: ${s.unit}px;
  --text-2xs: 0.75rem;
  --text-xs: 0.9375rem;
${scaleSteps}
  --motion: ${m.durationMs}ms;
  --ease: ${m.easing};
  --max: 1180px;
  --gutter: clamp(1.15rem, 4vw, 3.25rem);
  --radius: 2px;
  color-scheme: light;
}

*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; scroll-behavior: smooth; }
body {
  margin: 0;
  background: var(--ground);
  color: var(--ink);
  font-family: var(--font-body);
  font-size: var(--step-0);
  line-height: 1.75;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  overflow-x: hidden;
}
body::before {
  content: '';
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  opacity: 0.35;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)' opacity='0.055'/%3E%3C/svg%3E");
}
a { color: inherit; text-decoration-thickness: 1px; text-underline-offset: 0.28em; }
a:hover { color: var(--accent); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 1px; }
img, svg { max-width: 100%; display: block; }
h1, h2, h3 { font-family: var(--font-display); font-weight: 800; line-height: 1.08; letter-spacing: -0.015em; margin: 0; text-wrap: balance; }
h2 { font-size: var(--step-3); }
h3 { font-size: var(--step-1); font-weight: 700; letter-spacing: 0; }
p { margin: 0 0 1.05em; max-width: 62ch; }
.skip {
  position: absolute; inset-block-start: -100px; ${side}: 1rem; z-index: 50;
  background: var(--ink); color: var(--ground); padding: 0.7rem 1.1rem; border-radius: var(--radius);
  font-size: var(--text-xs); text-decoration: none;
}
.skip:focus { inset-block-start: 0.8rem; }
.wrap { width: 100%; max-width: var(--max); margin-inline: auto; padding-inline: var(--gutter); position: relative; z-index: 1; }

/* header */
.site-header { position: relative; z-index: 5; padding-block: calc(var(--unit) * 1.6) calc(var(--unit) * 1.1); }
.site-header .wrap { display: flex; align-items: center; justify-content: space-between; gap: var(--unit); flex-wrap: wrap; }
.wordmark { display: inline-flex; align-items: baseline; gap: 0.55rem; text-decoration: none; }
.wordmark strong { font-family: var(--font-display); font-size: var(--step-1); font-weight: 800; letter-spacing: -0.02em; }
.wordmark span { font-size: var(--text-2xs); letter-spacing: 0.24em; color: var(--muted); text-transform: uppercase; }
.nav { display: flex; align-items: center; gap: clamp(0.9rem, 2.4vw, 2rem); }
.nav a { font-size: var(--text-xs); text-decoration: none; color: var(--ink-soft); position: relative; padding-block: 0.25rem; }
.nav a::after {
  content: ''; position: absolute; inset-block-end: 0; inset-inline-start: 0; height: 1px; width: 100%;
  background: var(--accent); transform: scaleX(0); transform-origin: ${side};
  transition: transform var(--motion) var(--ease);
}
.nav a:hover::after, .nav a[aria-current='page']::after { transform: scaleX(1); }
.nav a[aria-current='page'] { color: var(--ink); }
.header-cta {
  display: inline-flex; align-items: center; gap: 0.5rem; text-decoration: none;
  border: 1px solid var(--ink); padding: 0.5rem 0.95rem; border-radius: var(--radius);
  font-size: var(--text-xs); transition: background var(--motion) var(--ease), color var(--motion) var(--ease);
}
.header-cta:hover { background: var(--ink); color: var(--ground); }

/* hero */
.hero { padding-block: clamp(2.5rem, 7vw, 5.5rem) clamp(2rem, 5vw, 4rem); }
.hero-grid { display: grid; gap: clamp(1.75rem, 4vw, 3.5rem); grid-template-columns: 1fr; align-items: end; }
.eyebrow { display: inline-flex; align-items: center; gap: 0.6rem; font-size: var(--text-2xs); letter-spacing: 0.18em; color: var(--muted); text-transform: uppercase; margin-block-end: 1.1rem; }
.eyebrow::before { content: ''; width: 2.2rem; height: 1px; background: var(--accent); display: inline-block; }
.hero h1 { font-size: var(--step-3); line-height: 0.98; letter-spacing: -0.03em; max-width: 18ch; text-wrap: balance; }
.page-title { font-size: var(--step-3); line-height: 1.02; letter-spacing: -0.025em; max-width: 22ch; }
.hero h1 em { font-style: normal; color: var(--accent); }
.hero .lede { font-size: var(--step-1); color: var(--ink-soft); margin-block: 1.4rem 2rem; max-width: 40ch; line-height: 1.6; }
.actions { display: flex; flex-wrap: wrap; gap: 0.8rem; }
.btn {
  display: inline-flex; align-items: center; gap: 0.6rem; text-decoration: none; font-size: var(--text-xs);
  padding: 0.85rem 1.4rem; border-radius: var(--radius); border: 1px solid var(--ink);
  transition: transform var(--motion) var(--ease), background var(--motion) var(--ease), color var(--motion) var(--ease);
}
.btn-primary { background: var(--ink); color: var(--ground); }
.btn-primary:hover { background: var(--accent); border-color: var(--accent); color: #fff; transform: translateY(-2px); }
.btn-ghost { background: transparent; color: var(--ink); }
.btn-ghost:hover { background: var(--ink); color: var(--ground); transform: translateY(-2px); }
.spec-card { border: 1px solid var(--rule); padding: 1.35rem 1.35rem 1.1rem; border-radius: var(--radius); background: color-mix(in srgb, var(--ground) 78%, #fff); }
.spec-card h2 { font-family: var(--font-body); font-size: var(--text-2xs); letter-spacing: 0.22em; text-transform: uppercase; color: var(--muted); font-weight: 600; margin-block-end: 0.9rem; }
.spec-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.65rem; }
.spec-list li { display: flex; justify-content: space-between; gap: 1rem; font-size: var(--text-xs); border-block-end: 1px dashed var(--rule); padding-block-end: 0.6rem; }
.spec-list li:last-child { border-block-end: 0; padding-block-end: 0; }
.spec-list span { color: var(--muted); }
.spec-list b { font-weight: 600; font-variant-numeric: tabular-nums; }

/* sections */
section { position: relative; z-index: 1; }
.band { padding-block: clamp(2.5rem, 6vw, 5rem); }
.band + .band { border-block-start: 1px solid var(--rule); }
.section-head { display: grid; gap: 1rem; margin-block-end: clamp(1.6rem, 3.5vw, 2.8rem); }
.section-head .num { font-size: var(--text-2xs); letter-spacing: 0.2em; color: var(--accent); font-variant-numeric: tabular-nums; }
.split { display: grid; gap: clamp(1.5rem, 4vw, 3rem); grid-template-columns: 1fr; }
.lede-2 { font-size: var(--step-1); line-height: 1.7; color: var(--ink-soft); max-width: 34ch; }

/* menu */
.menu-group { border-block-start: 1px solid var(--ink); padding-block: 1.6rem; }
.menu-group h3 { margin-block-end: 1.1rem; font-family: var(--font-display); font-size: var(--step-2); }
.menu-item { display: grid; grid-template-columns: 1fr auto; gap: 0.35rem 1.25rem; align-items: baseline; padding-block: 0.7rem; }
.menu-item + .menu-item { border-block-start: 1px dashed var(--rule); }
.menu-item .name { font-weight: 600; font-size: var(--step-0); }
.menu-item .detail { grid-column: 1 / -1; color: var(--muted); font-size: var(--text-xs); margin: 0; }
.menu-item .price { font-variant-numeric: tabular-nums; color: var(--ink-soft); font-size: var(--text-xs); white-space: nowrap; }
.note { font-size: var(--text-xs); color: var(--muted); }

/* story */
.timeline { list-style: none; margin: 0; padding: 0; display: grid; gap: 0; }
.timeline li { display: grid; grid-template-columns: 4.5rem 1fr; gap: 1.25rem; padding-block: 1.35rem; border-block-start: 1px solid var(--rule); }
.timeline li:last-child { border-block-end: 1px solid var(--rule); }
.timeline .year { font-family: var(--font-display); font-weight: 800; color: var(--accent); font-variant-numeric: tabular-nums; }
.timeline h3 { margin-block-end: 0.3rem; }
.timeline p { margin: 0; color: var(--ink-soft); font-size: var(--text-xs); }
.pull { font-family: var(--font-display); font-size: var(--step-2); line-height: 1.35; border-inline-start: 2px solid var(--accent); padding-inline-start: 1.2rem; margin-block: 2rem; color: var(--ink); }

/* visit */
.visit-grid { display: grid; gap: clamp(1.6rem, 4vw, 3rem); grid-template-columns: 1fr; }
.hours { width: 100%; border-collapse: collapse; font-size: var(--text-xs); }
.hours th, .hours td { text-align: start; padding-block: 0.65rem; border-block-end: 1px solid var(--rule); font-weight: 400; }
.hours th { color: var(--muted); font-weight: 500; }
.hours td { font-variant-numeric: tabular-nums; }
.hours tr:last-child th, .hours tr:last-child td { border-block-end: 0; }
.map-plate {
  border: 1px solid var(--rule); border-radius: var(--radius); aspect-ratio: 4 / 3; width: 100%;
  background:
    repeating-linear-gradient(to bottom, transparent 0 62px, ${mix(p.ink, p.ground, 0.9)} 62px 63px),
    repeating-linear-gradient(to ${dir === 'rtl' ? 'left' : 'right'}, transparent 0 84px, ${mix(p.ink, p.ground, 0.9)} 84px 85px),
    linear-gradient(to bottom, transparent 0 40%, ${mix(p.ink, p.ground, 0.72)} 40% calc(40% + 2px), transparent calc(40% + 2px) 100%),
    linear-gradient(135deg, ${mix(p.support || p.accent, p.ground, 0.86)}, ${mix(p.accent, p.ground, 0.92)});
  position: relative; overflow: hidden;
}
.map-plate::after {
  content: ''; position: absolute; inset-inline-start: 34%; inset-block-start: 41%; width: 13px; height: 13px;
  background: var(--accent); border-radius: 50%; box-shadow: 0 0 0 7px ${mix(p.accent, p.ground, 0.78)}, 0 0 0 8px ${mix(p.ink, p.ground, 0.86)};
}
.contact-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.75rem; }
.contact-list li { display: flex; gap: 0.7rem; align-items: baseline; font-size: var(--text-xs); }
.contact-list span { color: var(--muted); min-width: 4.5rem; }

/* footer */
.site-footer { border-block-start: 1px solid var(--ink); padding-block: clamp(2rem, 4vw, 3rem) 1.6rem; margin-block-start: clamp(2rem, 6vw, 4rem); }
.footer-grid { display: grid; gap: 1.6rem; grid-template-columns: 1fr; }
.site-footer h2 { font-size: var(--text-2xs); letter-spacing: 0.2em; text-transform: uppercase; color: var(--muted); font-family: var(--font-body); font-weight: 600; margin-block-end: 0.7rem; }
.site-footer ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.45rem; font-size: var(--text-xs); }
.site-footer a { text-decoration: none; color: var(--ink-soft); }
.footer-base { display: flex; flex-wrap: wrap; gap: 0.8rem 1.4rem; justify-content: space-between; align-items: baseline; margin-block-start: 2.2rem; padding-block-start: 1.2rem; border-block-start: 1px solid var(--rule); font-size: var(--text-2xs); color: var(--muted); }
.footer-base .mark { letter-spacing: 0.16em; text-transform: uppercase; }

/* photography */
.photo-band { margin: 0; padding-block: clamp(1.2rem, 3.5vw, 2.6rem); }
.photo-band img { display: block; width: 100%; height: auto; object-fit: cover; border-radius: var(--radius); background: var(--rule); }
.photo-band figcaption { margin-block-start: 0.6rem; font-size: var(--text-2xs); color: var(--muted); letter-spacing: 0.02em; }
.photo-band figcaption a { color: inherit; text-decoration-color: var(--rule); text-underline-offset: 0.15em; }
.photo-portrait img { max-width: min(100%, 680px); margin-inline: auto; }

/* motion */
.reveal { opacity: 0; transform: translateY(14px); transition: opacity var(--motion) var(--ease), transform var(--motion) var(--ease); }
.reveal.is-visible { opacity: 1; transform: none; }
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
  *, *::before, *::after { animation-duration: 0.001ms !important; transition-duration: 0.001ms !important; }
  .reveal { opacity: 1; transform: none; }
}

@media (min-width: 768px) {
  .hero-grid { grid-template-columns: 1.6fr 0.4fr; align-items: start; }
  .hero .spec-card { margin-block-start: clamp(3rem, 8vw, 7.5rem); }
  .hero h1 { font-size: var(--step-4); }
  .split { grid-template-columns: 0.9fr 1.1fr; }
  .visit-grid { grid-template-columns: 1fr 1fr; }
  .footer-grid { grid-template-columns: 1.4fr 1fr 1fr; }
  .section-head { grid-template-columns: 0.35fr 1fr; align-items: baseline; }
  .menu-groups { display: grid; grid-template-columns: 1fr 1fr; gap: 0 clamp(1.5rem, 4vw, 3.5rem); }
}
@media (min-width: 1024px) {
  .hero { padding-block: clamp(3rem, 8vw, 7rem) clamp(2.5rem, 6vw, 5rem); }
  .hero h1 { font-size: var(--step-5); }
  .photo-band { width: 88%; }
  .photo-band.photo-portrait { width: 100%; }
  .lede-2 { font-size: var(--step-2); }
}
`;
}

function mix(a, b, weight) {
  const ca = hex(a);
  const cb = hex(b);
  const w = Math.max(0, Math.min(1, weight));
  const out = ca.map((v, i) => Math.round(v * (1 - w) + cb[i] * w));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function shade(color, delta) {
  const c = hex(color).map((v) => Math.max(0, Math.min(255, v + delta)));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function hex(color) {
  const value = String(color).replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16));
}

/* ------------------------------------------------------------------ html */

const SITE_JS = `(function () {
  var items = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    items.forEach(function (el) { el.classList.add('is-visible'); });
    return;
  }
  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  items.forEach(function (el) { observer.observe(el); });
})();
`;

function FAVICON(dna) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="8" fill="${dna.palette.ground}"/><path d="M18 46V18h8c8 0 13 5 13 14s-5 14-13 14h-8zm8-6h1c4 0 6-3 6-8s-2-8-6-8h-1z" fill="${dna.palette.ink}"/><circle cx="46" cy="20" r="4" fill="${dna.palette.accent}"/></svg>\n`;
}

function page({ ctx, slug, title, description, body }) {
  const { pack, brand, nav, dna } = ctx;
  const dir = pack.dir === 'ltr' ? 'ltr' : 'rtl';
  const lang = pack.lang || 'ar';
  const canonical = abs(ctx.baseUrl, `${slug}.html`);
  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="${dna.palette.ground}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:locale" content="${lang === 'ar' ? 'ar_EG' : 'en_US'}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="preload" href="assets/fonts/almarai-800-arabic.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="assets/fonts.css">
<link rel="stylesheet" href="assets/styles.css">
<script type="application/ld+json">${JSON.stringify(ldjson(ctx, description))}</script>
</head>
<body>
<a class="skip" href="#main">تجاوز إلى المحتوى</a>
${header({ ctx, slug, nav, brand })}
<main id="main">
${body}
</main>
${footer({ ctx, brand })}
<script src="assets/site.js" defer></script>
</body>
</html>
`;
}

function ldjson(ctx, description) {
  const { brand, pack, ctxBase } = ctx;
  const visit = pack.visit || {};
  return {
    '@context': 'https://schema.org',
    '@type': 'CafeOrCoffeeShop',
    name: brand.name,
    description,
    address: visit.address ? { '@type': 'PostalAddress', streetAddress: visit.address, addressLocality: brand.city || '', addressCountry: 'EG' } : undefined,
    telephone: visit.phone || undefined,
    openingHours: (visit.hours || []).map((h) => `${h.day} ${h.time}`),
    url: abs(ctx.baseUrl, 'index.html')
  };
}

function header({ ctx, slug, nav, brand }) {
  return `<header class="site-header">
  <div class="wrap">
    <a class="wordmark" href="index.html"><strong>${esc(brand.name)}</strong><span>${esc(brand.latin || '')}</span></a>
    <nav class="nav" aria-label="التنقل الرئيسي">
      ${nav.map((item) => `<a href="${item.href}"${item.slug === slug ? ' aria-current="page"' : ''}>${esc(item.label)}</a>`).join('\n      ')}
      <a class="header-cta" href="visit.html">زورنا <span aria-hidden="true">←</span></a>
    </nav>
  </div>
</header>`;
}

function footer({ ctx, brand }) {
  const { pack } = ctx;
  const visit = pack.visit || {};
  return `<footer class="site-footer">
  <div class="wrap">
    <div class="footer-grid">
      <div>
        <h2>${esc(brand.name)}</h2>
        <p class="note">${esc(pack.tagline || '')}</p>
      </div>
      <div>
        <h2>تنقل</h2>
        <ul>
          ${(ctx.nav || []).filter((item) => item.slug !== 'index').map((item) => `<li><a href="${item.href}">${esc(item.label)}</a></li>`).join('')}
        </ul>
      </div>
      <div>
        <h2>تواصل</h2>
        <ul>
          ${visit.phone ? `<li><a href="tel:${esc(visit.phone.replace(/\s/g, ''))}">${esc(visit.phone)}</a></li>` : ''}
          ${visit.whatsapp ? `<li><a href="${esc(visit.whatsapp)}" rel="noopener">واتساب</a></li>` : ''}
          ${visit.address ? `<li>${esc(visit.address)}</li>` : ''}
        </ul>
      </div>
    </div>
    <div class="footer-base">
      <span>© ${new Date().getFullYear()} ${esc(brand.name)}</span>
      <span class="mark">Website Factory · static_story_v1</span>
    </div>
  </div>
</footer>`;
}

function homeBody(ctx) {
  const { pack, brand } = ctx;
  const hero = pack.hero || {};
  const specs = pack.specs || [];
  const story = pack.story || {};
  const highlights = pack.highlights || [];
  return `<section class="hero">
  <div class="wrap">
    <div class="hero-grid">
      <div>
        <p class="eyebrow">${esc(hero.eyebrow || brand.city || '')}</p>
        <h1>${hero.titleHtml || esc(hero.title || brand.name)}</h1>
        <p class="lede">${esc(hero.lede || '')}</p>
        <div class="actions">
          <a class="btn btn-primary" href="${esc(hero.cta?.href || 'menu.html')}">${esc(hero.cta?.label || 'شوف القائمة')}</a>
          <a class="btn btn-ghost" href="${esc(hero.secondary?.href || 'visit.html')}">${esc(hero.secondary?.label || 'زورنا')}</a>
        </div>
      </div>
      <aside class="spec-card reveal">
        <h2>${esc(pack.specTitle || 'بطاقة المحمصة')}</h2>
        <ul class="spec-list">
          ${specs.map((s) => `<li><span>${esc(s.label)}</span><b>${esc(s.value)}</b></li>`).join('\n          ')}
        </ul>
      </aside>
    </div>
  </div>
</section>

${ctx.photos[0] ? `<figure class="photo-band reveal">
  <div class="wrap">
    ${picture(ctx.photos[0], { kind: 'hero', sizes: '(min-width: 1100px) 1100px, 100vw', priority: true })}
    ${credit(ctx.photos[0])}
  </div>
</figure>` : ''}

<section class="band">
  <div class="wrap">
    <div class="section-head">
      <p class="num">01</p>
      <h2>${esc(highlights.title || 'اللي بنعمله')}</h2>
    </div>
    <div class="split">
      <p class="lede-2">${esc(highlights.lede || '')}</p>
      <div>
        ${(highlights.items || []).map((item, i) => `<div class="reveal" style="padding-block:1.1rem;border-block-start:1px solid var(--rule)">
          <p class="num" style="margin:0 0 .4rem;color:var(--accent);font-size:var(--text-2xs);letter-spacing:.2em">${String(i + 1).padStart(2, '0')}</p>
          <h3>${esc(item.title)}</h3>
          <p style="margin:.35rem 0 0;color:var(--ink-soft)">${esc(item.detail)}</p>
        </div>`).join('\n        ')}
      </div>
    </div>
  </div>
</section>

${ctx.has('story') ? `<section class="band">
  <div class="wrap">
    <div class="section-head">
      <p class="num">02</p>
      <h2>${esc(story.heading || 'من الحبة للفنجان')}</h2>
    </div>
    <p class="pull reveal">${esc(story.pull || '')}</p>
    <div class="split">
      <p class="lede-2">${esc(story.lede || '')}</p>
      <div>
        ${(story.paragraphs || []).map((para) => `<p class="reveal">${esc(para)}</p>`).join('\n        ')}
        <a class="btn btn-ghost" href="story.html">اقرأ الحكاية كاملة</a>
      </div>
    </div>
  </div>
</section>` : ''}

${ctx.has('menu') ? `<section class="band">
  <div class="wrap">
    <div class="section-head">
      <p class="num">03</p>
      <h2>${esc(pack.menu?.heading || 'من القائمة')}</h2>
    </div>
    <div class="menu-groups">
      ${(pack.menu?.groups || []).slice(0, 2).map((group) => `<div class="menu-group reveal">
        <h3>${esc(group.name)}</h3>
        ${(group.items || []).slice(0, 4).map((item) => `<div class="menu-item"><span class="name">${esc(item.name)}</span><span class="price">${esc(item.price)}</span><p class="detail">${esc(item.detail)}</p></div>`).join('\n        ')}
      </div>`).join('\n      ')}
    </div>
    <p style="margin-block-start:1.6rem"><a class="btn btn-primary" href="menu.html">القائمة الكاملة</a></p>
  </div>
</section>` : ''}
`;
}

function menuBody(ctx) {
  const { pack } = ctx;
  const menu = pack.menu || {};
  return `<section class="hero" style="padding-block-end:0">
  <div class="wrap">
    <p class="eyebrow">القائمة</p>
    <h1 class="page-title">${esc(menu.heading || 'القائمة')}</h1>
    <p class="lede">${esc(menu.lede || '')}</p>
  </div>
</section>
${ctx.photos[2] ? `<figure class="photo-band reveal">
  <div class="wrap">
    ${picture(ctx.photos[2], { kind: 'hero', sizes: '(min-width: 1100px) 1100px, 100vw' })}
    ${credit(ctx.photos[2])}
  </div>
</figure>` : ''}
<section class="band">
  <div class="wrap">
    <div class="menu-groups">
      ${(menu.groups || []).map((group) => `<div class="menu-group reveal">
        <h3>${esc(group.name)}</h3>
        ${(group.items || []).map((item) => `<div class="menu-item"><span class="name">${esc(item.name)}</span><span class="price">${esc(item.price)}</span><p class="detail">${esc(item.detail)}</p></div>`).join('\n        ')}
      </div>`).join('\n      ')}
    </div>
    <p class="note" style="margin-block-start:2rem">${esc(menu.note || '')}</p>
  </div>
</section>
`;
}

function storyBody(ctx) {
  const { pack, brand } = ctx;
  const story = pack.story || {};
  return `<section class="hero" style="padding-block-end:0">
  <div class="wrap">
    <p class="eyebrow">الحكاية</p>
    <h1 class="page-title">${esc(story.heading || 'الحكاية')}</h1>
    <p class="lede">${esc(story.lede || '')}</p>
  </div>
</section>
<section class="band">
  <div class="wrap">
    <div class="split">
      <p class="pull reveal" style="margin:0">${esc(story.pull || '')}</p>
      <div>${(story.paragraphs || []).map((para) => `<p class="reveal">${esc(para)}</p>`).join('\n      ')}</div>
    </div>
  </div>
</section>
${ctx.photos[1] ? `<figure class="photo-band photo-portrait reveal">
  <div class="wrap">
    ${picture(ctx.photos[1], { kind: 'portrait', sizes: '(min-width: 1100px) 680px, 100vw' })}
    ${credit(ctx.photos[1])}
  </div>
</figure>` : ''}
<section class="band">
  <div class="wrap">
    <div class="section-head"><p class="num">01</p><h2>محطات</h2></div>
    <ul class="timeline">
      ${(story.milestones || []).map((m) => `<li class="reveal"><span class="year">${esc(m.year)}</span><div><h3>${esc(m.title)}</h3><p>${esc(m.detail)}</p></div></li>`).join('\n      ')}
    </ul>
  </div>
</section>
<section class="band">
  <div class="wrap">
    <div class="section-head"><p class="num">02</p><h2>${esc(story.quoteHeading || 'كلمة منّا')}</h2></div>
    <p class="lede-2 reveal">${esc(story.quote || '')}</p>
    <p class="note">— ${esc(brand.name)}</p>
  </div>
</section>
`;
}

function visitBody(ctx) {
  const { pack, brand } = ctx;
  const visit = pack.visit || {};
  return `<section class="hero" style="padding-block-end:0">
  <div class="wrap">
    <p class="eyebrow">زورنا</p>
    <h1 class="page-title">${esc(visit.heading || 'زورنا')}</h1>
    <p class="lede">${esc(visit.lede || '')}</p>
  </div>
</section>
<section class="band">
  <div class="wrap">
    <div class="visit-grid">
      <div>
        <div class="section-head"><p class="num">01</p><h2>المواعيد</h2></div>
        <table class="hours">
          <caption class="note" style="text-align:start;padding-block-end:.6rem">${esc(visit.hoursNote || '')}</caption>
          <tbody>
            ${(visit.hours || []).map((h) => `<tr><th scope="row">${esc(h.day)}</th><td>${esc(h.time)}</td></tr>`).join('\n            ')}
          </tbody>
        </table>
      </div>
      <div>
        <div class="section-head"><p class="num">02</p><h2>الوصول</h2></div>
        <div class="map-plate" role="img" aria-label="خريطة تخطيطية لموقع ${esc(brand.name)} في ${esc(brand.city || '')}"></div>
        <ul class="contact-list" style="margin-block-start:1.2rem">
          ${visit.address ? `<li><span>العنوان</span>${esc(visit.address)}</li>` : ''}
          ${visit.phone ? `<li><span>هاتف</span><a href="tel:${esc(visit.phone.replace(/\s/g, ''))}">${esc(visit.phone)}</a></li>` : ''}
          ${visit.whatsapp ? `<li><span>واتساب</span><a href="${esc(visit.whatsapp)}" rel="noopener">ابعتلنا رسالة</a></li>` : ''}
        </ul>
        ${visit.contactNote ? `<p class="note" style="margin-block-start:1rem">${esc(visit.contactNote)}</p>` : ''}
      </div>
    </div>
    <p class="note" style="margin-block-start:2rem">${esc(visit.mapNote || '')}</p>
  </div>
</section>
`;
}

function notFoundBody(ctx) {
  return `<section class="hero">
  <div class="wrap">
    <p class="eyebrow">404</p>
    <h1 class="page-title">الصفحة مش موجودة</h1>
    <p class="lede">يمكن الرابط قديم أو فيه خطأ في الكتابة.</p>
    <div class="actions"><a class="btn btn-primary" href="index.html">ارجع للرئيسية</a></div>
  </div>
</section>
`;
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
