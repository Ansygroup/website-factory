// Vertical templates. The factory does not invent a page any more: it picks a finished, hand-built
// template for the business's vertical and fills it with what the intake actually read. The
// template's own markup and CSS are kept; only the content regions are replaced.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const KIT = 'https://ansygroup.github.io/ansy-design-kit/templates';

export const TEMPLATES = {
  dental: {
    name: 'dental-clinic',
    url: `${KIT}/dental-clinic/`,
    verticals: /dentist|dental|orthodont|endodont|periodont/i,
    // Each region names what it holds, so a missing fact removes the region instead of printing a
    // placeholder. Selectors are the template's own hooks.
    regions: ['hero', 'treatments', 'prices', 'visit', 'team', 'book', 'footer']
  },
  bakery: {
    name: 'bakery',
    url: `${KIT}/bakery/`,
    verticals: /bakery|baker|cafe|café|coffee|roaster|patisserie|pastry|restaurant|food/i,
    regions: ['hero', 'menu', 'visit', 'footer']
  }
};

/** The vertical the brief belongs to, or null. Null is a failure: no_template_for_vertical. */
export function pickTemplate(brief) {
  const haystack = [brief?.industry, brief?.business, brief?.audience, brief?.contentPack?.brand?.tagline]
    .filter(Boolean).join(' ');
  for (const [key, template] of Object.entries(TEMPLATES)) {
    if (template.verticals.test(haystack)) return { key, ...template };
  }
  return null;
}

const cacheDir = (root) => join(root, '.factory', 'templates');

/** The template source, cached on disk so a run does not depend on the network being up twice. */
export async function loadTemplate(root, template) {
  const dir = join(cacheDir(root), template.name);
  const file = join(dir, 'index.html');
  if (existsSync(file)) return readFileSync(file, 'utf8');
  const res = await fetch(template.url, { headers: { 'user-agent': 'website-factory' } });
  if (!res.ok) throw new Error(`template fetch ${res.status} for ${template.url}`);
  const html = await res.text();
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, html);
  return html;
}

/** Remove an element and everything inside it, matching nested tags of the same name. */
function removeElement(html, startPattern) {
  const start = html.search(startPattern);
  if (start === -1) return html;
  const openTag = /^<([a-z0-9]+)\b[^>]*>/i.exec(html.slice(start));
  if (!openTag) return html;
  const tag = openTag[1];
  const openRe = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
  const closeRe = new RegExp(`</${tag}>`, 'gi');
  let depth = 0;
  let i = start;
  while (i < html.length) {
    openRe.lastIndex = i; closeRe.lastIndex = i;
    const open = openRe.exec(html);
    const close = closeRe.exec(html);
    if (!close) break;
    if (open && open.index < close.index) { depth += 1; i = open.index + open[0].length; continue; }
    depth -= 1; i = close.index + close[0].length;
    if (depth === 0) return html.slice(0, start) + html.slice(i);
  }
  return html;
}

const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const text = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/**
 * Fill a template with the facts the intake read. Every region is optional: a region with no facts
 * is removed, because a section that says nothing is worse than a section that is not there.
 */
export function fillTemplate(html, brief, { photos = [], logo = null } = {}) {
  const pack = brief.contentPack || {};
  const contact = pack.contact || {};
  const products = (pack.products || []).filter((p) => p && p.name);
  const phone = (contact.phones || [])[0] || '';
  const email = (contact.emails || [])[0] || '';
  const address = contact.address || '';
  const hours = (contact.hours || []).filter(Boolean);
  const name = pack.brand?.name || brief.name || '';
  // The wordmark is the business's name without the descriptor a page title bolts onto it.
const shortName = String(name || '').split(/[|\u2013\u2014]/)[0].trim() || name;
  const lede = pack.hero?.lede || pack.brand?.tagline || '';
  // A headline is copy, not a page title. A title carries the business name and a descriptor
  // separated by a pipe, and a pipe in a hero is the tell that a title was pasted into it. The
  // page's own h1 wins; when there is none, the longest segment of the name that is not the brand
  // reads as a sentence.
  const cleanHeadline = (value) => {
    const raw = text(value).replace(/\s*[|]\s*/g, ' | ').replace(/\s+/g, ' ').trim();
    if (!raw) return '';
    if (!raw.includes('|')) return raw;
    const parts = raw.split('|').map((p) => p.trim()).filter(Boolean);
    const brand = text(pack.brand?.name || '').toLowerCase();
    const candidate = parts.filter((p) => p.toLowerCase() !== brand && p.split(' ').length >= 3)
      .sort((a, b) => b.length - a.length)[0] || parts[0] || '';
    return candidate;
  };
  const headline = cleanHeadline(pack.hero?.headline) || cleanHeadline(name);
  const city = (() => {
    const parts = String(address || '').split(',').map((p) => p.trim()).filter(Boolean);
    const hit = parts.find((p) => /^[A-Za-zÀ-ÿ' -]{3,}$/.test(p) && !/^\d/.test(p) && !/county|ireland|egypt|uk$/i.test(p));
    return hit || '';
  })();
  const filled = [];
  const dropped = [];
  let out = html;

  // The demo practice's own details must not survive the fill. If any of them are still in the
  // output at the end, the fill failed.


  const replaceOnce = (pattern, replacement) => {
    if (!pattern.test(out)) return false;
    out = out.replace(pattern, replacement);
    return true;
  };

  // Hero: the business's own name and its own words.
  // The demo practice's eyebrow ("Northgate, Leeds · since 2011") is not this business's history.
  // What the page does support is where it is, so the eyebrow carries the town from the address and
  // goes entirely when there is no address to read.
  if (city) replaceOnce(/<p class="eyebrow">[\s\S]*?<\/p>/, `<p class="eyebrow">${esc(city)}</p>`);
  else out = out.replace(/<p class="eyebrow">[\s\S]*?<\/p>/, '');
  if (headline) {
    // The template's own h1, whatever class it carries: keying on one template's class name left
    // another template's demo headline in place, which is the business saying something it never said.
    replaceOnce(/<h1\b([^>]*)>[\s\S]*?<\/h1>/i, (m, attrs) => `<h1${attrs}>${esc(headline)}</h1>`);
    filled.push('hero headline');
  }
  if (text(lede)) {
    replaceOnce(/<p class="lede">[\s\S]*?<\/p>/, `<p class="lede">${esc(text(lede))}</p>`);
    filled.push('hero lede');
  } else {
    // No lede is honest; an empty paragraph under the headline is a gap the reader sees.
    out = out.replace(/<p class="lede">[\s\S]*?<\/p>/, '');
    dropped.push('hero lede (the site states no tagline or description)');
  }

  const heroPhoto = photos.find((p) => p.heroEligible);
  // Hero media: the template's own stock photograph is replaced by the business's, and when there is
  // no photograph big enough for a full-width slot the hero is type-led: the slot goes, the copy stays.
  if (heroPhoto) {
    out = out.replace(/<img[^>]*dental-hero[^>]*>/, `<img src="${esc(heroPhoto.src)}" alt="${esc(heroPhoto.alt || name)}" style="max-width:100%">`);
  } else {
    out = removeElement(out, /<div class="hero__media"[^>]*>/);
    dropped.push('hero image (no photograph big enough for a full-width slot)');
  }
  // The template's promises band is the demo practice's own promises ("same-week emergency slots").
  // A client who never said it does not get it printed, so the band goes until the brief states it.
  // The band's copy is the demo practice's ("same-week emergency slots"), not this business's, and
  // a promise the owner never made is a fact we would be inventing. It goes.
  out = out.replace(/<section class="promises"[\s\S]*?<\/section>\s*/, '');
  dropped.push('promises band (demo copy, no facts behind it)');
  // The booking band's headline is the demo practice's diary: "the next free appointment is
  // Thursday at 9:40". We do not know this practice's diary, so the band says what it does know.
  out = out.replace(/<h2>\s*The next free[\s\S]*?<\/h2>/, '<h2>Book an appointment</h2>');
  out = out.replace(/The next free appointment[\s\S]{0,80}?9:40\.?/gi, 'Book an appointment');

  // A testimonial and an FAQ are the demo practice's own words. Unless the brief carries real ones,
  // they go: another practice's patients and answers must never appear on this business's page.
  if (!pack.faq?.length) {
    out = removeElement(out, /<section class="section">\s*<div class="wrap">\s*<div class="pull"/);
    out = removeElement(out, /<section[^>]*>(?=[\s\S]{0,400}?\bQuestions\b)/);
    dropped.push('testimonial and FAQ (demo copy, the site publishes none)');
  }

  // The booking form offers the demo practice's own appointment slots. We do not know this
  // practice's diary, so the slot picker becomes a free-text field instead of an invented time.
  out = out.replace(/<select id="bk-when"[\s\S]*?<\/select>/, '<input id="bk-when" name="when" type="text" placeholder="Preferred day and time">');
  // The form's treatment picker listed the demo practice's services. The real ones are the priced
  // treatments this business publishes, so the picker offers those and nothing else.
  if (products.length) {
    const options = products.slice(0, 4).map((p) => `<option>${esc(p.name)}</option>`).join('');
    out = out.replace(/(<select id="bk-what"[^>]*>)[\s\S]*?(<\/select>)/, `$1${options}$2`);
    filled.push('booking form treatments');
  }
  dropped.push('demo appointment slots in the booking form (no diary facts)');

  // The template advertises a demo practice's next free appointment. We do not know this
  // business's diary, so the claim goes rather than shipping an invented time.
  out = out.replace(/<div class="slot">[\s\S]*?<\/div>\s*/, '');
  dropped.push('next-available slot (no diary facts)');

  // Treatments: one card per priced item the site publishes.
  if (products.length) {
    const cards = products.slice(0, 9).map((item) => `        <article class="treat__item" data-tilt data-reveal>
          <span class="treat__price">${esc(item.price || '')}</span>
          <h3>${esc(item.name)}</h3>
          <p class="muted">${esc(text(item.detail || ''))}</p>
        </article>`).join('\n');
    replaceOnce(/<div class="treat" data-stagger="90">[\s\S]*?\n      <\/div>/, `<div class="treat" data-stagger="90">\n${cards}\n      </div>`);
    filled.push(`treatments (${Math.min(products.length, 9)})`);

  }
  // The practice's own photographs of its own work belong on the page, and a treatment card is the
  // wrong place for one: a case photo beside "OPG" claims it shows an OPG. They go in a gallery of
  // their own, captioned before and after, which is what the source page shows them as.
  const casePhotos = photos.filter((p) => /\/cases?\//i.test(String(p.source || '')));
  if (casePhotos.length >= 2) {
    const cells = casePhotos.slice(0, 8).map((p, i) => `        <figure><img src="${esc(p.src)}" alt="${esc(/before/i.test(p.source) ? 'Before treatment' : 'After treatment')}" loading="lazy">`
      + `<figcaption class="tiny">${/before/i.test(p.source) ? 'Before' : 'After'}${i === 0 ? '' : ''}</figcaption></figure>`).join('\n');
    const gallerySection = `
  <section class="section section--tight" id="gallery">
    <div class="wrap">
      <h2 class="display-3">Smile gallery</h2>
      <div class="gallery">
${cells}
      </div>
    </div>
  </section>
`;
    const treatClose = out.indexOf('<!-- VISIT -->');
    if (treatClose > -1) out = out.slice(0, treatClose) + gallerySection + out.slice(treatClose);
    else out = out.replace(/<\/main>/i, `${gallerySection}</main>`);
    filled.push(`gallery (${Math.min(casePhotos.length, 8)} photographs of the practice's own work)`);
  }

  // Prices: the same items as rows, which is what the template's price list expects.
  if (products.length) {
    const rows = products.slice(0, 20).map((item) => `        <div class="price-row"><span>${esc(item.name)}</span><span>${esc(item.price || '')}</span></div>`).join('\n');
    replaceOnce(/<div class="price-row">[\s\S]*?<\/div>\s*(?=<\/div>)/, rows);
    filled.push(`prices (${Math.min(products.length, 20)})`);
  } else dropped.push('prices');

  // Contact routes, in every place the template prints one.
  if (phone) {
    out = out.replace(/href="tel:[^"]*"/g, `href="tel:${esc(phone.replace(/[^\d+]/g, ''))}"`);
    out = out.replace(/(<a[^>]*href="tel:[^"]*"[^>]*>)[\s\S]*?(<\/a>)/g, `$1${esc(phone)}$2`);
    filled.push('phone');
  }
  if (email) {
    out = out.replace(/mailto:[^"?]+/g, `mailto:${esc(email)}`);
    out = out.replace(/(<a[^>]*href="mailto:[^"]*"[^>]*>)[\s\S]*?(<\/a>)/g, `$1${esc(email)}$2`);
    filled.push('email');
  }
  if (address) {
    out = out.replace(/(<address[^>]*>)[\s\S]*?(<\/address>)/g, `$1${esc(address)}$2`);
    filled.push('address');
  }
  if (hours.length) {
    const list = hours.map((h) => `<li>${esc(h)}</li>`).join('');
    if (/<ul[^>]*class="[^"]*hours[^"]*"[^>]*>[\s\S]*?<\/ul>/i.test(out)) {
      out = out.replace(/<ul[^>]*class="[^"]*hours[^"]*"[^>]*>[\s\S]*?<\/ul>/i, `<ul class="hours">${list}</ul>`);
    }
    filled.push('hours');
  }

  // Social cards and the footer carry the practice's real details, never the demo's.
  out = out.replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${esc(text(lede).slice(0, 200))}$2`);
  out = out.replace(/(<meta name="twitter:description" content=")[^"]*(")/, `$1${esc(text(lede).slice(0, 200))}$2`);
  // A contact route has to be a route: an address printed as plain text is not one. The footer's
  // phone and email are links, which is what the contact gate counts and what a visitor taps.
  const footerContact = [
    phone ? `<a href="tel:${esc(String(phone).replace(/[^\d+]/g, ''))}">${esc(phone)}</a>` : '',
    email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : ''
  ].filter(Boolean).join(' · ');
  const footerLine = [esc(address), footerContact].filter(Boolean).join('<br>');
  if (footerLine) {
    out = out.replace(/(<p class="small"[^>]*>)(?:(?!<\/p>)[\s\S])*?(<\/p>)/, `$1${footerLine}$2`);
    filled.push('footer contact');
  }
  // The header and the booking band name the practice.
  out = out.replace(/(<a[^>]*class="[^"]*brand[^"]*"[^>]*>)(?:(?!<\/a>)[\s\S])*?(<\/a>)/, `$1${esc(shortName)}$2`);
  if (name) out = out.replace(/(<header[\s\S]*?<span[^>]*class="[^"]*brand[^"]*"[^>]*>)(?:(?!<\/span>)[\s\S])*?(<\/span>)/, `$1${esc(name)}$2`);

  // The footer prints its own opening hours block, separate from the hours list in the body. Left
  // alone it shows the demo practice's times, which is another business's opening hours on the page.
  out = out.replace(/(<h2[^>]*>Opening hours<\/h2>\s*)<p[^>]*>[\s\S]*?<\/p>/i,
    hours.length ? `$1<p class="small">${hours.map((h) => esc(h)).join('<br>')}</p>` : '$1');

  // Title and description carry the business, not the demo practice.
  out = out.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(name)}</title>`);
  out = out.replace(/(<meta name="description" content=")[^"]*(")/, `$1${esc(text(lede).slice(0, 200))}$2`);

  // A section with no facts behind it does not ship.
  for (const [id, label] of [['team', 'team'], ['visit', 'visit']]) {
    if (!address && !hours.length && id === 'visit') {
      out = out.replace(new RegExp(`<section[^>]*id="${id}"[\\s\\S]*?</section>`), '');
      dropped.push(label);
    }
  }
  if (!/(doctor|dentist|hygienist|team member)/i.test(JSON.stringify(pack.team || ''))) {
    out = out.replace(/<section[^>]*id="team"[\s\S]*?<\/section>/, '');
    dropped.push('team (no team facts on the site)');
  }

  // Content must never depend on JavaScript to be visible. The template's entrance animations set
  // elements to opacity 0 until its motion script runs, so the animation hooks come off and the
  // page reads with scripting off. Motion is a layer we can add back deliberately, not a
  // precondition for reading the page.
  out = out.replace(/\s(?:data-reveal|data-words|data-stagger|data-tilt|data-spotlight|data-reactive|data-magnetic|data-unclip)(?:="[^"]*")?/g, '');
  out = out.replace(/\sclass="([^"]*?)\bpage-enter\b\s*/g, ' class="$1');
  out = out.replace(/<script[^>]*src="[^"]*motion\.js"[^>]*>\s*<\/script>\s*/gi, '');

  // The template's own stock photography is not this business's. A figure showing the kit's stock
  // image goes; the business's photographs fill the slots that remain.
  out = out.replace(/<figure[^>]*>\s*<img[^>]*\/ansy-design-kit\/assets\/img\/[\s\S]*?<\/figure>\s*/gi, '');

  // Whatever the demo practice's name was, it does not belong on this page: the business's own name
  // and city replace it everywhere the template printed it, including social cards and the logo
  // wordmark's accessible text.
  out = out.replace(/Northgate Dental Studio/gi, esc(name));
  // The logo wordmark prints the practice type as a separate span: it is the demo practice's
  // descriptor and it survived as a stray "Dental Studio" beside the address.
  out = out.replace(/\bDental Studio\b/gi, esc(shortName));
  out = out.replace(/\bNorthgate\b/gi, esc(pack.brand?.city || name));
  out = out.replace(/\bLeeds\b/g, esc(pack.brand?.city || ''));
  if (email) out = out.replace(/hello@northgatedental\.co\.uk/gi, esc(email));
  if (phone) out = out.replace(/0113\s?\d{3}\s?\d{4}/g, esc(phone));
  // The template's own stock hero is not the client's photograph: drop the preload for it.
  out = out.replace(/<link rel="preload" as="image"[^>]*dental-hero[^>]*>\s*/gi, '');

  // The rule: a filled page may only say what the intake read or what the template's own chrome
  // says. Every sentence is checked, because a page-level check passed a page carrying another
  // practice's FAQ. Chrome is the interface, not the claims: labels, buttons and section headlines.
  const CHROME = new Set([
    'skip to content', 'treatments', 'your visit', 'team', 'prices', 'book', 'questions', 'patients',
    'booking', 'opening hours', 'practice', 'book an appointment', 'see our prices', 'request an appointment',
    'name', 'phone', 'what do you need?', 'when suits you?'
  ]);
  const source = [
    // The page's own h1 and description are facts the intake read, so a headline taken from them
    // traces like any other sentence.
    name, lede, headline, pack.hero?.headline || '', pack.hero?.lede || '', address, phone, email,
    ...(contact.hours || []), ...(pack.copy?.blocks || []), ...(pack.sections || []).map((x) => `${x.heading || ''} ${x.body || ''}`),
    ...products.map((p) => `${p.name} ${p.detail || ''}`),
    ...(pack.faq || []).map((f) => `${f.question} ${f.answer}`),
    ...(pack.highlights?.items || []).map((i) => `${i.title} ${i.detail || ''}`)
  ].join(' ').toLowerCase().replace(/\s+/g, ' ');

  const sentencesOf = (html) => [...html.matchAll(/<(p|li|dd|figcaption|blockquote|summary|h3|h1|h2)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map((m) => m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase())
    .filter((t) => t.length >= 12);
  const isUntraceable = (sentence) => {
    if (CHROME.has(sentence)) return false;
    const words = sentence.split(' ').filter((w) => w.length > 3);
    if (!words.length) return false;
    // Traceable when most of its substantive words appear in the source the intake read.
    const hits = words.filter((w) => source.includes(w)).length;
    return hits / words.length < 0.6;
  };
  // Strip what cannot be traced. A sentence we cannot source is demo copy, and a page that says
  // nothing there is honest; a page that says another practice's words is not.
  // A section heading has to be one of two things: the business's own sentence, or a neutral label
  // that names what sits under it. A marketing line the template wrote speaks in the business's
  // voice about something it never said, the same defect as a pasted page title in the hero.
  const NEUTRAL_BY_ID = {
    treatments: 'Treatments', prices: 'Prices', visit: 'Your visit', team: 'The team',
    book: 'Book an appointment', questions: 'Questions', faq: 'Questions'
  };
  out = out.replace(/<section[^>]*id="([a-zA-Z-]+)"[^>]*>([\s\S]*?)<\/section>/gi, (whole, id, body) => {
    const label = NEUTRAL_BY_ID[id.toLowerCase()];
    if (!label) return whole;
    let replaced = false;
    let next = body.replace(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/i, (m, attrs, inner) => {
      const plain = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (!plain || !isUntraceable(plain.toLowerCase().replace(/[.,!?]+$/, ''))) return m;
      replaced = true;
      return `<h2${attrs}>${esc(label)}</h2>`;
    });
    if (replaced) next = next.replace(new RegExp(`<p class="eyebrow">\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*</p>`, 'i'), '');
    return whole.replace(body, next);
  });
  // The treatments section puts its heading in a two-column row with an empty column beside it, and
  // the cards below carry nothing but type. The practice's own photograph of its own premises goes
  // in that column: a case photo on a card called "OPG" would claim it shows an OPG, so the cards
  // stay typographic and the section carries the photography.
  const sectionPhoto = photos.find((p) => !/\/cases?\//i.test(String(p.source || '')) && p.naturalWidth >= 600 && p.src !== heroPhoto?.src);
  if (sectionPhoto && /<h2 class="display-3">Treatments<\/h2>/.test(out)) {
    const figure = `        <figure class="treat__media"><img src="${esc(sectionPhoto.src)}" alt="${esc(sectionPhoto.alt || name)}" loading="lazy"></figure>`;
    const before = out;
    out = out.replace(/(<h2 class="display-3">Treatments<\/h2>\s*<\/div>)/, `$1\n${figure}`);
    if (out !== before) filled.push('treatments photograph');
  }

  const NEUTRAL_LABELS = new Set([...Object.values(NEUTRAL_BY_ID).map((l) => l.toLowerCase()), 'smile gallery', 'gallery']);
  const removedSentences = [];
  out = out.replace(/<(p|li|dd|figcaption|blockquote|summary|h3|h2)\b[^>]*>([\s\S]*?)<\/\1>/gi, (whole, tag, inner) => {
    const text = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    if (text.length >= 12 && isUntraceable(text)) { removedSentences.push(text); return ''; }
    return whole;
  });
  const untraceable = [...new Set(sentencesOf(out))].filter(isUntraceable);

  // Measured on the filled page, not the source: what matters is whether any of the demo practice's
  // own details survived into what a visitor would read.
  const demoMarks = (out.match(/hello@northgate[a-z0-9.-]*|Northgate|\bLeeds\b|0113\s?\d{3}\s?\d{4}/gi) || []);
  // A band of three bare headings is worse than no band: the steps' sentences were the demo
  // practice's copy, so once they are stripped what is left is scaffolding. The band stays only if
  // at least two of the three steps still say something the business said.
  const visit = out.match(/<section[^>]*id="visit"[\s\S]*?<\/section>/);
  if (visit) {
    const spoken = [...visit[0].matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)]
      .map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
      .filter((s) => s.length >= 30).length;
    if (spoken < 2) {
      out = out.replace(/<section[^>]*id="visit"[\s\S]*?<\/section>\s*/, '');
      dropped.push('three-steps band (the steps had no words of the business\'s own)');
    }
  }

  // Layout corrections the template needs once its demo copy is gone, and the form's legibility on
  // the accent band. Shipped as CSS with the build, so the page does not depend on the kit's host.
  const OVERRIDE_CSS = `
  .hero { padding-block-end: clamp(1.75rem, 3.5vw, 2.75rem); }
  /* The practice's own case photographs, in a gallery of their own. */
  .treat__media { margin: 0; }
  .treat__media img { display: block; width: 100%; height: 100%; max-height: 320px; object-fit: cover; border-radius: var(--radius-s); }
  .gallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: clamp(.75rem, 2vw, 1.25rem); margin-block-start: var(--space-l); }
  .gallery figure { margin: 0; }
  .gallery img { display: block; width: 100%; height: auto; border-radius: var(--radius-s); }
  .gallery figcaption { margin-block-start: .4rem; color: var(--ink-2); }
  /* The price list sat in a narrow column beside a heading, so half the section was empty for its
     whole length. The heading goes above the list and the list runs in two columns. */
  #prices .grid--split { grid-template-columns: 1fr; }
  #prices .grid--split > div:last-child { display: grid; grid-template-columns: 1fr 1fr; column-gap: clamp(1.5rem, 4vw, 3rem); align-items: start; }
  @media (max-width: 40rem) { #prices .grid--split > div:last-child { grid-template-columns: 1fr; } }
  /* A long price list beside a vertically centred heading leaves half a screen of empty column. */
  .grid--split { align-items: start; }
  /* The fields sat hard against each other, so a label printed over the box above it. The form is a
     grid with one rhythm between its parts, and the label belongs to the field under it. */
  .band form { display: grid; gap: 1.15rem; }
  .form-row { gap: 1.15rem; }
  .field { gap: 0.35rem; }
  .field label { margin-block-end: 0.15rem; }
  .field label { line-height: 1.1; }
  .sticky-cols { align-items: start; }
  .sticky-cols__head { position: static; }
  .hero .eyebrow, .hero .lede, .hero__actions, .hero__media { opacity: 1 !important; }
  .field input, .field select { background: #f2fbf9; color: #0b2b26; border-color: rgba(11,43,38,0.25); }
  .field input::placeholder { color: rgba(11,43,38,0.55); }
  .field input:focus, .field select:focus { border-color: #0b2b26; box-shadow: 0 0 0 3px rgba(242,251,249,0.35); }
  `;
  out = out.replace(/<\/head>/i, `<style>${OVERRIDE_CSS}</style>\n</head>`);

  const headingAudit = [...out.matchAll(/<(h1|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map((m) => ({ tag: m[1].toLowerCase(), text: m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() }))
    .filter((h) => h.text.length >= 3)
    .map((h) => {
      const plain = h.text.toLowerCase().replace(/[.,!?]+$/, '');
      const neutral = NEUTRAL_LABELS.has(plain);
      return { ...h, ok: neutral || !isUntraceable(plain), why: neutral ? 'neutral label' : 'the business own words' };
    });

  // A chrome slot that came out empty is a defect, not whitespace: a marker or a heading stays and
  // the reader sees a gap where a sentence should be. Empty paragraphs and empty footer columns go.
  out = out.replace(/<p[^>]*>\s*<\/p>\s*/gi, '');
  out = out.replace(/<div>\s*<h2[^>]*>([^<]*)<\/h2>\s*<\/div>\s*/gi, '');

  const priceAmounts = products.slice(0, 20).map((item) => ({ name: item.name, price: String(item.price || '').trim(), from: item.from || 'page' }));
  return { html: out, filled, dropped, demoMarks, untraceable, removedSentences, priceAmounts, headings: headingAudit };
}
