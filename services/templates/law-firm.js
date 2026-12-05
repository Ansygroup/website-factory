// The law-firm template's own fill. It is a finished page for a solicitors' practice, and the demo
// firm's facts (its name, its address, its practice areas, its regulator number, its partners) are all
// things a real firm never said. Each one is replaced with the intake's own value or removed.
//
// The regulator line is the sharpest example: "Regulated by the Solicitors Regulation Authority, no.
// 624118" is a claim about a real regulator that belongs to a firm that does not exist. It never ships.

import { ensureMobileNav } from './mobile-nav.js';

const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function removeSection(html, id) {
  const re = new RegExp(`<section\\b[^>]*id="${id}"[\\s\\S]*?<\\/section>\\s*`, 'i');
  return re.test(html) ? html.replace(re, '') : html;
}

export function fillLawFirm(html, brief, { photos = [], illustrative = [] } = {}) {
  const filled = [];
  const dropped = [];
  let out = html;
  const pack = brief?.contentPack || {};
  if (process.env.FACTORY_DEBUG_PACK) console.error('PACKDEBUG', JSON.stringify({ keys: Object.keys(pack), people: pack.people, highlights: pack.highlights }));
  const contact = pack.contact || {};
  // The wordmark is the firm's name, not the sentence a search engine sees. "Estate Planning & Elder
  // Law Attorneys in Maine | Brennan & Rogers" puts the practice first and the firm last, so the
  // segment carrying the entity suffix (or the shortest one) is the name.
  const name = (() => {
    const raw = String(pack.brand?.name || brief?.name || '').trim();
    if (!raw.includes('|')) return raw;
    const parts = raw.split('|').map((x) => x.trim()).filter(Boolean);
    const firmish = parts.find((x) => /\b(?:LLC|PLLC|LLP|PC|PA|Ltd)\b/i.test(x) && x.split(/\s+/).length <= 8);
    return firmish || [...parts].sort((a, b) => a.length - b.length)[0] || raw;
  })();
  const address = contact.address || '';
  const phone = (contact.phones || [])[0] || '';
  const email = (contact.emails || [])[0] || '';
  const hours = (contact.hours || []).filter(Boolean);
  // The number a visitor taps and the number they read must be the same one. The intake already
  // resolved which number the firm means; here it is formatted once and used for both the text and
  // the tel: href, in the header, the hero, the contact block and the footer.
  const phoneDigits = String(phone || '').replace(/\D/g, '');
  const phoneDisplay = phoneDigits.length === 10
    ? `(${phoneDigits.slice(0, 3)}) ${phoneDigits.slice(3, 6)}-${phoneDigits.slice(6)}`
    : String(phone || '').trim();
  const phoneHref = phoneDigits.length === 10 ? `+1${phoneDigits}` : phoneDigits.length === 11 ? `+${phoneDigits}` : phoneDigits;
  // Practice areas come from the priced list when there is one, otherwise from the service list the
  // reader found on the practice-areas page. Navigation labels are not practice areas.
  // A firm's own navigation links to its practice areas, so a label that appears in the nav is not
  // thereby chrome: filtering on every nav label deleted the areas the page is about. Only the words
  // that are navigation on any law site are treated as navigation.
  const navLabels = new Set([
    'attorney profile', 'attorneys', 'our attorney', 'our attorneys', 'practice areas', 'resources',
    'contact now', 'contact', 'contact us', 'home', 'about', 'about us', 'about the firm', 'our firm',
    'our team', 'team', 'people', 'menu', 'blog', 'news', 'privacy', 'disclaimer']
    .map((l) => String(l).toLowerCase().trim()));
  const rawAreas = (pack.products || []).filter((p) => p && p.name).map((p) => ({ name: p.name, detail: p.detail }));
  const personNames = new Set((pack.people || []).map((p) => String(p?.name || '').toLowerCase().trim()));
  // A site's own link list is not a list of services. On a firm whose menu is its people, the practice
  // areas came out as four attorneys, "Staff" and "Services" — the menu, printed as what the firm does.
  const CHROME_LABEL = /^(?:our team|team|staff|services|service|resources|blog|news|contact(?: us)?|about(?: us)?|about the firm|home|menu|practice areas|attorneys|our attorneys)$/i;
  const looksLikePerson = (v) => /\besq\.?$|\b(?:attorney|lawyer|counsel)$/i.test(String(v || '').trim());
  const serviceAreas = (pack.highlights?.items || []).map((i) => ({ name: i.title, detail: i.detail }))
    .filter((a) => a.name && !navLabels.has(String(a.name).toLowerCase().trim())
      && !personNames.has(String(a.name).toLowerCase().trim())
      && !CHROME_LABEL.test(String(a.name).trim()) && !looksLikePerson(a.name));
  const areas = rawAreas.length ? rawAreas : serviceAreas;
  // The town, read from the address the intake cleaned: "P.O. Box 888, 1003 Berry Street, Llano, TX
  // 78643" gives Llano. It names where the firm is, which is a fact, not a slogan.
  const city = (() => {
    const parts = String(address || '').split(',').map((x) => x.trim()).filter(Boolean);
    const tail = parts.find((x) => /^[A-Z][a-zA-Z .'-]+$/.test(x) && !/^(?:P\.?O\.?|Box)$/i.test(x));
    return tail || '';
  })();

  // The template ships its own JavaScript for its reveal effects. This build ships its own motion
  // layer and nothing else, so the template's script tags go: they pointed at files the build never
  // produced, which is four 404s in the browser and a console a visitor should not have to see.
  out = out.replace(/<script\b[^>]*src="[^"]*assets\/js\/[^"]*"[^>]*>\s*<\/script>\s*/gi, '');

  // The demo firm's own sections. "Two partners, eleven solicitors, one office" and "Three
  // conversations, in order" are the demo firm's claims, and a claim about how many lawyers work here
  // is exactly the kind of fact we cannot read from a website and must not print.
  for (const id of ['approach']) {
    if (removeSection(out, id) !== out) dropped.push(`${id} (the demo firm's own claim, not this firm's)`);
    out = removeSection(out, id);
  }
  // People: a law firm with no faces is the least useful page it can have, so the section stays and the
  // demo firm's three invented partners are replaced by the names and roles the site itself published.
  // With no names read there is nothing to show, and an empty people section would be worse than none.
  const people = (pack.people || []).filter((p) => p && p.name).slice(0, 6);
  if (people.length) {
    const section = /<section\b[^>]*id="people"[\s\S]*?<\/section>\s*/i;
    const rows = people.map((p) => {
      const role = String(p.role || '').replace(/\s+/g, ' ').trim()
        .replace(/\s+profile$/i, '').replace(/[\s,.;:]+$/, '');
      return `<div class="partner-row" data-reveal>\n            <h3>${esc(p.name)}</h3>`
        + `${role ? `<p class="small muted" style="margin-block-start: var(--space-2xs)">${esc(role)}</p>` : ''}</div>`;
    }).join('\n          ');
    const photo = people.find((p) => p.photo);
    const head = `<h2 class="display-3">People</h2>`;
    const img = photo
      ? `<div class="partner-img" data-reveal="fade" data-reactive><img src="${esc(photo.photo)}" alt="${esc(photo.name)}" width="1000" height="1250" loading="lazy"></div>`
      : '';
    const block = `<section class="section" id="people">\n    <div class="wrap partners">\n      ${img}\n`
      + `      <div class="stack stack--l">\n        <div class="stack">\n          ${head}\n        </div>\n`
      + `        <div>\n          ${rows}\n        </div>\n      </div>\n    </div>\n  </section>\n`;
    if (section.test(out)) { out = out.replace(section, block); filled.push(`${people.length} people`); }
  } else {
    if (removeSection(out, 'people') !== out) dropped.push('people (the site publishes no names we could read)');
    out = removeSection(out, 'people');
  }
  const quote = /<section class="section quote-band"[\s\S]*?<\/section>\s*/i;
  if (quote.test(out)) { out = out.replace(quote, ''); dropped.push('quote band (demo copy)'); }

  // Practice areas: the template's four demo areas become the firm's own, with their own wording where
  // the site gives any. Fewer areas means fewer cards, not padded ones.
  if (areas.length) {
    const cards = areas.slice(0, 9).map((a, i) => {
      const detail = String(a.detail || a.description || '').trim();
      return `<article class="area"><span class="area__n">${String(i + 1).padStart(2, '0')}</span>`
        + `<h3>${esc(a.name)}</h3>${detail ? `<p>${esc(detail)}</p>` : ''}</article>`;
    }).join('\n            ');
    const list = /<div class="areas"[^>]*>[\s\S]*?<\/div>\s*(?=<\/div>|<\/section>)/i;
    if (list.test(out)) {
      out = out.replace(list, `<div class="areas">\n            ${cards}\n          </div>`);
      filled.push(`${areas.length} practice areas`);
    }
  } else {
    // No areas read means no areas section: the template's four demo practice areas are another firm's
    // work, and printing them would tell a client we do family and commercial law on their behalf.
    out = out.replace(/<section\b[^>]*id="areas"[\s\S]*?<\/section>\s*/i, '');
    out = out.replace(/<a href="#areas">[\s\S]*?<\/a>/gi, '');
    dropped.push('practice areas (the site lists none we could read, so the section and its links are gone)');
  }

  // The hero: the firm's own headline and its own sentence. The demo's "Quiet counsel for loud
  // problems" is a line written for a firm that does not exist, and it is the first thing a reader
  // sees, so it cannot survive.
  const heroHeadline = String(brief?.contentPack?.hero?.headline || brief?.name || '').replace(/\s*[|]\s*/g, ' ').trim();
  if (heroHeadline) {
    out = out.replace(/<h1\b([^>]*)>[\s\S]*?<\/h1>/i, (m, attrs) => `<h1${attrs}>${esc(heroHeadline)}</h1>`);
    filled.push('hero headline');
  }
  // The site's own description is sometimes cut off mid-sentence with an ellipsis by whoever wrote it.
  // A sentence that ends in "…" is not a sentence, so the tail goes rather than shipping "[…]".
  // A site's own description is often cut off mid-sentence on its front page ("... child custody
  // issues, suffering"). On the old site a reader scrolled past it; here it is the first paragraph, so
  // a fragment reads as our mistake. The words stay the site's own: the sentence that breaks off is
  // dropped, and nothing is written to fill the gap.
  const wholeSentences = (value) => {
    const text = String(value || '').replace(/\s*\[\s*\u2026\s*\]\s*$/, '').replace(/\s*\u2026\s*$/, '').trim();
    if (!text || /[.!?]["')\]]?$/.test(text)) return text.replace(/\s+/g, ' ');
    const cut = Math.max(text.lastIndexOf('. '), text.lastIndexOf('! '), text.lastIndexOf('? '));
    return cut > 40 ? text.slice(0, cut + 1).replace(/\s+/g, ' ').trim() : '';
  };
  const heroLede = wholeSentences(brief?.contentPack?.hero?.lede || brief?.contentPack?.brand?.tagline || '');
  if (heroLede) {
    out = out.replace(/<p class="lede">[\s\S]*?<\/p>/, `<p class="lede">${esc(heroLede)}</p>`);
    filled.push('hero lede');
  } else {
    out = out.replace(/<p class="lede">[\s\S]*?<\/p>/, '');
    dropped.push('hero lede (the site states no tagline)');
  }
  if (phoneDigits) {
    out = out.replace(/(<div class="hero__actions">\s*)<a class="btn" href="#contact"([^>]*)>\s*Request a consultation/,
      `$1<a class="btn" href="tel:${esc(phoneHref)}"$2>Call ${esc(phoneDisplay)}`);
    filled.push('hero call action (dials the firm instead of scrolling to a form)');
  }
  if (city) out = out.replace(/<p class="eyebrow">[\s\S]*?<\/p>/, `<p class="eyebrow">${esc(city)}</p>`);
  else out = out.replace(/<p class="eyebrow">[\s\S]*?<\/p>/, '');
  // The hero's background is the demo's stock photograph with a caption that says so. With no
  // photograph of the firm's own it goes, and the hero becomes type on the page's own surface.
  out = out.replace(/<div class="hero__bg"[\s\S]*?<\/div>\s*/i, '');
  dropped.push('hero background (the demo firm\u2019s stock photograph)');

  // The template's form posts to a mailto: and stores nothing, and this factory's own gate refuses a
  // form that goes nowhere. So the section carries the firm's real routes instead of a form that would
  // pretend to submit: the phone first, then the email. Whether a working form is kept is the owner's
  // call, and it needs a backend before it can be one.
  const form = /<form\b[^>]*action="mailto:[^"]*"[\s\S]*?<\/form>/i.exec(out);
  if (form) {
    // The address and the email are printed in the contact lines above, and the call sits at the top
    // of the section, so the form is removed rather than replaced with a second copy of them.
    out = out.replace(form[0], '');
    dropped.push('contact form (its action was a mailto: and stored nothing)');
  }
  if (phoneDigits) {
    const callBlock = `<div class="contact-call" style="margin-block:var(--space-s) var(--space-m)">`
      + `<a class="btn" href="tel:${esc(phoneHref)}">Call ${esc(phoneDisplay)}</a></div>`;
    out = out.replace(/(<section\b[^>]*id="contact"[\s\S]*?<h2[^>]*>[\s\S]*?<\/h2>)/i, `$1${callBlock}`);
    filled.push('call button at the top of the contact section');
  }

  // The demo's heading and lede over the areas and the contact block.
  out = out.replace(/<h2 class="display-3" data-unclip>[\s\S]*?<\/h2>/, '<h2 class="display-3">What we do</h2>');
  out = out.replace(/<p class="muted measure">If your matter sits outside these[\s\S]*?<\/p>/, '');
  out = out.replace(/<h2 class="display-3">Start with a conversation\.<\/h2>/, '<h2 class="display-3">Get in touch</h2>');
  out = out.replace(/<p class="muted measure">Tell us what has happened[\s\S]*?<\/p>/, '');

  // Contact block: the firm's own address, phone, email and hours, or nothing.
  // Where the practice actually is: a firm with two offices prints both, and the states it serves.
  // These are the site's own words, read from its contact page.
  const offices = (contact.offices || []).filter((o) => o && o.address);
  const serviceArea = String(contact.serviceArea || '').trim();
  const officeLines = offices.map((o) => `<p class="mono">${esc(o.label)} office \u00b7 ${esc(o.address)}</p>`).join('\n          ');
  const serviceLine = serviceArea ? `<p class="small muted">Service area: ${esc(serviceArea)}</p>` : '';
  if (offices.length) filled.push(`${offices.length} office address${offices.length > 1 ? 'es' : ''}`);
  if (serviceArea) filled.push('service area line');

  const contactLines = [
    // When the firm lists its offices, the first of them is already printed above: one address, once.
    address && !offices.length ? `<p class="mono">${esc(address)}</p>` : '',
    email ? `<p class="mono"><a href="mailto:${esc(email)}">${esc(email)}</a></p>` : '',
    hours.length ? `<p class="small muted">${hours.map(esc).join(' \u00b7 ')}</p>` : ''
  ].filter(Boolean).join('\n          ');
  out = out.replace(/<p class="mono">One St Peter[\s\S]*?<\/p>\s*<p class="mono">[\s\S]*?<\/p>\s*(?:<p class="small muted">[\s\S]*?<\/p>)?/, contactLines);
  // The contact block's own stack gets the offices and the service area, above the email line.
  out = out.replace(/(<section\b[^>]*id="contact"[\s\S]*?<div class="stack stack--s">)([\s\S]*?)(<\/div>)/i,
    (whole, open, inner, close) => (offices.length || serviceArea ? `${open}${officeLines}${serviceLine}${inner}${close}` : whole));
  if (contactLines) filled.push('contact block');

  // The footer's regulator line is a claim about a real regulator. It goes, and the space is left for
  // the firm's own statement if its site makes one.
  const regulator = /<p class="small"[^>]*>One St Peter's Square[\s\S]*?<\/p>/;
  if (regulator.test(out)) {
    const footerLine = [address && !offices.length ? esc(address) : '',
    ...offices.map((o) => `${esc(o.label)}: ${esc(o.address)}`),
    phone ? `<a href="tel:${esc(phoneHref)}">${esc(phoneDisplay)}</a>` : '',
    email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : '']
      .filter(Boolean).join('<br>');
    out = out.replace(regulator, `<p class="small" style="margin-block-start: var(--space-s)">${footerLine}</p>`);
    dropped.push('demo firm\u2019s regulator number and address (a claim about a regulator, not this firm\u2019s)');
  }

  // The footer's practice list mirrors the areas, so it cannot outlive them.
  const footerList = /<h2>Practice<\/h2>\s*<p class="small">[\s\S]*?<\/p>/;
  if (footerList.test(out)) {
    out = areas.length
      ? out.replace(footerList, `<h2>Practice</h2>\n      <p class="small">${areas.slice(0, 6).map((a) => `<a href="#areas">${esc(a.name)}</a>`).join('<br>')}</p>`)
      : out.replace(footerList, '');
  }
  out = out.replace(/<h2>Practice info<\/h2>\s*<p class="small">[\s\S]*?<\/p>/, '');

  // A nav link to a section that is no longer on the page is a dead end: the link goes with the
  // section. Anchors that still resolve stay.
  const presentIds = new Set([...out.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  out = out.replace(/<a\b([^>]*href="#([^"]+)"[^>]*)>([\s\S]*?)<\/a>/gi, (whole, attrs, id, label) => (presentIds.has(id) ? whole : ''));
  out = out.replace(/<li>\s*<\/li>/g, '').replace(/<nav[^>]*>\s*<\/nav>/gi, '');

  // The demo firm's statistics are claims about work it never did ("recovered for clients ... since
  // 2019"). A figure like that is the most dangerous thing on a page built from someone else's site,
  // so the whole block goes rather than being recoloured.
  const stats = /<div class="stat"[\s\S]*?<\/div>\s*(?=<\/div>|<\/section>)/gi;
  if (stats.test(out)) { out = out.replace(stats, ''); dropped.push('demo statistics (claims about work this firm never did)'); }

  // The template's own credit line ("demo template · ansy design kit ... photography: unsplash") is
  // about the demo, not about this firm, and a client's page is not the place for our credits.
  out = out.replace(/<p[^>]*>[^<]*demo template[\s\S]*?<\/p>/gi, '');
  out = out.replace(/<p[^>]*>[^<]*ansy design kit[\s\S]*?<\/p>/gi, '');

  // The template paints a dark surface and then colours several of its own elements with --ink, which
  // is the dark text token: on this surface those elements are invisible (measured 1:1). They inherit
  // the surface's own colour instead, which is what the rest of the hero already does.
  out = out.replace(/<\/head>/i, `<style id="law-surface">.hero{min-block-size:auto}.hero__inner{padding-block:clamp(2.5rem,7vh,5rem) var(--space-xl)}@media (max-width:40rem){.site-header__inner{flex-wrap:nowrap;gap:var(--space-2xs)}.site-header .brand{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.site-header .header-actions{display:flex!important;flex:0 0 auto;margin-inline-start:auto}.site-header .header-actions .btn{display:none!important}.site-header .brand{font-size:.78em;letter-spacing:.02em}.site-header .header-actions a{white-space:nowrap;display:inline-block!important}.hero .hero__actions{flex-wrap:wrap!important;align-items:center}.hero .hero__actions>.link{white-space:normal!important;flex:1 1 100%}}.section{padding-block:clamp(2.75rem,6vh,4.5rem)}.site-header .nav a,.eyebrow,.lede,.hero__meta,.area,.area h3,.area p,.area__n,.site-footer,.site-footer a,.site-footer p,.site-footer h2,.site-footer .brand,.partner-row,.partner-row h3,.partner-row p,.stack p,.stack p.small,.mono{color:inherit}</style>\n</head>`);

  // The hero's meta line is the demo firm's credentials ("established 2004", "SRA", "Legal 500"): a
  // regulator in another country and an award this firm never won. It goes entirely.
  if (/<div class="hero__meta"[\s\S]*?<\/div>/i.test(out)) {
    out = out.replace(/<div class="hero__meta"[\s\S]*?<\/div>\s*/i, '');
    dropped.push('hero credentials (the demo firm\u2019s regulator and awards)');
  }
  // The favicon is the demo firm's own mark, and the path pointed at a file the build never produced:
  // another firm's symbol as this firm's icon, plus a 404 in the console.
  if (/<link[^>]*rel="icon"[^>]*>/i.test(out)) {
    out = out.replace(/<link[^>]*rel="icon"[^>]*>\s*/gi, '');
    dropped.push('favicon (the demo firm\u2019s mark)');
  }

  // A section with nothing left in it is removed, not left standing: an empty band says "something is
  // missing here", and a section that is gone says "this firm does not publish that". The second is
  // true and the first is a defect.
  const strippedSections = [];
  out = out.replace(/<section\b([^>]*)>([\s\S]*?)<\/section>/gi, (whole, attrs, body) => {
    const words = body.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    // A row of names is short and complete: a people section holds a name and a role, which is
    // fewer than forty characters, so counting characters alone would delete a section that has
    // exactly the content it should have.
    if (words.length >= 40 || /\bpartner-row\b/.test(body)) return whole;
    const id = (/\bid="([^"]+)"/.exec(attrs) || [, ''])[1];
    strippedSections.push(id || 'unnamed');
    return '';
  });
  if (strippedSections.length) dropped.push(`empty sections removed: ${strippedSections.join(', ')}`);
  out = out.replace(/(<hr\b[^>]*>\s*){2,}/gi, '<hr>');

  // The navigation is built from the sections that survived, not from the template's own list: a nav
  // that offers a section the page does not have is a promise the page breaks on the first click.
  const surviving = [...out.matchAll(/<section\b[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/section>/gi)]
    .map((m) => {
      const heading = (/<h2\b[^>]*>([\s\S]*?)<\/h2>/i.exec(m[2]) || [, ''])[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      return { id: m[1], label: heading };
    })
    .filter((x) => x.label);
  const nav = /<nav\b[^>]*class="[^"]*\bnav\b[^"]*"[^>]*>[\s\S]*?<\/nav>/i;
  if (nav.test(out) && surviving.length) {
    out = out.replace(nav, `<nav class="nav" aria-label="Primary">${surviving.map((x) => `<a href="#${x.id}">${esc(x.label)}</a>`).join('')}</nav>`);
    filled.push(`navigation rebuilt from ${surviving.length} surviving section(s)`);
  } else if (nav.test(out)) {
    out = out.replace(nav, '');
    dropped.push('navigation (no section survived to link to)');
  }

  // One number, everywhere: every tel: href on the page is the firm's own, printed the same way. The
  // template carried the demo firm's UK number in a second place, and a page that dials a stranger's
  // number is the worst defect this build can ship.
  if (phoneDigits) {
    out = out.replace(/href=["']tel:[^"']*["']/gi, `href="tel:${esc(phoneHref)}"`);
    out = out.replace(/\+44\s?161\s?240\s?7788/g, phoneDisplay).replace(/\+441612407788/g, phoneDisplay);
    out = out.replace(/>\s*\+?1?612\s?518\s?0652\s*</g, `>${esc(phoneDisplay)}<`);
    const distinct = new Set([...out.matchAll(/href="tel:([^"]+)"/g)].map((m) => m[1]));
    if (distinct.size > 1) dropped.push(`extra tel: numbers removed (${[...distinct].join(', ')})`);
  }

  // Anything of the demo firm still standing is a failure, not a detail.
  const leftovers = ['Halloran', 'Pike', 'St Peter', 'Manchester', 'Solicitors Regulation Authority', '624118', 'halloranpike'];
  for (const token of leftovers) {
    if (out.includes(token)) {
      out = out.split(token).join('');
      dropped.push(`demo text "${token}" removed`);
    }
  }

  // The header on a phone has the wordmark and the number and no way to reach another page. The menu
  // goes on every build of this template, not on one page of one site.
  return { html: ensureMobileNav(out), filled, dropped, name };
}
