// Style packs: named, licensed component libraries the factory can build a site from.
//
// A pack is not a theme on top of our own blocks. It is the library's real stylesheet plus markup
// written in that library's own components and class names, so the output is recognisably that
// library doing the work. Every pack names its licence and the vendored file it ships.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const VENDOR = join(ROOT, 'docs/corpus/vendor');

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const LABELS = {
  ar: { home: 'الرئيسية', menu: 'القائمة', story: 'الحكاية', visit: 'زورنا', specCard: 'بطاقة المحمصة', skip: 'تجاوز إلى المحتوى', photoPrefix: 'صورة:', ownerPhoto: 'من صور المحمصة نفسها', products: 'المنتجات', faq: 'أسئلة شائعة', contact: 'تواصل', formName: 'الاسم', formEmail: 'بريدك', formMessage: 'رسالتك', formSend: 'إرسال' },
  en: { home: 'Home', menu: 'Menu', story: 'Story', visit: 'Visit', specCard: 'Business card', skip: 'Skip to content', photoPrefix: 'Photo:', ownerPhoto: "the business's own, from their current site", products: 'Products', faq: 'Common questions', contact: 'Contact', formName: 'Your name', formEmail: 'Your email', formMessage: 'Message', formSend: 'Send' }
};

// A phone number and an address are the facts a visitor acts on, so both are links, and the number is
// isolated ltr: inside an RTL page bidi otherwise renders +201035295888 as 201035295888+.
// A brief may arrive without a kind on its rows (an older intake, a hand-written brief). The value
// itself is enough to tell a dialable number from a place, so the renderer decides rather than
// trusting the caller: a phone left unlinked is a visitor who cannot call.
function specKind(spec) {
  if (spec.kind) return spec.kind;
  const value = String(spec.value ?? '').trim();
  const label = String(spec.label ?? '');
  if (/^\+?\d[\d\s().-]{6,}$/.test(value)) return 'phone';
  if (/\b(phone|tel|mobile|whatsapp)\b|هاتف|جوال/i.test(label)) return 'phone';
  if (/\b(address|location)\b|العنوان|عنوان/i.test(label)) return 'address';
  return '';
}

// A photograph carries its provenance on the page as well as in the manifest: whose picture it is,
// under which licence, from where. The owner's own images say so instead of naming a stock site.
// Provenance belongs in assets/photos/manifest.json and the run report, never on the client's page.
// A visitor sees a photograph, not our bookkeeping; the licence obligation is met by the manifest
// that ships beside the images.
// A slot decides what fits: the full-width hero needs a photograph big enough to fill it, and a
// gallery keeps the owner's own smaller photographs at no more than 1.5x their natural width.
function photoBlock(photos, labels) {
  const list = photos || [];
  const hero = list.find((p) => p.heroEligible);
  const gallery = list.filter((p) => p !== hero).slice(0, 6);
  const cap = (p) => (p.naturalWidth ? ` style="max-width: ${Math.round(p.naturalWidth * 1.5)}px"` : '');
  const heroBlock = hero ? `<div class="pack-shell mb-12">
  <img class="pack-photo" src="${esc(hero.src)}" alt="${esc(hero.alt || '')}"${cap(hero)}>
</div>` : '';
  if (!heroBlock && !gallery.length) return '';
  if (!gallery.length) return heroBlock;
  return `${heroBlock}
<div class="pack-shell mb-12">
  <div class="pack-gallery">
    ${gallery.map((photo) => `<figure><img src="${esc(photo.src)}" alt="${esc(photo.alt || '')}" loading="lazy"${cap(photo)}></figure>`).join('\n    ')}
  </div>
</div>`;
}

// A card with nothing in it reads as broken, not minimal: with no detail to show, the items become a
// plain list of the names that were actually read.
// The business's own paragraphs, quoted as they were written. The line under the section says where
// they came from, so nobody mistakes our writing for theirs.
function copySection(blocks, labels) {
  const list = (blocks || []).filter((block) => block && String(block.text || '').trim());
  if (!list.length) return '';
  return `<section class="pack-shell py-10">
  <div class="pack-copy">
    ${list.map((block) => `<p>${esc(block.text)}</p>`).join('\n    ')}
  </div>
</section>`;
}

// A storefront has to carry what the storefront sells: names and prices as a grid, the questions the
// business already answers, and the routes a customer actually uses in the footer.
// Each section the original had, with its own heading and the words under it. A section with no
// facts does not render at all: silence beats a placeholder.
// A working contact route in every rebuild. Without a mail endpoint the form posts to the business's
// own address through the visitor's mail client: no third party, no JavaScript, and it works from a
// static page. The phone stays beside it as the route that never depends on a form.
function contactSection(contact, labels) {
  const email = contact?.emails?.[0] || '';
  const phone = contact?.phones?.[0] || '';
  if (!email && !phone) return '';
  const form = email ? `<form class="pack-form" action="mailto:${esc(email)}" method="post" enctype="text/plain">
    <label>${esc(labels.formName)}<input name="name" type="text" autocomplete="name" required></label>
    <label>${esc(labels.formEmail)}<input name="email" type="email" autocomplete="email" required></label>
    <label>${esc(labels.formMessage)}<textarea name="message" rows="4" required></textarea></label>
    <button type="submit">${esc(labels.formSend)}</button>
  </form>` : '';
  const routes = [
    phone ? `<a href="tel:${esc(String(phone).replace(/[^\d+]/g, ''))}" dir="ltr"><bdi dir="ltr">${esc(phone)}</bdi></a>` : '',
    email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : ''
  ].filter(Boolean).join(' · ');
  return `<section class="pack-shell py-10" id="contact">
  <h2 class="pack-h2">${esc(labels.contact)}</h2>
  ${form}
  ${routes ? `<p class="pack-form-note">${routes}</p>` : ''}
</section>`;
}

function sectionsSection(sections, labels) {
  const list = (sections || []).filter((section) => section && String(section.heading || '').trim() && String(section.body || '').trim().length >= 10);
  if (!list.length) return '';
  return list.map((section) => `<section class="pack-shell py-10">
  <h2 class="pack-h2">${esc(section.heading)}</h2>
  <div class="pack-copy"><p>${esc(section.body)}</p></div>
</section>`).join('\n');
}

function productsSection(products, labels) {
  const list = (products || []).filter((item) => item && String(item.name || '').trim());
  if (!list.length) return '';
  return `<section class="pack-shell py-10" id="products">
  <h2 class="pack-h2">${esc(labels.products)}</h2>
  <div class="pack-products">
    ${list.map((item) => `<article class="pack-product">
      <h3>${esc(item.name)}</h3>
      ${item.price ? `<p class="pack-price">${esc(item.price)}</p>` : ''}
      ${item.detail ? `<p class="pack-product-detail">${esc(item.detail)}</p>` : ''}
    </article>`).join('\n    ')}
  </div>
</section>`;
}

function faqSection(faq, labels) {
  const list = (faq || []).filter((item) => item && String(item.question || '').trim() && String(item.answer || '').trim());
  if (!list.length) return '';
  // Visible question and answer, not a collapsed accordion: the answers are part of what the page
  // knows, and a closed <details> hides content the parity gate and the reader both need.
  return `<section class="pack-shell py-10" id="faq">
  <h2 class="pack-h2">${esc(labels.faq)}</h2>
  <div class="pack-faq">
    ${list.map((item) => `<div class="pack-faq-item"><h3>${esc(item.question)}</h3><p>${esc(item.answer)}</p></div>`).join('\n    ')}
  </div>
</section>`;
}

function footerContact(contact, socials, labels) {
  const rows = [];
  if (contact?.phones?.[0]) rows.push(`<li><a href="tel:${esc(String(contact.phones[0]).replace(/[^\d+]/g, ''))}" dir="ltr"><bdi dir="ltr">${esc(contact.phones[0])}</bdi></a></li>`);
  if (contact?.emails?.[0]) rows.push(`<li><a href="mailto:${esc(contact.emails[0])}">${esc(contact.emails[0])}</a></li>`);
  if (contact?.address) rows.push(`<li><a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(contact.address)}">${esc(contact.address)}</a></li>`);
  for (const link of (socials || []).slice(0, 3)) {
    const href = typeof link === 'string' ? link : link?.url;
    if (href) rows.push(`<li><a href="${esc(href)}" rel="noopener">${esc(href.replace(/^https?:\/\/(www\.)?/, '').split('/')[0])}</a></li>`);
  }
  if (!rows.length) return '';
  return `<div class="pack-footer-contact"><h2 class="pack-h2">${esc(labels.contact)}</h2><ul>${rows.join('')}</ul></div>`;
}

function itemsSection(items) {
  const list = (items || []).filter((item) => item && String(item.title || '').trim());
  if (!list.length) return '';
  const withDetail = list.filter((item) => String(item.detail || '').trim());
  if (!withDetail.length) {
    return `<section class="pack-shell py-10" id="menu">
  <ul class="pack-list">${list.map((item) => `<li>${esc(item.title)}</li>`).join('')}</ul>
</section>`;
  }
  return `<section class="pack-shell py-10" id="menu">
  <div class="pack-items">
    ${withDetail.map((item) => `<article class="pack-item"><h3>${esc(item.title)}</h3><p>${esc(item.detail)}</p></article>`).join('\n    ')}
  </div>
</section>`;
}

function specRow(spec) {
  const value = String(spec.value ?? '');
  const kind = specKind(spec);
  if (kind === 'phone') {
    const dial = value.replace(/[^\d+]/g, '');
    return `<li class="pack-spec-row"><span class="pack-spec-label">${esc(spec.label)}</span><span class="pack-spec-value"><a href="tel:${esc(dial)}" dir="ltr"><bdi dir="ltr">${esc(value)}</bdi></a></span></li>`;
  }
  if (kind === 'address') {
    return `<li class="pack-spec-row"><span class="pack-spec-label">${esc(spec.label)}</span><span class="pack-spec-value"><a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(value)}">${esc(value)}</a></span></li>`;
  }
  return `<li class="pack-spec-row"><span class="pack-spec-label">${esc(spec.label)}</span><span class="pack-spec-value">${esc(value)}</span></li>`;
}

// Search engines cut a description around 200 characters. Clamp it at a word boundary here so the
// page never ships a description the quality gate (and the SERP) will truncate mid-word.
function metaDescription(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= 200) return s;
  const cut = s.slice(0, 196);
  const at = cut.lastIndexOf(' ');
  return `${(at > 120 ? cut.slice(0, at) : cut).trim()}…`;
}

function head({ title, description, pack, lang = 'ar', dir = 'rtl', labels = LABELS.ar }) {
  return `<!doctype html>
<html lang="${lang}" dir="${dir}"${pack.htmlAttrs ? ` ${pack.htmlAttrs}` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(metaDescription(description))}">
<meta name="generator" content="Website Factory — style pack ${esc(pack.id)} (${esc(pack.library)} ${esc(pack.version)}, ${esc(pack.licence)})">
<link rel="stylesheet" href="assets/${esc(pack.cssFile)}">
<link rel="stylesheet" href="assets/styles.css">
<script src="assets/site.js" defer></script>
</head>
<body>
<a class="skip pack-skip" href="#main">${esc(labels.skip)}</a>`;
}

/* ------------------------------------------------------------------ Bootstrap 5.3 (RTL build) */
const bootstrap = {
  id: 'bootstrap-rtl',
  library: 'Bootstrap',
  version: '5.3.3',
  licence: 'MIT',
  licenceFile: 'LICENSE',
  vendorDir: join(VENDOR, 'bootstrap-rtl'),
  cssFile: 'bootstrap.rtl.min.css',
  note: 'Bootstrap 5.3 official RTL stylesheet; components used: navbar, grid, cards, buttons, list-group, footer.',
  overrides: `html, body { max-width: 100%; overflow-x: hidden; }
body { background: #F5EEE3; color: #17130F; font-family: 'IBM Plex Sans Arabic', system-ui, sans-serif; }
.pack-hero { padding-block: clamp(3rem, 8vw, 7rem) clamp(2rem, 5vw, 4rem); }
.pack-hero h1 { font-weight: 800; letter-spacing: -0.02em; line-height: 1.05; }
.pack-accent { color: #B4462A; }
.pack-photo { width: 100%; height: auto; display: block; }
.pack-card { border: 1px solid rgba(23,19,15,0.14); }
.pack-skip { position: absolute; inset-inline-start: -9999px; }
:focus-visible { outline: 3px solid #B4462A; outline-offset: 3px; }
a:focus-visible, button:focus-visible, .btn:focus-visible, .navbar-brand:focus-visible { outline: 3px solid #B4462A; outline-offset: 3px; }
.pack-skip:focus { inset-inline-start: 1rem; top: 1rem; z-index: 10; background: #17130F; color: #F5EEE3; padding: 0.5rem 1rem; }
.pack-reveal { opacity: 0; transform: translateY(10px); transition: opacity 220ms ease, transform 220ms ease; }
.pack-reveal-in { opacity: 1; transform: none; }
@media (prefers-reduced-motion: reduce) { .pack-reveal { opacity: 1; transform: none; transition: none; } }
.pack-spec { list-style: none; margin: 0; padding: 0; }
.pack-spec-row { display: flex; align-items: baseline; justify-content: space-between; gap: 1.25rem; padding-block: 0.6rem; border-block-end: 1px solid rgba(23,19,15,0.12); }
.pack-spec-row:last-child { border-block-end: 0; }
.pack-spec-label { color: #6F6357; }
.pack-spec-value { font-weight: 700; text-align: end; white-space: nowrap; }
.pack-footer { border-top: 1px solid rgba(23,19,15,0.14); margin-top: 4rem; padding-block: 2.5rem; }`,
  page({ brand, title, lede, cta, specs, items, photos, copy = [], products = [], faq = [], sections = [], contact = null, socials = [], logo = null, lang = 'ar', dir = 'rtl', labels = LABELS.ar }) {
    const heroPhoto = photos?.[0];
    const logoTag = logo?.src ? `<img class="pack-logo" src="${esc(logo.src)}" alt="${esc(logo.alt || brand.name)}">` : '';
    return `${head({ title: `${brand.name} — ${title}`, description: lede, pack: bootstrap, lang, dir, labels })}
<nav class="navbar navbar-expand-lg">
  <div class="container">
    <a class="navbar-brand fw-bold" href="#">${logoTag}${esc(brand.name)} <span class="pack-accent">·</span> ${esc(brand.latin || '')}</a>
    <div class="navbar-nav ms-auto flex-row gap-3">
      <a class="nav-link" href="#">${esc(labels.home)}</a>
      <a class="nav-link" href="#menu">${esc(labels.menu)}</a>
      <a class="nav-link" href="#story">${esc(labels.story)}</a>
      <a class="nav-link" href="#visit">${esc(labels.visit)}</a>
    </div>
  </div>
</nav>

<header class="pack-hero" id="main">
  <div class="container">
    <div class="row align-items-center g-5">
      <div class="col-lg-7">
        <p class="text-uppercase small text-body-secondary mb-2">${esc(brand.city || '')}</p>
        <h1 class="display-3">${esc(title)}</h1>
        <p class="lead mt-3">${esc(lede)}</p>
        <a class="btn btn-dark btn-lg mt-2" href="#menu">${esc(cta.label)}</a>
        <a class="btn btn-outline-dark btn-lg mt-2 ms-2" href="#visit">${esc(cta.secondary)}</a>
      </div>
      <div class="col-lg-5">
        <div class="card pack-card">
          <div class="card-body">
            <h2 class="h6 text-uppercase text-body-secondary mb-3">${esc(labels.specCard)}</h2>
            <ul class="pack-spec">
              ${specs.map(specRow).join('\n              ')}
            </ul>
          </div>
        </div>
      </div>
    </div>
  </div>
</header>

${photoBlock(photos, labels)}

${itemsSection(items)}

${sectionsSection(sections, labels)}

${productsSection(products, labels)}

${copySection(copy, labels)}

${faqSection(faq, labels)}

${contactSection(contact, labels)}

<footer class="pack-footer">
  <div class="container">
    ${footerContact(contact, socials, labels)}
    <div class="row">
      <div class="col-md-6"><p class="fw-bold mb-1">${esc(brand.name)}</p><p class="text-body-secondary mb-0">${esc(brand.city || '')}</p></div>
      <div class="col-md-6 text-md-end"><p class="small text-body-secondary mb-0">Bootstrap ${esc(bootstrap.version)} · ${esc(bootstrap.licence)}</p></div>
    </div>
  </div>
</footer>
</body>
</html>`;
  }
};

/* ------------------------------------------------------------------ daisyUI 4 */
const daisy = {
  id: 'daisyui-soft',
  library: 'daisyUI',
  version: '4.12.14',
  licence: 'MIT',
  licenceFile: 'LICENSE',
  vendorDir: join(VENDOR, 'daisyui'),
  cssFile: 'full.css',
  htmlAttrs: 'data-theme="light"',
  note: 'daisyUI 4 prebuilt component stylesheet; components used: navbar, card, badge, btn, footer.',
  overrides: `html, body { max-width: 100%; overflow-x: hidden; }
body { background: #F7F2E8; color: #1C1917; font-family: 'IBM Plex Sans Arabic', system-ui, sans-serif; }
.pack-hero { padding-block: clamp(3rem, 8vw, 7rem) clamp(2rem, 5vw, 4rem); }
.pack-hero h1 { font-weight: 800; letter-spacing: -0.02em; line-height: 1.04; }
.pack-photo { width: 100%; height: auto; display: block; border-radius: .75rem; }
.pack-shell { max-width: 1120px; margin-inline: auto; padding-inline: 1.25rem; }
.pack-skip { position: absolute; inset-inline-start: -9999px; }
.pack-skip:focus { inset-inline-start: 1rem; top: 1rem; z-index: 10; background: #1C1917; color: #F7F2E8; padding: 0.5rem 1rem; }
.pack-reveal { opacity: 0; transform: translateY(10px); transition: opacity 220ms ease, transform 220ms ease; }
.pack-reveal-in { opacity: 1; transform: none; }
@media (prefers-reduced-motion: reduce) { .pack-reveal { opacity: 1; transform: none; transition: none; } }
:focus-visible { outline: 3px solid #1C1917; outline-offset: 3px; }
a:focus-visible, button:focus-visible, .btn:focus-visible { outline: 3px solid #1C1917; outline-offset: 3px; }
.pack-spec { list-style: none; margin: 0; padding: 0; color: #1C1917; }
.pack-spec-row { display: flex; align-items: baseline; justify-content: space-between; gap: 1.25rem; padding-block: 0.6rem; border-block-end: 1px solid rgba(28,25,23,0.12); }
.pack-spec-row:last-child { border-block-end: 0; }
.pack-spec-label { opacity: 0.66; }
.pack-spec-value { font-weight: 700; text-align: end; white-space: nowrap; }`,
  page({ brand, title, lede, cta, specs, items, photos, copy = [], products = [], faq = [], sections = [], contact = null, socials = [], logo = null, lang = 'ar', dir = 'rtl', labels = LABELS.ar }) {
    const heroPhoto = photos?.[0];
    const logoTag = logo?.src ? `<img class="pack-logo" src="${esc(logo.src)}" alt="${esc(logo.alt || brand.name)}">` : '';
    return `${head({ title: `${brand.name} — ${title}`, description: lede, pack: daisy, lang, dir, labels })}
<div class="navbar bg-base-100 pack-shell">
  <div class="flex-1"><a class="btn btn-ghost text-xl">${logoTag}${esc(brand.name)}</a></div>
  <div class="flex-none gap-2">
    <a class="btn btn-ghost btn-sm">${esc(labels.home)}</a>
    <a class="btn btn-ghost btn-sm">${esc(labels.menu)}</a>
    <a class="btn btn-ghost btn-sm">${esc(labels.story)}</a>
    <a class="btn btn-sm btn-neutral">${esc(labels.visit)}</a>
  </div>
</div>

<header class="pack-hero pack-shell" id="main">
  <div class="grid gap-10 lg:grid-cols-5 items-end">
    <div class="lg:col-span-3">
      <div class="badge badge-outline mb-4">${esc(brand.city || '')}</div>
      <h1 class="text-6xl">${esc(title)}</h1>
      <p class="mt-5 text-lg opacity-80">${esc(lede)}</p>
      <div class="mt-6 flex gap-3">
        <a class="btn btn-neutral">${esc(cta.label)}</a>
        <a class="btn btn-outline">${esc(cta.secondary)}</a>
      </div>
    </div>
    <div class="lg:col-span-2">
      <div class="card bg-base-100 shadow-sm">
        <div class="card-body">
          <h2 class="card-title text-sm uppercase tracking-widest opacity-60">${esc(labels.specCard)}</h2>
          <ul class="pack-spec">
            ${specs.map(specRow).join('\n            ')}
          </ul>
        </div>
      </div>
    </div>
  </div>
</header>

${photoBlock(photos, labels)}

${itemsSection(items)}

${sectionsSection(sections, labels)}

${productsSection(products, labels)}

${copySection(copy, labels)}

${faqSection(faq, labels)}

${contactSection(contact, labels)}

<footer class="footer footer-center p-8 mt-10 border-t border-base-300">
  ${footerContact(contact, socials, labels)}
  <aside><p class="font-bold">${esc(brand.name)}</p><p class="text-sm opacity-60">${esc(brand.city || '')} · daisyUI ${esc(daisy.version)} · ${esc(daisy.licence)}</p></aside>
</footer>
</body>
</html>`;
  }
};

// A pack may only run in the normal pipeline if its stylesheet fits the site weight budget.
// daisyUI's prebuilt full build is a kitchen-sink file; it stays available for comparisons until
// we trim it, but it cannot ship a real site.
const WEIGHT_LIMIT_BYTES = 400_000;
for (const pack of [bootstrap, daisy]) {
  pack.cssBytes = existsSync(join(pack.vendorDir, pack.cssFile)) ? readFileSync(join(pack.vendorDir, pack.cssFile)).length : 0;
  pack.pipelineEligible = pack.cssBytes > 0 && pack.cssBytes <= WEIGHT_LIMIT_BYTES;
}

export const STYLE_PACKS = { [bootstrap.id]: bootstrap, [daisy.id]: daisy };

export function stylePack(id) {
  const pack = STYLE_PACKS[id];
  if (!pack) throw new Error(`unknown style pack: ${id}`);
  const cssPath = join(pack.vendorDir, pack.cssFile);
  const licencePath = join(pack.vendorDir, pack.licenceFile);
  if (!existsSync(cssPath)) throw new Error(`style pack ${id} is missing its vendored stylesheet`);
  if (!existsSync(licencePath)) throw new Error(`style pack ${id} is missing its licence file`);
  return { ...pack, readCss: () => readFileSync(cssPath, 'utf8'), readLicence: () => readFileSync(licencePath, 'utf8') };
}

export { esc };
