// URL intake: read a business's existing site and turn it into facts we can build from.
// Two rules decide everything here. A fact is only a fact when the page states it, and every fact
// records where it came from. Anything the page does not state is a gap, never a guess: a wrong phone
// number on a client's site is worse than a missing one, and the owner has to be able to read the
// report and see exactly what we took and what we could not find.

// Named entities that carry meaning on a business page: a currency written as &euro; is still a
// price, and a dash written as &ndash; is still the separator in an opening-hours line.
const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'",
  euro: '€', pound: '£', cent: '¢', yen: '¥', dollar: '$',
  mdash: '—', ndash: '–', hellip: '…', middot: '·', bull: '•', times: '×', deg: '°',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©', reg: '®'
};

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

// A US number is the one phone format with no leading 0 or country code, so a pattern built around
// those two prefixes cannot see "203-348-7722" at all. Separators are required in the US branch so a
// long figure in the page's text is not read as a phone.
export const PHONE_RE = /(?:\+|00)\d[\d\s().-]{7,17}\d|\b0\d[\d\s().-]{6,14}\d|\b1[\s.-]?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}\b|\b\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g;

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


// An <address> element is written for a reader, not for a parser: it carries the office label, the
// phone number and the postcode on lines that flatten into one string. The address is the part that
// is an address, with commas where the lines were.
function cleanAddressText(raw) {
  let t = String(raw)
    .replace(/\b(?:tel|telephone|phone|fax|call)\s*[:.]?\s*\(?\d[\d().\s+-]{6,}/gi, ' ')
    .replace(/\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}/g, ' ')
    .replace(/\b[A-Z][A-Z]+(?:\s+[A-Z]+)?\s+OFFICE\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // The city, state and postcode end the address; everything before it is the street part.
  const tail = /(.*?)((?!(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Boulevard|Blvd|Way|Court|Ct|Place|Pl)\b)[A-Z][A-Za-z]+(?:\s[A-Z][A-Za-z]+)?,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?)\s*$/.exec(t);
  if (tail) t = `${tail[1].trim()}, ${tail[2].trim()}`;
  t = t.replace(/\b(P\.?\s?O\.?\s?Box\s+\d+)\s+(?=\d)/i, '$1, ');
  return t.replace(/\s*,\s*/g, ', ').replace(/^[,\s]+|[,\s]+$/g, '');
}

  put('language', detectLanguage(html, text)?.value, detectLanguage(html, text)?.source);

  // Name: structured data first, then the site name a crawler would show, then the headline.
  const ogSite = (html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i) || [])[1];
  const ogTitle = (html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) || [])[1];
  const titleTag = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim();
  const h1 = decodeEntities((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '').replace(/<[^>]+>/g, '').trim();
  // og:site_name is often a descriptor rather than a name: "Criminal Law Attorney, Llano, TX" is what
  // the firm does and where, not what it is called. The name is the shortest candidate that is not a
  // comma-separated descriptor, and the fact records which one won.
  const titleName = titleTag ? titleTag.split(/[|\u2014\u2013-]/)[0].trim() : '';
  const nameCandidates = [
    ogSite ? { value: ogSite.trim(), source: 'og:site_name' } : null,
    titleName ? { value: titleName, source: 'title tag' } : null,
    h1 ? { value: h1, source: 'h1' } : null
  ].filter(Boolean);
  if (node?.name) put('name', String(node.name).trim(), 'JSON-LD ' + [].concat(node['@type'] || []).join('/'));
  else if (nameCandidates.length) {
    const ranked = [...nameCandidates].sort((a, b) => (Number(a.value.includes(',')) - Number(b.value.includes(','))) || (a.value.length - b.value.length));
    put('name', ranked[0].value, ranked[0].source);
  }

  const tagline = (html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) || [])[1]
    || (html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) || [])[1]
    || node?.description;
  if (tagline) put('tagline', decodeEntities(tagline).trim(), 'meta description');

  // Phones: tel: links are the strongest signal, then structured data, then text that looks like one.
  const telHrefs = [...html.matchAll(/href=["']tel:([^"']+)["']/gi)].map((m) => decodeEntities(m[1]));
  const structuredPhones = [].concat(node?.telephone || []).map(String);
  const textPhones = (text.match(PHONE_RE) || []);
  // What the link prints and what it dials can disagree, and the printed number is the one the firm
  // means: "displayed (612) 338-6900, href tel:+16125180652" is a typo in the href, not two numbers.
  // The printed digits win, and the disagreement is recorded rather than smoothed over.
  const printedPhones = [];
  const telMismatch = [];
  const supersededHrefDigits = new Set();
  for (const m of html.matchAll(/<a\b[^>]*href=["']tel:([^"']+)["'][^>]*>([\s\S]{0,240}?)<\/a>/gi)) {
    const hrefDigits = String(normalisePhone(decodeEntities(m[1]))?.digits || '');
    const printed = normalisePhone(decodeEntities(m[2].replace(/<[^>]+>/g, ' ')));
    if (!printed || printed.digits.length < 10) continue;
    if (hrefDigits && hrefDigits !== printed.digits) {
      supersededHrefDigits.add(hrefDigits);
      telMismatch.push({ printed: printed.value, dialled: decodeEntities(m[1]).trim() });
      printedPhones.push({ ...printed, source: 'the number printed beside the tel: link (the link itself dialled a different number)' });
    }
  }
  if (telMismatch.length) {
    put('phoneMismatch', telMismatch, 'a tel: link whose printed number and dialled number differ');
  }
  const phones = [];
  const liveHrefs = telHrefs.filter((href) => !supersededHrefDigits.has(String(normalisePhone(href)?.digits || '')));
  for (const [list, source] of [[printedPhones, 'the number printed beside the tel: link'], [structuredPhones, 'JSON-LD telephone'], [liveHrefs, 'tel: link'], [textPhones, 'phone number in the text']]) {
    for (const raw of list) {
      const normalised = raw && typeof raw === 'object' && raw.digits ? raw : normalisePhone(raw);
      // A tel: href carrying an encoded payload ("tel:00420052006200720") is not a number anyone can
      // dial. It is dropped here rather than printed in a header, and the number the page actually
      // shows is picked up from the text instead.
      const dialable = normalised && normalised.digits.length >= 10 && normalised.digits.length <= 15
        && !/^(?:00\d{2}){3,}/.test(normalised.digits) && new Set(normalised.digits).size > 2;
      if (normalised && !dialable) continue;
      if (normalised && !phones.some((p) => p.digits === normalised.digits)) {
        phones.push({ value: normalised.value, source, digits: normalised.digits });
      }
    }
  }
  if (phones.length) put('phones', phones.map((p) => String(p.value).replace(/[^\d+ ]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean), phones[0].source, { all: phones });

  const emails = [...new Set([
    ...[...html.matchAll(/href=["']mailto:([^"'?]+)/gi)].map((m) => decodeEntities(m[1])),
    ...(text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || [])
  ])].filter((e) => !/\.(png|jpe?g|svg|webp|gif)$/i.test(e))
    // An address with no real domain ("info@divi") is a broken link, not a contact route. It is
    // dropped here so the rebuild never ships a mailto that goes nowhere.
    .filter((e) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e));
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
    const cleaned = addressText ? cleanAddressText(addressText) : '';
    if (cleaned && cleaned.length > 6) put('address', cleaned, 'address element');
  }
  // Offices: a firm with more than one address prints them in the same block, often with the town in
  // front ("Kennebunk: 2 Storer Street…"). Each one is a place a client can actually go, so each is
  // kept with the town that names it.
  const offices = [];
  const US_ADDRESS = /(?:(?:^|\n)\s*([A-Z][A-Za-z .'-]{2,22})\s*:\s*)?(\d{1,6}[A-Za-z]?\s+[A-Z][\w.'\u2019-]*(?:\s+[\w.'\u2019-]+){0,4})\s*,\s*(?:Suite|Ste\.?|Unit|#)\s*[\w-]+\s*,\s*([A-Z][A-Za-z .'-]{2,22})\s*,\s*([A-Z][A-Za-z]{1,12})\s+(\d{5})|(?:(?:^|\n)\s*([A-Z][A-Za-z .'-]{2,22})\s*:\s*)?(\d{1,6}[A-Za-z]?\s+[A-Z][\w.'\u2019-]*(?:\s+[\w.'\u2019-]+){0,4})\s*,\s*([A-Z][A-Za-z .'-]{2,22})\s*,\s*([A-Z][A-Za-z]{1,12})\s+(\d{5})/g;
  for (const m of visibleText(html).matchAll(US_ADDRESS)) {
    const label = String(m[1] || m[6] || '').trim();
    const street = m[2] || m[7];
    const city = m[3] || m[8];
    const state = m[4] || m[9];
    const zip = m[5] || m[10];
    const address = `${street}, ${city}, ${state} ${zip}`.replace(/\s+/g, ' ').trim();
    if (!offices.some((o) => o.address.toLowerCase() === address.toLowerCase())) {
      offices.push({ label: label || city, address });
    }
  }
  if (offices.length) put('offices', offices.slice(0, 4), 'addresses printed on the page');
  if (!facts.address && offices.length) put('address', offices[0].address, 'the first office address');

  if (!facts.address) {
    // A footer often prints the address as plain text, in a div or a paragraph, and an extractor that
    // only looks for <address> and JSON-LD then reports a confident "missing" about something the
    // page does show. Read the text: a street line, or a line carrying a postcode.
    const text = visibleText(html);
    const lines = text.split(/\n+/).map((s) => s.trim()).filter((s) => s && s.length < 140);
    const street = /\b\d+[A-Za-z]?\s+[A-Z][\w'\u2019.-]*(?:\s+[A-Z][\w'\u2019.-]*){0,4}\s+(Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Dr|Place|Pl|Square|Sq|Terrace|Park|Way|Close|Court|Crescent|Quay)\b/i;
    const postcode = /\b(?:Dublin|Cork|Galway|Limerick|Waterford)\s*\d{1,2}\b|\b[A-Z]\d{1,2}\s?[A-Z0-9]{2,4}\b/;
    const byStreet = lines.find((line) => street.test(line) && !/@|https?:/i.test(line));
    // An address is often printed on two lines, and the street word is often misspelt on the site
    // itself ("Benburb Steet"). A line with a number and a name, followed by a line carrying the city
    // and its number, is an address whatever the spelling of the suffix.
    let paired = '';
    for (let i = 1; i < lines.length && !paired; i += 1) {
      const next = lines[i];
      const prev = lines[i - 1];
      if (/\b(?:dublin|cork|galway|limerick|waterford)\s*\d{1,2}\b/i.test(next) && /\d/.test(prev) && prev.length < 80 && !/@|https?:/i.test(prev)) {
        paired = `${prev}, ${next}`;
      }
    }
    const byPostcode = lines.find((line) => postcode.test(line) && /\d/.test(line) && !/@|https?:/i.test(line));
    // The visible text is often one long run with no line breaks, so a line-based search finds nothing
    // and the report says "missing" about an address the page prints. Look at the characters before a
    // city and its number instead: that window is the street.
    let windowed = '';
    if (!byStreet && !paired) {
      const at = text.search(/\b(?:Dublin|Cork|Galway|Limerick|Waterford)\s*\d{1,2}\b/i);
      if (at > 0) {
        const before = text.slice(Math.max(0, at - 70), at).replace(/\s+/g, ' ').trim();
        const tail = before.split(/[\n|·•]/).pop().trim();
        if (tail.length >= 6 && tail.length <= 70 && /[A-Za-z]{3}/.test(tail) && !/@|https?:/i.test(tail)) windowed = `${tail}, ${text.slice(at).match(/\b(?:Dublin|Cork|Galway|Limerick|Waterford)\s*\d{1,2}\b/i)[0]}`;
      }
    }
    // The window can start mid-sentence ("day closed Holidays closed Visit us ... 84 Benburb Steet").
    // A house number followed by the street and the city is the address; keep that and drop the rest.
    const tidyAddress = (value) => {
      const m = String(value).match(/\d+[A-Za-z]?\s+(?:(?!\d)[^,]){2,60},+\s*(?:Dublin|Cork|Galway|Limerick|Waterford)\s*\d{1,2}/i);
      return m ? m[0].replace(/\s+/g, ' ').trim() : String(value).replace(/\s+/g, ' ').trim();
    };
    const hit = byStreet || paired || windowed || byPostcode;
    if (hit) put('address', tidyAddress(hit), 'street line in the page text');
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

  // A logo has to be an image. Resolving an empty string against the page URL yields the page
  // itself, and a build then ships an HTML page as its logo, which renders as a broken image.
  const logoRaw = String([].concat(node?.logo?.url || node?.logo || [])[0] || '');
  const logoImg = html.match(/<img[^>]+(?:class|id|src)=["'][^"']*logo[^"']*["'][^>]*>/i);
  const logo = (logoRaw ? absolute(logoRaw, pageUrl) : null)
    || (logoImg ? absolute(attrs(logoImg[0]).src || '', pageUrl) : null);
  const isImageUrl = (url) => Boolean(url) && /\.(png|jpe?g|svg|webp)(\?|$)/i.test(url);
  if (isImageUrl(logo)) put('logo', logo, 'JSON-LD logo or a logo image');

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

  // A storefront's actual information: products and prices, the FAQ, and each section with the text
  // under it. A rebuild that carries less than this is a prettier, emptier site, so these are read
  // before any styling decision is made.
  const ldBlocks = jsonLdBlocks(html);
  const faq = [];
  for (const block of ldBlocks) {
    if (!/FAQPage/i.test(String([].concat(block['@type'] || []).join(' ')))) continue;
    for (const q of [].concat(block.mainEntity || [])) {
      const question = String(q?.name || '').trim();
      const answer = visibleText(String(q?.acceptedAnswer?.text || '')).replace(/\s+/g, ' ').trim();
      if (question && answer) faq.push({ question, answer });
    }
  }
  for (const m of html.matchAll(/<details[^>]*>([\s\S]*?)<\/details>/gi)) {
    const q = (m[1].match(/<summary[^>]*>([\s\S]*?)<\/summary>/i) || [])[1];
    const question = q ? visibleText(q).replace(/\s+/g, ' ').trim() : '';
    const answer = visibleText(m[1].replace(/<summary[\s\S]*?<\/summary>/i, '')).replace(/\s+/g, ' ').trim();
    if (question && answer && !faq.some((f) => f.question.toLowerCase() === question.toLowerCase())) faq.push({ question, answer });
  }
  // Frameworks ship their JSON-LD inside a script payload with escaped quotes, where JSON.parse
  // never sees it. The questions are still the page's own words, so read them in that shape too.
  for (const m of html.matchAll(/\\"name\\":\\"([^"\\]{5,140})\\",\\"acceptedAnswer\\":\\{\\"@type\\":\\"Answer\\",\\"text\\":\\"([^"\\]{5,600})\\"/g)) {
    const question = m[1].replace(/\\+/g, '').trim();
    const answer = m[2].replace(/\\+/g, '').trim();
    if (question && answer && !faq.some((f) => f.question.toLowerCase() === question.toLowerCase())) faq.push({ question, answer });
  }
  if (faq.length) put('faq', faq.slice(0, 20), 'JSON-LD FAQPage or details/summary');
  // The page's own h1 is the business's own sentence about itself, and the description tag is what
  // it tells a search engine. Both are its words; a site title is not.
  // The first h1 on a page is not always the page's heading. Accessible-menu builds put a
  // screen-reader-only "Main menu" in one, and it won a real firm its hero. A heading that names the
  // navigation, or that is hidden from the reader, is chrome: the next h1 is the page's own.
  const H1_CHROME = /^(main menu|menu|navigation|nav|skip to (main )?content|search|breadcrumb|toggle navigation)$/i;
  const ownH1 = [...html.matchAll(/<h1\b([^>]*)>([\s\S]{0,400}?)<\/h1>/gi)]
    .filter((m) => !/aria-hidden=["']true|\bhidden\b|sr-only|screen-reader|visually-hidden/i.test(m[1]))
    .map((m) => m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .find((t) => t.length >= 3 && !H1_CHROME.test(t)) || '';
  if (ownH1) put('headline', ownH1, 'the page\'s own h1');
  const ownDescription = ((html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{20,300})/i) || [])[1] || (html.match(/<meta[^>]+content=["']([^"']{20,300})["'][^>]+name=["']description["']/i) || [])[1] || '').replace(/\s+/g, ' ').trim();
  if (ownDescription) put('description', ownDescription, 'the page\'s meta description');

  const PRICE = /(?:EGP|E£|SAR|AED|USD|GBP|EUR|\$|£|€)\s?\d[\d.,]*|\d[\d.,]*\s?(?:EGP|SAR|AED|USD|GBP|EUR)/i;

  // A price row names a treatment and a plausible amount. Financing, membership and insurance lines
  // are page furniture: they say how to pay, not what a treatment costs, and a payment-plan banner
  // was entering the fee list as if it were a treatment. A label that is really a heading or a nav
  // item is furniture too.
  const NOT_A_PRICE_ROW = /(?:finance|financing|spread the cost|direct debit|per month|monthly|instal?ments?|deposit|voucher|gift ?card|insurance|insured|membership|subscription|\bplans?\b|payment)/i;
  const pageLabels = new Set();
  for (const m of html.matchAll(/<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const t = visibleText(m[2]).replace(/\s+/g, ' ').trim().toLowerCase();
    if (t && t.length <= 90) pageLabels.add(t);
  }
  for (const m of html.matchAll(/<nav[^>]*>([\s\S]*?)<\/nav>/gi)) {
    for (const a of m[1].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)) {
      const t = visibleText(a[1]).replace(/\s+/g, ' ').trim().toLowerCase();
      if (t && t.length <= 60) pageLabels.add(t);
    }
  }
  const rejectedPriceRows = [];
  const products = [];
  const pushProduct = (name, price, detail, from) => {
    const title = String(name || '').replace(/\s+/g, ' ').trim();
    if (!title || title.length > 60) return;
    // A section heading that happens to sit above a price is not a product.
    if (/[.!?:]$/.test(title) || /^(more|read|shop|all|our|view|see|browse)\b/i.test(title)) return;
    if (NOT_A_PRICE_ROW.test(title) || NOT_A_PRICE_ROW.test(String(detail || '').slice(0, 160)) || pageLabels.has(title.toLowerCase())) {
      rejectedPriceRows.push(title);
      return;
    }
    // An amount past any single treatment's price is a parse artefact, not a price.
    const amount = Number(String(price || '').replace(/[^\d.]/g, ''));
    if (Number.isFinite(amount) && amount > 100000) { rejectedPriceRows.push(`${title} (${price})`); return; }
    if (products.some((p) => p.name.toLowerCase() === title.toLowerCase())) return;
    products.push({ name: title, price: String(price || '').trim(), detail: String(detail || '').replace(/\s+/g, ' ').trim().slice(0, 240), from: from || 'page' });
  };
  for (const block of ldBlocks) {
    const types = [].concat(block['@type'] || []);
    if (!types.includes('Product')) continue;
    const offer = [].concat(block.offers || [])[0] || {};
    pushProduct(block.name, offer.price || offer.lowPrice || '', block.description || '', 'jsonld');
  }
  for (const m of html.matchAll(/<h([23])[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const name = visibleText(m[2]).replace(/\s+/g, ' ').trim();
    if (!name || name.length > 80) continue;
    // A product card puts the price somewhere after the name, often past the image and the notes,
    // so look forward through the card and back through its opening markup.
    const after = html.slice(m.index + m[0].length, m.index + m[0].length + 2500);
    const before = html.slice(Math.max(0, m.index - 600), m.index);
    const chunk = visibleText(after).replace(/\s+/g, ' ').trim();
    const price = (chunk.match(PRICE) || visibleText(before).match(PRICE) || [])[0] || '';
    if (price) pushProduct(name, price, chunk.replace(PRICE, '').trim(), 'heading');
  }
  // A price list built as a table: one cell names the service, another holds its price. Small
  // business sites and page-builder pricing blocks publish their menu this way, and it carries the
  // same facts a product card does. Scanning cells rather than rows keeps this working inside the
  // nested layout tables those sites are built from.
  const tableCells = [...html.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
    .map((m) => visibleText(m[1]).replace(/\s+/g, ' ').trim());
  const isPrice = (text) => Boolean(text) && text.length <= 16 && PRICE.test(text) && text.replace(PRICE, '').replace(/[\s.,:-]/g, '').length === 0;
  for (let i = 1; i < tableCells.length; i += 1) {
    if (!isPrice(tableCells[i])) continue;
    let j = i - 1;
    while (j >= 0 && (!tableCells[j] || isPrice(tableCells[j]))) j -= 1;
    if (j < 0) continue;
    // A layout table puts a whole column of copy in one cell, so the name can be the tail of a long
    // string. Take the last labelled fragment rather than throwing the row away.
    let name = tableCells[j];
    if (name.length > 60) {
      const parts = name.split(/\.{2,}|[:|]/).map((x) => x.trim()).filter(Boolean);
      name = parts.length ? parts[parts.length - 1] : '';
    }
    pushProduct(name, tableCells[i], '', 'table');
  }
  // Price lists are often rows of two spans, not table cells: <div class="fee-row"><span>Exam</span>
  // <span>€80</span></div>. That is a price list in everything but markup, so it feeds the same list.
  const feeRows = [];
  for (const m of html.matchAll(/<(?:div|li|tr)[^>]*class="[^"]*(?:fee-row|price-row|price-row__item|fee)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|li|tr)>/gi)) {
    const cells = [...m[1].matchAll(/<(span|strong|em|b|dt|dd)[^>]*>([\s\S]*?)<\/\1>/gi)]
      .map((c) => visibleText(c[2]).replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (cells.length < 2) continue;
    const price = cells[cells.length - 1];
    if (!PRICE.test(price) && !/^(free|no charge)$/i.test(price)) continue;
    const before = products.length;
    pushProduct(cells[0], price, '', 'fee-row');
    if (products.length > before) feeRows.push(products.pop());
  }

  // A real price list outranks a heading that happens to sit above a price: the rows come first and
  // the rest follow, so a page's payment-plan banner never pushes the fees off the end of the list.
  const ordered = [...feeRows, ...products.filter((p) => !feeRows.some((f) => f.name.toLowerCase() === p.name.toLowerCase()))];
  if (ordered.length) put('products', ordered.slice(0, 30), feeRows.length ? 'the price list rows on the page' : 'JSON-LD Product offers or a heading with a price beside it');

  const sections = [];
  for (const m of html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>([\s\S]{0,6000}?)(?=<h2|<\/section|$)/gi)) {
    const heading = visibleText(m[1]).replace(/\s+/g, ' ').trim();
    const body = visibleText(m[2]).replace(/\s+/g, ' ').trim();
    if (heading && heading.length <= 90) sections.push({ heading, body: body.slice(0, 600) });
  }
  if (sections.length) put('sections', sections.slice(0, 12), 'h2 headings with the text under them');

  // The old site's own sentences: product and story copy a person actually wrote. Read verbatim,
  // deduplicated, and capped, so the rebuild can carry the business's words instead of inventing
  // filler when the structured facts are thin.
  const seenCopy = new Set();
  const copy = [...html.matchAll(/<(p|h2|h3|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map((m) => ({ tag: m[1].toLowerCase(), text: visibleText(m[2]).replace(/\s+/g, ' ').trim() }))
    .filter((block) => block.text.length >= 40 && block.text.length <= 600)
    .filter((block) => !/^(cookie|we use cookies|subscribe|sign up|all rights reserved)/i.test(block.text))
    .filter((block) => {
      const key = block.text.toLowerCase();
      if (seenCopy.has(key)) return false;
      seenCopy.add(key);
      return true;
    })
    .slice(0, 12);
  if (copy.length) put('copy', copy, 'paragraphs and headings in the page body');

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
// HTML entities are decoded exactly once, here, so a value read off a page reaches the template as
// text and is escaped once on the way out. "The smile you&#8217;ve always wanted" became
// "&amp;#8217;" on a built page before this existed: the page's own entity, escaped a second time.
const ENTITY_MAP = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntitiesOnce(value) {
  if (typeof value !== 'string') return value;
  return value
    .replace(/&#(\d+);/g, (m, code) => { try { return String.fromCodePoint(Number(code)); } catch { return m; } })
    .replace(/&#x([0-9a-f]+);/gi, (m, code) => { try { return String.fromCodePoint(parseInt(code, 16)); } catch { return m; } })
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (m, name) => ENTITY_MAP[name] || m);
}

function decodeDeep(value) {
  if (typeof value === 'string') return decodeEntitiesOnce(value);
  if (Array.isArray(value)) return value.map(decodeDeep);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decodeDeep(v)]));
  return value;
}

export function briefFromFacts(intake, { name = null, html = '' } = {}) {
  const facts = intake.facts;
  const val = (field) => (facts[field] ? facts[field].value : null);
  // A priced list is also the service list: a barber who publishes nine prices has named nine
  // services, even if the page never says the word "services" in a list the extractor recognised.
  const pricedProducts = val('products') || [];
  const services = val('services') || (pricedProducts.length ? pricedProducts.map((p) => p.name) : []);
  const phones = val('phones') || [];
  // The page's own h1 is the best headline available: it is the business's own sentence about
  // itself. A site title pasted into a headline is not copy, so the title is only a fallback.
  const pageHtml = typeof html === 'string' ? html : '';
  const pageH1 = (pageHtml.match(/<h1[^>]*>([\s\S]{0,240}?)<\/h1>/i) || [, ''])[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const pageDescription = ((pageHtml.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{20,300})/i) || [])[1] || (pageHtml.match(/<meta[^>]+content=["']([^"']{20,300})["'][^>]+name=["']description["']/i) || [])[1] || '').replace(/\s+/g, ' ').trim();
  // The vertical is read from the business's own words, not assumed. A site that says "Law Offices of
  // Donald W. Anderson PLLC" is a law firm whether or not its structured data says so, and hardcoding
  // "local business" left such a site with no template at all.
  const pageTitle = (pageHtml.match(/<title[^>]*>([\s\S]{0,240}?)<\/title>/i) || [, ''])[1].replace(/\s+/g, ' ').trim();
  // A page with no h1 still says what it is: the title and the first lines of its own text are the
  // business's words, and they are what the vertical is read from.
  const textSample = typeof pageHtml === 'string' && pageHtml ? visibleText(pageHtml).slice(0, 2500) : '';
  const industryText = [val('name'), val('tagline'), val('headline'), pageH1, pageTitle, pageDescription, textSample,
    ...(services || []), ...(val('copy') || [])].filter(Boolean).join(' ').toLowerCase();
  const industry = /attorney|law firm|law office|law practice|lawyer|legal services|\besq\b|pllc|practice areas|counsel/.test(industryText)
    ? 'law firm'
    : /dentist|dental|orthodont/.test(industryText) ? 'dental clinic'
      : /bakery|patisserie|pastry|coffee|caf\u00e9|cafe/.test(industryText) ? 'bakery'
        : 'local business';
  // With no name in the markup, the page title carries it: "Trusts and Estates Administration |
  // Minnesota - Law Offices of Donald W. Anderson PLLC" ends with the firm's own name.
  const titleName = (() => {
    // A title often stacks a place and the firm with a spaced hyphen: "… | Minnesota - Law Offices of
    // Donald W. Anderson PLLC". The firm's name is the part that says what it is.
    const parts = pageTitle.split(/\s*[|\u2013\u2014]\s*/).flatMap((x) => x.split(/\s+-\s+/))
      .map((x) => x.trim()).filter(Boolean);
    const law = parts.find((x) => /law offices?|law firm|attorneys?|pllc|llp|pc\b/i.test(x));
    return law || parts[parts.length - 1] || '';
  })();
  // A theme's placeholder name ("First Design" in og:site_name) is not the business. When the page
  // title names a law practice and the structured name does not, the title wins.
  const lawish = (v) => /law offices?|law firm|attorneys?|lawyer|pllc|llp|\bpc\b/i.test(String(v || ''));
  // The comparison is against the name the site actually states, not against the optional override,
  // which is null on every build that does not pass one. Reading the null made "!lawish(null)" true
  // and handed the title to a firm whose structured name was already correct.
  const structuredName = name || val('name') || '';
  // A name the caller passed is the name: it is the one a person typed in.
  const briefName = name || (lawish(titleName) && !lawish(structuredName) ? titleName : (structuredName || titleName));
  const brief = {
    name: briefName,
    business: val('tagline') || '',
    industry,
    audience: val('tagline') || '',
    goals: ['rebuild the existing site so it works on a phone and loads fast', 'keep every fact the old site states'],
    constraints: ['no invented facts', 'same business, same contact details'],
    contentPack: {
      lang: val('language') || 'ar',
      brand: { name: briefName, latin: '', tagline: val('tagline') || '', city: '' },
      hero: { title: val('name') || '', lede: val('tagline') || val('description') || pageDescription || '', headline: val('headline') || pageH1 || '', cta: { label: 'تواصل معنا' } },
      contact: { phones, emails: val('emails') || [], address: val('address') || '', hours: val('hours') || [],
        offices: val('offices') || [], serviceArea: val('serviceArea') || '' },
      highlights: { items: services.slice(0, 12).map((title) => ({ title, detail: '' })) },
      copy: { blocks: val('copy') || [] },
      socials: val('socials') || [],
      products: val('products') || [],
      faq: val('faq') || [],
      people: val('people') || [],
      sections: val('sections') || [],
      nav: intake.nav || [],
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
  // Opening hours arrive as one paragraph with a label in front. Split them into the lines a visitor
  // reads, so the card shows "Monday to Friday 8am - 6pm" instead of a truncated paragraph.
  // Opening hours arrive as one paragraph with a label in front and the site's navigation stuck to
  // the end. Keep the span between the first day name and the last time, then split it on days.
  const DAY = /(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*/i;
  const TIME = /\d{1,2}(?::\d\d)?\s*(?:am|pm)/i;
  const tidyHours = (raw) => {
    let text = String(raw || '').replace(/^(?:our\s+)?opening hours\s*[:\-]?\s*/i, '').trim();
    // "Hours Open today 9:00 a" is the site's live-status widget, cut off mid-word: it says nothing
    // about when the office is open, so it is not an opening-hours line.
    if (/\b(?:open|closed)\s+(?:today|now)\b|\bopens? at\b|\bcloses? at\b/i.test(text)) return [];
    const dayMatch = DAY.exec(text);
    if (!dayMatch) return TIME.test(text) ? [text] : [];
    const from = dayMatch.index;
    const tail = text.slice(from);
    const times = [...tail.matchAll(new RegExp(TIME.source, 'gi'))];
    const to = times.length ? from + times[times.length - 1].index + times[times.length - 1][0].length : text.length;
    text = text.slice(from, to).replace(/\s+/g, ' ').trim();
    const pieces = text.split(/(?=(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*)/i).map((x) => x.trim()).filter((x) => x.length > 3);
    // "Monday to | Friday 8am - 6pm" is one line, not two: a fragment that ends on a joining word
    // belongs with the day that follows it.
    const parts = [];
    for (const part of pieces) {
      const last = parts.length - 1;
      if (last >= 0 && /(?:\b(?:to|and|&)|[-–])\s*$/.test(parts[last])) parts[last] = `${parts[last]} ${part}`.replace(/\s+/g, ' ');
      else parts.push(part);
    }
    return parts.length ? parts : [text];
  };
  brief.contentPack.contact.hours = brief.contentPack.contact.hours.flatMap(tidyHours).filter(Boolean).slice(0, 7);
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
    .slice(0, 20)
    .map((img) => ({ src: img.src, alt: img.alt || '', fromOldSite: true }));
  return decodeDeep(brief);
}
