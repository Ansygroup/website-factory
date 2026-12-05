// Side-by-side style comparison: one brief, built by two different licensed libraries.
//
// The point is evidence, not decoration: the same words, the same photos and the same brief produce
// two visibly different sites because two different libraries' components are doing the work.
import { mkdirSync, writeFileSync, cpSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STYLE_PACKS, stylePack, esc } from './index.js';

function packContent(pack, brief, photos) {
  const content = brief.contentPack || {};
  const brand = content.brand || { name: brief.name, latin: '', city: '' };
  const hero = content.hero || {};
  const items = (content.highlights?.items || []).slice(0, 3).map((item) => ({ title: item.title, detail: item.detail }));
  return {
    brand,
    title: hero.title || brand.name,
    lede: hero.lede || brief.business || '',
    cta: { label: hero.cta?.label || 'القائمة', secondary: hero.secondary?.label || 'زورنا' },
    specs: (content.specs || []).slice(0, 4),
    items,
    photos
  };
}

/**
 * Build the same brief once per style pack, plus a comparison page that shows both side by side.
 * photos: [{ file, alt, author, licence, source }] — copied into each build so the pack has real
 * photography without reaching the network.
 */
const FONT_DIR = new URL('../site-renderer/fonts/', import.meta.url).pathname;

// Same rule as the single-pack renderer: a family the CSS names must ship with the build.
function shipFonts(assetsDir) {
  cpSync(FONT_DIR, join(assetsDir, 'fonts'), { recursive: true, filter: (src) => { const base = src.split('/').pop(); return !base.includes('.') || base.endsWith('.woff2') || base.startsWith('LICENSE-'); } });
  writeFileSync(join(assetsDir, 'fonts.css'), readFileSync(join(FONT_DIR, 'fonts.css'), 'utf8'));
}

function withFonts(html) {
  if (html.includes('assets/fonts.css')) return html;
  return html.replace('</head>', '<link rel="stylesheet" href="assets/fonts.css">' + String.fromCharCode(10) + '</head>');
}

export function buildComparison({ brief, outDir, photos = [] }) {
  const builds = [];
  for (const id of Object.keys(STYLE_PACKS)) {
    const pack = stylePack(id);
    const dir = join(outDir, id);
    mkdirSync(join(dir, 'assets'), { recursive: true });
    writeFileSync(join(dir, 'assets', pack.cssFile), pack.readCss());
    writeFileSync(join(dir, 'assets', 'styles.css'), pack.overrides);
    cpSync(join(pack.vendorDir, pack.licenceFile), join(dir, 'assets', 'LICENSE.txt'));
    shipFonts(join(dir, 'assets'));

    const localPhotos = [];
    for (const photo of photos) {
      if (!existsSync(photo.file)) continue;
      const name = photo.file.split('/').pop();
      cpSync(photo.file, join(dir, 'assets', name));
      localPhotos.push({ ...photo, src: `assets/${name}` });
    }

    const data = packContent(pack, brief, localPhotos);
    const html = withFonts(pack.page(data));
    writeFileSync(join(dir, 'index.html'), html);
    builds.push({ id, library: pack.library, version: pack.version, licence: pack.licence, dir, bytes: Buffer.byteLength(html), note: pack.note });
  }

  mkdirSync(join(outDir, 'assets'), { recursive: true });
  shipFonts(join(outDir, 'assets'));

  const compareHtml = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>نفس الموجز، مكتبتان مختلفتان — Website Factory</title>
<style>
  :root { color-scheme: light; }
  body { margin: 0; background: #14110E; color: #F5EEE3; font-family: 'IBM Plex Sans Arabic', system-ui, sans-serif; }
  header { padding: 1.6rem clamp(1rem, 4vw, 3rem); border-block-end: 1px solid rgba(245,238,227,0.16); }
  h1 { margin: 0 0 .4rem; font-size: clamp(1.3rem, 2.4vw, 2rem); letter-spacing: -0.01em; }
  p { margin: 0; opacity: .72; font-size: .92rem; line-height: 1.7; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1px; background: rgba(245,238,227,0.16); }
  .pane { background: #14110E; display: flex; flex-direction: column; }
  .pane header { border: 0; padding: 1rem 1.2rem; display: flex; justify-content: space-between; gap: 1rem; align-items: baseline; }
  .pane h2 { margin: 0; font-size: 1rem; }
  .meta { font-size: .78rem; opacity: .66; }
  iframe { border: 0; width: 100%; height: 78vh; background: #fff; }
  a { color: #E9C89B; }
  @media (max-width: 900px) { .grid { grid-template-columns: 1fr; } iframe { height: 70vh; } }
</style>
<link rel="stylesheet" href="assets/fonts.css">
</head>
<body>
<header>
  <h1>نفس الموجز، مكتبتان مختلفتان</h1>
  <p>الموجز والصور والنصوص واحدة. ما يختلف هو المكتبة التي تبني المكوّنات: ${builds.map((b) => `${esc(b.library)} ${esc(b.version)} (${esc(b.licence)})`).join(' مقابل ')}.</p>
</header>
<div class="grid">
  ${builds.map((b) => `<section class="pane">
    <header>
      <h2>${esc(b.library)} ${esc(b.version)}</h2>
      <span class="meta">${esc(b.licence)} · <a href="${esc(b.id)}/index.html">افتح الصفحة كاملة</a></span>
    </header>
    <iframe src="${esc(b.id)}/index.html" title="${esc(b.library)} build" loading="lazy"></iframe>
  </section>`).join('\n  ')}
</div>
</body>
</html>`;
  writeFileSync(join(outDir, 'index.html'), compareHtml);
  return { builds, comparison: join(outDir, 'index.html') };
}
