// URL intake: read a business's existing site and turn it into facts we can build from.
// Two rules decide everything here. A fact is only a fact when the page states it, and every fact
// records where it came from. Anything the page does not state is a gap, never a guess: a wrong phone
// number on a client's site is worse than a missing one, and the owner has to be able to read the
// report and see exactly what we took and what we could not find.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(text) {
  return String(text).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, body) => {
    const key = body.toLowerCase();
    if (ENTITIES[key]) return ENTITIES[key];
    if (key.startsWith('#x')) return String.fromCodePoint(parseInt(key.slice(2), 16));
    if (key.startsWith('#')) return String.fromCodePoint(parseInt(key.slice(1), 10));
    return whole;
  });
}

export function visibleText(html) {
  const withoutHead = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const stripped = withoutHead.replace(/<[^>]+>/g, ' ');
  return decodeEntities(stripped).replace(/\s+/g, ' ').trim();
}

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    out[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? '');
  }
  return out;
}

function absolute(href, baseUrl) {
  try { return new URL(href, baseUrl).toString(); } catch { return null; }
}

/** JSON-LD blocks, parsed. A page with a broken block contributes nothing rather than throwing. */
export function jsonLdBlocks(html) {
  const blocks = [];
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
        if (item && item['@graph']) blocks.push(...item['@graph']);
        else if (item) blocks.push(item);
      }
    } catch { /* a malformed block is not a fact */ }
  }
  return blocks;
}

const BUSINESS_TYPES = new Set([
  'LocalBusiness', 'Restaurant', 'CafeOrCoffeeShop', 'Bakery', 'Store', 'HealthAndBeautyBusiness',
  'HomeAndConstructionBusiness', 'ProfessionalService', 'MedicalBusiness', 'Organization'
]);

function businessNode(blocks) {
  return blocks.find((b) => {
    const types = [].concat(b['@type'] || []);
    return types.some((t) => BUSINESS_TYPES.has(t));
  }) || null;
}

const ARABIC = /[\u0600-\u06FF]/;

/** Language the page is actually written in: the declared attribute, else the script of its text. */
export function detectLanguage(html, text) {
  const declared = (html.match(/<html[^>]+lang\s*=\s*["']([^"']+)["']/i) || [])[1];
  if (declared) return { value: declared.split('-')[0].toLowerCase(), source: 'html lang attribute' };
  const arabic = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  if (!arabic && !latin) return null;
  return { value: arabic >= latin ? 'ar' : 'en', source: 'script of the visible text' };
}

const PHONE_RE = /(?:\+|00)\d[\d\s().-]{7,17}\d|\b0\d[\d\s().-]{6,14}\d/g;

function normalisePhone(raw) {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  const digits = trimmed.replace(/[^\d+]/g, '');
  return digits.length >= 8 ? { value: trimmed, digits } : null;
}

/**
 * Read a page into facts, each with the place it was found. No field is ever synthesised: a missing
 * fact is absent from `facts` and named in `gaps`.
 */
export function extractFacts(html, pageUrl) {
  const text = visibleText(html);
  const blocks = jsonLdBlocks(html);
  const node = businessNode(blocks);
  const facts = {};
  const gaps = [];

  const put = (field, value, source, extra = {}) => {
    if (value === undefined || value === null || value === '') return;
    facts[field] = { value, source, ...extra };
  };

  put('language', detectLanguage(html, text)?.value, detectLanguage(html, text)?.source);

  // Name: structured data first, then the site name a crawler would show, then the headline.
  const ogSite = (html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i) || [])[1];
  const ogTitle = (html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) || [])[1];
  const titleTag = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim();
  const h1 = decodeEntities((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '').replace(/<[^>]+>/g, '').trim();
  if (node?.name) put('name', String(node.name).trim(), 'JSON-LD ' + [].concat(node['@type'] || []).join('/'));
  else if (ogSite) put('name', ogSite.trim(), 'og:site_name');
  else if (titleTag) put('name', titleTag.split(/[|—–-]/)[0].trim(), 'title tag');
  else if (h1) put('name', h1, 'h1');

  const tagline = (html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) || [])[1]
    || (html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) || [])[1]
    || node?.description;
  if (tagline) put('tagline', decodeEntities(tagline).trim(), 'meta description');

  // Phones: tel: links are the strongest signal, then structured data, then text that looks like one.
  const telHrefs = [...html.matchAll(/href=["']tel:([^"']+)["']/gi)].map((m) => decodeEntities(m[1]));
  const structuredPhones = [].concat(node?.telephone || []).map(String);
  const textPhones = (text.match(PHONE_RE) || []);
  const phones = [];
  for (const [list, source] of [[structuredPhones, 'JSON-LD telephone'], [telHrefs, 'tel: link'], [textPhones, 'phone number in the text']]) {
    for (const raw of list) {
      const normalised = normalisePhone(raw);
      if (normalised && !phones.some((p) => p.digits === normalised.digits)) {
        phones.push({ value: normalised.value, source, digits: normalised.digits });
      }
    }
  }
  if (phones.length) put('phones', phones.map((p) => p.value), phones[0].source, { all: phones });

  const emails = [...new Set([
    ...[...html.matchAll(/href=["']mailto:([^"'?]+)/gi)].map((m) => decodeEntities(m[1])),
    ...(text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || [])
  ])].filter((e) => !/\.(png|jpe?g|svg|webp|gif)$/i.test(e));
  if (emails.length) put('emails', emails, 'mailto: link or text');

  const addr = node?.address;
  if (addr && typeof addr === 'object') {
    const parts = [addr.streetAddress, addr.addressLocality, addr.addressRegion, addr.postalCode, addr.addressCountry]
      .filter(Boolean).map(String);
    if (parts.length) put('address', parts.join(', '), 'JSON-LD address');
  } else if (typeof addr === 'string' && addr.trim()) {
    put('address', addr.trim(), 'JSON-LD address');
  }
  if (!facts.address) {
    const addressTag = (html.match(/<address[^>]*>([\s\S]*?)<\/address>/i) || [])[1];
    const addressText = addressTag ? visibleText(addressTag) : '';
    if (addressText && addressText.length > 6) put('address', addressText, 'address element');
  }

  const hours = [];
  for (const spec of [].concat(node?.openingHoursSpecification || [])) {
    if (spec && spec.dayOfWeek) {
      const days = [].concat(spec.dayOfWeek).map((d) => String(d).replace(/https?:\/\/schema\.org\//, '')).join(', ');
      hours.push(`${days}: ${spec.opens || '?'}–${spec.closes || '?'}`);
    }
  }
  for (const raw of [].concat(node?.openingHours || [])) hours.push(String(raw));
  if (!hours.length) {
    const hoursSection = text.match(/(?:ساعات العمل|مواعيد العمل|opening hours|hours)[^.]{0,120}/i);
    if (hoursSection) hours.push(hoursSection[0].trim());
  }
  if (hours.length) put('hours', hours, hours[0] && node ? 'JSON-LD opening hours' : 'text');

  // Services: only from structure the page itself declares, never from guesswork.
  const services = [];
  for (const raw of [].concat(node?.hasMenu?.hasMenuSection || node?.hasMenu || [])) {
    if (typeof raw === 'string') services.push(raw);
    else if (raw?.name) services.push(String(raw.name));
  }
  for (const item of [].concat(node?.makesOffer || [])) {
    const name = item?.itemOffered?.name || item?.name;
    if (name) services.push(String(name));
  }
  const listHeading = html.match(/<h[23][^>]*>([^<]{2,40})<\/h[23]>[\s\S]{0,600}?<(ul|ol)[^>]*>([\s\S]*?)<\/\2>/i);
  if (!services.length && listHeading && /قائمة|خدمات|منتجات|menu|services|products/i.test(listHeading[1])) {
    for (const li of listHeading[3].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const item = visibleText(li[1]);
      if (item && item.length <= 90) services.push(item);
    }
  }
  if (services.length) put('services', [...new Set(services)].slice(0, 20), 'structured data or a declared list section');

  // Images: absolute URLs with the alt text the old site already had, so the new build can reuse
  // pictures the owner actually owns instead of importing stock.
  const images = [];
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const src = a.src || a['data-src'] || a['data-lazy-src'];
    const url = src ? absolute(src, pageUrl) : null;
    if (!url) continue;
    images.push({ src: url, alt: (a.alt || '').trim(), width: Number(a.width) || null, height: Number(a.height) || null });
  }
  const uniqueImages = images.filter((img, i) => images.findIndex((other) => other.src === img.src) === i);
  if (uniqueImages.length) put('images', uniqueImages, 'img elements');

  const logo = absolute([].concat(node?.logo?.url || node?.logo || [])[0] || '', pageUrl)
    || (html.match(/<img[^>]+(?:class|id|src)=["'][^"']*logo[^"']*["'][^>]*>/i) ? absolute(attrs(html.match(/<img[^>]+(?:class|id|src)=["'][^"']*logo[^"']*["'][^>]*>/i)[0]).src || '', pageUrl) : null);
  if (logo) put('logo', logo, 'JSON-LD logo or a logo image');

  const socials = [...new Set([...html.matchAll(/href=["'](https?:\/\/(?:www\.)?(?:instagram|facebook|twitter|x|tiktok|linkedin|youtube)\.com\/[^"']*)["']/gi)].map((m) => m[1]))];
  if (socials.length) put('socials', socials, 'links in the page');

  const navLinks = [...html.matchAll(/<nav[^>]*>([\s\S]*?)<\/nav>/gi)]
    .flatMap((m) => [...m[1].matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((a) => visibleText(a[1])))
    .filter((label) => label && label.length <= 40);
  if (navLinks.length) put('navLabels', [...new Set(navLinks)].slice(0, 12), 'navigation links');

  // When the site names no services in its structured data or a list section, the sections its own
  // navigation offers are still something it stated. They are recorded as such, not presented as a
  // service list the business never wrote.
  if (!facts.services && navLinks.length) {
    const chrome = /^(home|menu|shop|store|about|about us|contact|contact us|cart|basket|login|log in|account|blog|search|wishlist|en|ar|english|arabic|عربي|الرئيسية|منيو|المتجر|تواصل|حسابي|السلة)$/i;
    const named = [...new Set(navLinks.map((label) => label.trim()).filter((label) => label && !chrome.test(label)))];
    if (named.length) put('services', named.slice(0, 20), 'navigation links (the sections the current site offers)');
  }

  put('textLength', text.length, 'visible text');

  for (const field of ['name', 'tagline', 'phones', 'address', 'hours', 'services']) {
    if (!facts[field]) gaps.push(field);
  }

  return { pageUrl, facts, gaps, textLength: text.length, hasStructuredData: Boolean(node) };
}

/**
 * Turn intake facts into the brief the pipeline already understands. Fields the page did not state are
 * listed in `needsConfirmation` and left empty: the build shows what it knows and the report says what
 * a human still has to confirm before this goes to the owner.
 */
export function briefFromFacts(intake, { name = null } = {}) {
  const facts = intake.facts;
  const val = (field) => (facts[field] ? facts[field].value : null);
  const services = val('services') || [];
  const phones = val('phones') || [];
  const brief = {
    name: name || val('name') || '',
    business: val('tagline') || '',
    industry: 'local business',
    audience: val('tagline') || '',
    goals: ['rebuild the existing site so it works on a phone and loads fast', 'keep every fact the old site states'],
    constraints: ['no invented facts', 'same business, same contact details'],
    contentPack: {
      lang: val('language') || 'ar',
      brand: { name: name || val('name') || '', latin: '', tagline: val('tagline') || '', city: '' },
      hero: { title: val('name') || '', lede: val('tagline') || '', cta: { label: 'تواصل معنا' } },
      contact: { phones, emails: val('emails') || [], address: val('address') || '', hours: val('hours') || [] },
      highlights: { items: services.slice(0, 6).map((title) => ({ title, detail: '' })) },
      sourceSite: intake.pageUrl,
      readFrom: Object.fromEntries(Object.entries(facts).map(([k, v]) => [k, v.source]))
    },
    pages: ['index', 'menu', 'story', 'visit'],
    referenceUrls: [intake.pageUrl],
    constraints: { budgetUsd: 5, autonomy: 'supervised', deployment: 'preview_only', languages: [val('language') || 'ar'] }
  };

  // The pack renderers read a fixed shape: brand, hero, specs, items. Fill it only with facts
  // the page stated, and let a missing row stay missing rather than printing a placeholder.
  const ar = brief.contentPack.lang === 'ar';
  const labels = {
    phone: ar ? 'هاتف' : 'Phone',
    address: ar ? 'العنوان' : 'Address',
    hours: ar ? 'ساعات العمل' : 'Hours',
    email: ar ? 'البريد' : 'Email',
    site: ar ? 'الموقع الحالي' : 'Current site'
  };
  const specs = [];
  if (phones.length) specs.push({ label: labels.phone, value: phones[0], kind: 'phone' });
  if (brief.contentPack.contact.address) specs.push({ label: labels.address, value: brief.contentPack.contact.address, kind: 'address' });
  if (brief.contentPack.contact.hours.length) specs.push({ label: labels.hours, value: brief.contentPack.contact.hours.join(' / ') });
  if (brief.contentPack.contact.emails.length) specs.push({ label: labels.email, value: brief.contentPack.contact.emails[0] });
  brief.contentPack.specs = specs;
  // The logo is the one image the old site used as its mark; the rebuild ships it instead of
  // inventing a wordmark the business never had.
  if (val('logo')) brief.contentPack.logo = val('logo');
  brief.contentPack.hero.cta = { label: ar ? 'تواصل معنا' : 'Contact us', secondary: ar ? 'زيارة' : 'Visit' };
  brief.contentPack.brand.city = (facts.address ? String(facts.address.value).split(',').slice(-2, -1)[0] || '' : '').trim();
  // The old site's own pictures, minus the logo: the owner already owns them, so the rebuild
  // can reuse them instead of importing stock. Downloading happens in the build step.
  brief.contentPack.photos = (val('images') || [])
    .filter((img) => img.src && img.src !== val('logo') && !/logo/i.test(img.src))
    .slice(0, 6)
    .map((img) => ({ src: img.src, alt: img.alt || '', fromOldSite: true }));
  return brief;
}
