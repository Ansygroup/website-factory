// Render a full site from a style pack: the library's components carry every page.
import { mkdirSync, writeFileSync, cpSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { stylePack, esc, LABELS } from './index.js';

// The Arabic faces the pack CSS names have to actually ship with the site, or every visitor silently
// gets whatever Arabic font their device happens to pick (DejaVu on Android splits the lam-alef word
// into two pieces). Same font set the static renderer uses, copied into the build.
const FONT_DIR = new URL('../site-renderer/fonts/', import.meta.url).pathname;

function withFonts(html) {
  if (html.includes('assets/fonts.css')) return html;
  return html.replace('</head>', '<link rel="stylesheet" href="assets/fonts.css">\n</head>');
}

// Page chrome follows the language the intake detected on the source site. An English business
// inside an Arabic shell is the failure this table exists to prevent.
const COPY = {
  ar: { menu: 'القائمة', story: 'الحكاية', visit: 'زورنا', contact: 'تواصل معنا', notFound: 'الصفحة غير موجودة',
        notFoundLede: 'الرابط الذي فتحته غير موجود في هذا الموقع. ارجع إلى الصفحة الرئيسية أو افتح القائمة أو صفحة الزيارة.' },
  en: { menu: 'Menu', story: 'Our story', visit: 'Visit', contact: 'Contact us', notFound: 'Page not found',
        notFoundLede: 'The link you opened does not exist on this site. Go back to the home page, or open the menu or visit page.' }
};

const PAGES = {
  index: { titleKey: 'hero', heading: (b) => b.hero?.title || b.brand?.name },
  menu: { heading: (b, copy) => copy.menu },
  story: { heading: (b, copy) => copy.story },
  visit: { heading: (b, copy) => copy.visit }
};

function simplePage(pack, { brand, heading, lede, body, lang = 'ar', dir = 'rtl', labels = LABELS.ar, copy = COPY.ar }) {
  return `${pack.page({ brand, title: heading, lede, cta: { label: copy.menu, secondary: copy.visit }, specs: [], items: [], photos: [], lang, dir, labels })}
${body ? '' : ''}`;
}

export function renderSiteWithPack({ packId, brief, ux, outDir, photos = [], logo = null }) {
  const pack = stylePack(packId);
  const content = brief.contentPack || {};
  const brand = content.brand || { name: brief.name, latin: '', city: '' };
  const hero = content.hero || {};
  const items = (content.highlights?.items || []).slice(0, 3).map((item) => ({ title: item.title, detail: item.detail }));
  const specs = (content.specs || []).slice(0, 4);
  const lang = content.lang === 'en' ? 'en' : 'ar';
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const labels = LABELS[lang];
  const copy = COPY[lang];

  mkdirSync(join(outDir, 'assets'), { recursive: true });
  writeFileSync(join(outDir, 'assets', pack.cssFile), pack.readCss());
  // Gallery rules live with the site, not in the pack: the pack styles its own components, and these
  // only lay out the owner's photographs in a row that wraps on a phone.
  writeFileSync(join(outDir, 'assets', 'styles.css'), `${pack.overrides}
.pack-shell { max-width: 1120px; margin-inline: auto; padding-inline: 1.25rem; }
/* A poster-size headline with a tighter line box than its glyphs clips the descenders; the gate
   measures scrollHeight against clientHeight and fails it. */
h1, .display-3, .pack-hero h1 { line-height: 1.3; padding-block-end: .06em; }
.pack-h2 { font-size: 1.6rem; line-height: 1.25; padding-block-end: .04em; margin: 0 0 1.25rem; }
.pack-product-detail, .pack-product h3, .pack-price, .pack-copy p, .pack-faq p, .pack-faq summary { overflow-wrap: anywhere; }
.pack-products { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
.pack-product { border: 1px solid rgba(0,0,0,.1); border-radius: .75rem; padding: 1.1rem; background: rgba(255,255,255,.6); }
.pack-product h3 { margin: 0 0 .25rem; font-size: 1.15rem; }
.pack-price { margin: 0 0 .5rem; font-weight: 700; }
.pack-product-detail { margin: 0; font-size: .875rem; opacity: .75; }
.pack-form { display: grid; gap: .85rem; max-width: 34rem; }
.pack-form label { display: grid; gap: .3rem; font-size: .875rem; }
.pack-form input, .pack-form textarea { font: inherit; padding: .6rem .7rem; border: 1px solid rgba(0,0,0,.2); border-radius: .5rem; background: #fff; }
.pack-form button { justify-self: start; font: inherit; font-weight: 600; padding: .6rem 1.2rem; border: 0; border-radius: .5rem; background: #1a1a1a; color: #fff; cursor: pointer; }
.pack-form-note { margin-top: 1rem; font-size: .875rem; opacity: .8; }
.pack-faq-item { border-bottom: 1px solid rgba(0,0,0,.12); padding: .9rem 0; }
.pack-faq-item h3 { margin: 0 0 .35rem; font-size: 1.15rem; }
// The base heading line-height is poster-tight (1.08) for the display face at hero scale. At card
// size that box is shorter than the glyphs, which clips the descenders. Cards get air.
.pack-product h3, .pack-faq-item h3, .pack-item h3, .pack-form h2 { line-height: 1.3; }
.pack-faq p { margin: .5rem 0 0; opacity: .8; }
.pack-footer-contact ul { list-style: none; padding: 0; margin: 0 0 1rem; display: flex; flex-wrap: wrap; gap: .75rem; }
.pack-footer-contact a { text-decoration: none; }
.pack-copy { max-width: 68ch; display: grid; gap: 1rem; }
.pack-copy p { margin: 0; line-height: 1.65; }
.pack-items { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
.pack-item { border: 1px solid rgba(0,0,0,.1); border-radius: .75rem; padding: 1.25rem; background: rgba(255,255,255,.55); }
.pack-item h3 { margin: 0 0 .35rem; font-size: 1.15rem; }
.pack-item p { margin: 0; opacity: .78; }
.pack-list { display: flex; flex-wrap: wrap; gap: .5rem; padding: 0; margin: 0; list-style: none; }
.pack-list li { border: 1px solid rgba(0,0,0,.14); border-radius: 999px; padding: .4rem .9rem; }
.pack-gallery { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
.pack-gallery figure { margin: 0; }
.pack-gallery img { width: 100%; height: 100%; aspect-ratio: 4 / 3; object-fit: cover; display: block; border-radius: .5rem; }
.pack-logo { height: 1.75rem; width: auto; margin-inline-end: 0.5rem; vertical-align: middle; }
`);
  cpSync(join(pack.vendorDir, pack.licenceFile), join(outDir, 'assets', 'LICENSE.txt'));
  cpSync(FONT_DIR, join(outDir, 'assets', 'fonts'), { recursive: true, filter: (src) => { const base = src.split('/').pop(); return !base.includes('.') || base.endsWith('.woff2') || base.startsWith('LICENSE-'); } });
  writeFileSync(join(outDir, 'assets', 'fonts.css'), readFileSync(join(FONT_DIR, 'fonts.css'), 'utf8'));
  // A tiny progressive-enhancement script: the pack's own stylesheet does the visual work, this
  // only marks the current section and reveals content as it enters the viewport.
  // Content must never depend on JavaScript to be visible. This script only marks the current
  // section; the motion layer is authored separately and always degrades to a static page.
  writeFileSync(join(outDir, 'assets', 'site.js'), `(function () {
  var here = location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('a[href]').forEach(function (link) {
    if (link.getAttribute('href') === here) { link.setAttribute('aria-current', 'page'); }
  });
})();\n`);

  const localPhotos = [];
  for (const photo of photos) {
    const name = String(photo.src || photo.file || '').split('/').pop();
    if (!name) continue;
    if (photo.file) cpSync(photo.file, join(outDir, 'assets', name));
    localPhotos.push({ ...photo, src: `assets/${name}` });
  }

  // The owner's mark, if their site had one. Copied into the build like every other asset.
  let localLogo = null;
  if (logo?.file) {
    const name = String(logo.file).split('/').pop();
    try {
      cpSync(logo.file, join(outDir, 'assets', name));
      localLogo = { src: `assets/${name}`, alt: logo.alt || brand.name };
    } catch { /* a missing logo is not a reason to fail the build */ }
  }

  const pages = (ux?.pages || []).map((p) => p.slug);
  const slugs = pages.length ? pages : ['index'];
  const files = [];
  const write = (name, html) => {
    writeFileSync(join(outDir, name), html);
    files.push({ path: name, bytes: Buffer.byteLength(html) });
  };

  for (const slug of slugs) {
    const heading = slug === 'index'
      ? (hero.title || brand.name)
      : (content[slug]?.heading || PAGES[slug]?.heading?.(brand, copy) || slug);
    // Inner pages carry the facts that were read, and name what was not: a page filled with invented
    // copy is worse than a short page that says what it does not know.
    const address = content.contact?.address || '';
    const gapLede = {
      menu: lang === 'ar'
        ? 'هذه هي الخدمات والمنتجات التي يذكرها الموقع الحالي. لم نضف شيئًا من عندنا.'
        : `These are the services and products the current site lists. Nothing was added.`,
      story: lang === 'ar'
        ? 'هذه هي الكلمات التي يصف بها الموقع الحالي المحمصة.'
        : `This is how the current site describes the business, in its own words.`,
      visit: lang === 'ar'
        ? `العنوان كما ورد في الموقع الحالي: ${address || 'غير مذكور'}. ساعات العمل لم تُنشر على الموقع الذي قرأناه، فتأكد منها قبل الزيارة.`
        : `The address the current site gives is ${address || 'not stated'}. Opening hours were not published on the site we read, so confirm them before you visit.`
    };
    const lede = slug === 'index'
      ? (hero.lede || brief.business || '')
      : (content[slug]?.lede || (slug === 'story' && content.copy?.blocks?.[0]?.text) || gapLede[slug] || '');
    const html = pack.page({
      brand,
      title: heading,
      lede,
      cta: { label: hero.cta?.label || copy.contact, secondary: hero.secondary?.label || copy.visit },
      specs,
      items,
      photos: slug === 'index' ? localPhotos : [],
      // The business's own sentences belong on the pages that need them, not on the landing page.
      copy: slug === 'index' ? [] : (content.copy?.blocks || []).slice(0, 6),
      products: slug === 'index' ? [] : (content.products || []),
      faq: slug === 'index' ? [] : (content.faq || []),
      sections: slug === 'index' ? [] : (content.sections || []),
      contact: content.contact || null,
      socials: content.socials || [],
      logo: localLogo,
      lang,
      dir,
      labels
    });
    write(`${slug === 'index' ? 'index' : slug}.html`, withFonts(html));
  }
  write('404.html', withFonts(pack.page({ brand, title: copy.notFound, lede: copy.notFoundLede, cta: { label: copy.menu, secondary: copy.visit }, specs: [], items: [], photos: [], lang, dir, labels })));
  write('robots.txt', 'User-agent: *\nAllow: /\n');
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files.filter((f) => f.path.endsWith('.html') && f.path !== '404.html').map((f) => `  <url><loc>${esc(f.path)}</loc></url>`).join('\n')}\n</urlset>\n`);

  return { files, pages: files.filter((f) => f.path.endsWith('.html') && f.path !== '404.html').map((f) => f.path), pack: { id: pack.id, library: pack.library, version: pack.version, licence: pack.licence } };
}
