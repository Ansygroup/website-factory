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
  const lede = pack.hero?.lede || pack.brand?.tagline || '';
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
  if (name && lede) {
    replaceOnce(/<p class="eyebrow">[\s\S]*?<\/p>/, `<p class="eyebrow">${esc([pack.brand?.city, 'private practice'].filter(Boolean).join(' · '))}</p>`);
    replaceOnce(/<h1 class="display-2"[^>]*>[\s\S]*?<\/h1>/, `<h1 class="display-2">${esc(name)}</h1>`);
    replaceOnce(/<p class="lede">[\s\S]*?<\/p>/, `<p class="lede">${esc(text(lede))}</p>`);
    filled.push('hero');
  } else dropped.push('hero');

  const heroPhoto = photos.find((p) => p.heroEligible);
  // Hero media: the template's own stock photograph is replaced by the business's, and when there is
  // no photograph big enough for a full-width slot the hero is type-led: the slot goes, the copy stays.
  if (heroPhoto) {
    out = out.replace(/<img[^>]*dental-hero[^>]*>/, `<img src="${esc(heroPhoto.src)}" alt="${esc(heroPhoto.alt || name)}" style="max-width:100%">`);
  } else {
    out = out.replace(/<div class="hero__media"[^>]*>\s*<figure[\s\S]*?<\/figure>\s*<\/div>/, '');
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

  // The booking form offers the demo practice's own appointment slots. We do not know this
  // practice's diary, so the slot picker becomes a free-text field instead of an invented time.
  out = out.replace(/<select id="bk-when"[\s\S]*?<\/select>/, '<input id="bk-when" name="when" type="text" placeholder="Preferred day and time">');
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
  } else dropped.push('treatments');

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
  const footerLine = [address, [phone, email].filter(Boolean).join(' · ')].filter(Boolean).join('<br>');
  if (footerLine) {
    out = out.replace(/(<p class="small"[^>]*>)(?:(?!<\/p>)[\s\S])*?(<\/p>)/, `$1${esc(footerLine).replace(/&lt;br&gt;/g, '<br>')}$2`);
    filled.push('footer contact');
  }
  // The header and the booking band name the practice.
  out = out.replace(/(<a[^>]*class="[^"]*brand[^"]*"[^>]*>)(?:(?!<\/a>)[\s\S])*?(<\/a>)/, `$1${esc(name)}$2`);
  if (name) out = out.replace(/(<header[\s\S]*?<span[^>]*class="[^"]*brand[^"]*"[^>]*>)(?:(?!<\/span>)[\s\S])*?(<\/span>)/, `$1${esc(name)}$2`);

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

  // Whatever the demo practice's name was, it does not belong on this page: the business's own name
  // and city replace it everywhere the template printed it, including social cards and the logo
  // wordmark's accessible text.
  out = out.replace(/Northgate Dental Studio/gi, esc(name));
  out = out.replace(/\bNorthgate\b/gi, esc(pack.brand?.city || name));
  out = out.replace(/\bLeeds\b/g, esc(pack.brand?.city || ''));
  if (email) out = out.replace(/hello@northgatedental\.co\.uk/gi, esc(email));
  if (phone) out = out.replace(/0113\s?\d{3}\s?\d{4}/g, esc(phone));
  // The template's own stock hero is not the client's photograph: drop the preload for it.
  out = out.replace(/<link rel="preload" as="image"[^>]*dental-hero[^>]*>\s*/gi, '');

  // Measured on the filled page, not the source: what matters is whether any of the demo practice's
  // own details survived into what a visitor would read.
  const demoMarks = (out.match(/hello@northgate[a-z0-9.-]*|Northgate|\bLeeds\b|0113\s?\d{3}\s?\d{4}/gi) || []);
  return { html: out, filled, dropped, demoMarks };
}
