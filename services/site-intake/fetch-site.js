// Fetch a business's live site for intake. One page, bounded, no crawling: the factory builds from
// what the owner's current site actually says, and a huge or hanging page must fail loudly rather
// than silently producing an empty brief.
import { extractFacts, briefFromFacts, decodeEntitiesOnce } from './extract.js';

const MAX_BYTES = 3_000_000;
const TIMEOUT_MS = 20_000;

export async function fetchPage(url, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES } = {}) {
  const target = new URL(url);
  if (!/^https?:$/.test(target.protocol)) throw new Error(`intake: ${url} is not an http(s) URL`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(target, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'user-agent': 'WebsiteFactoryIntake/0.2 (+https://ansygroup.github.io/website-factory/)', accept: 'text/html' }
    });
    const type = response.headers.get('content-type') || '';
    if (!/text\/html|application\/xhtml/i.test(type)) {
      throw new Error(`intake: ${url} answered ${response.status} ${type || 'with no content type'}, not an HTML page`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) throw new Error(`intake: ${url} is ${buffer.byteLength} bytes, over the ${maxBytes} limit`);
    return { html: buffer.toString('utf8'), finalUrl: response.url || target.toString(), status: response.status, bytes: buffer.byteLength };
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch, read and shape a brief. The caller gets the evidence, the facts and the gaps together. */
export async function intakeUrl(url, options = {}) {
  const page = await fetchPage(url, options);
  const intake = extractFacts(page.html, page.finalUrl);

  // A home page usually teases two or three prices and keeps the real list on its fees, prices or
  // treatments page. When the front page is thin, read one page deeper: the business's own price
  // list is the content a rebuild must not lose.
  const have = (intake.facts.products?.value || []).length;
  if (have < 4) {
    const links = [...page.html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi)]
      .map((m) => ({ href: m[1], label: m[2].replace(/<[^>]+>/g, ' ').trim() }))
      .filter((l) => /fee|price|treatment|service|menu/i.test(`${l.href} ${l.label}`))
      .map((l) => { try { return new URL(l.href, page.finalUrl).toString(); } catch { return null; } })
      .filter(Boolean);
    for (const link of [...new Set(links)].slice(0, 2)) {
      try {
        const sub = await fetchPage(link, options);
        const more = extractFacts(sub.html, sub.finalUrl);
        const found = more.facts.products?.value || [];
        if (found.length > have) {
          intake.facts.products = { value: found, source: `${more.facts.products.source} on ${link}` };
          intake.pageUrl = page.finalUrl;
          if (!intake.facts.services && more.facts.services) intake.facts.services = more.facts.services;
          break;
        }
      } catch { /* a deeper page that will not load leaves the front page's facts as they are */ }
    }
  }
  // A firm's content is rarely on its home page: the practice areas live on /practice-areas/, the
  // people on /attorneys/, the address on /contact/. Reading only the front page produces a rebuild
  // that says less than the site it replaced, which is the one outcome a client would not pay for.
  // So the reader follows the site's own navigation, bounded, and records which page each fact came
  // from.
  const pages = [{ url: page.finalUrl, fields: Object.keys(intake.facts) }];
  const CRAWL_LIMIT = 4;
  const origin = new URL(page.finalUrl).origin;
  const scored = [];
  for (const m of page.html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,140}?)<\/a>/gi)) {
    let target;
    try { target = new URL(m[1], page.finalUrl); } catch { continue; }
    if (target.origin !== origin) continue;
    if (/\.(pdf|jpe?g|png|gif|zip|webp)$/i.test(target.pathname)) continue;
    const key = target.pathname.replace(/\/$/, '') || '/';
    if (key === '/' || key === new URL(page.finalUrl).pathname.replace(/\/$/, '')) continue;
    const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const hay = `${key} ${label}`.toLowerCase();
    const weight = /practice|service|area|what-we-do|expertise/.test(hay) ? 4
      : /attorney|team|people|about|our-firm|staff|lawyer/.test(hay) ? 3
      : /contact|location|fee|price/.test(hay) ? 2
      : 0;
    if (!weight) continue;
    scored.push({ url: target.toString(), key, weight, label });
  }
  const seen = new Set();
  const ranked = scored.sort((a, b) => b.weight - a.weight).filter((l) => (seen.has(l.key) ? false : seen.add(l.key)));
  // One slot is held for the page with faces on it. A law firm without its lawyers is the least useful
  // thing a rebuild can be, and a crawl that spends every slot on practice pages never reaches them.
  const peoplePage = ranked.find((l) => /attorney|team|people|our-firm|staff|lawyer/i.test(`${l.key} ${l.label}`));
  const queue = [...new Set([...(peoplePage ? [peoplePage] : []), ...ranked])].slice(0, CRAWL_LIMIT);
  const mergeable = ['address', 'phones', 'emails', 'hours', 'services', 'products', 'faq', 'sections'];
  for (const link of queue) {
    try {
      const sub = await fetchPage(link.url, options);
      const more = extractFacts(sub.html, sub.finalUrl);
      const read = [];
      for (const field of mergeable) {
        const found = more.facts[field];
        if (!found || found.value == null) continue;
        const hasValue = intake.facts[field] && Array.isArray(intake.facts[field].value) ? intake.facts[field].value.length > 0 : Boolean(intake.facts[field]);
        if (hasValue) continue;
        intake.facts[field] = { value: found.value, source: `${found.source} on ${sub.finalUrl}` };
        read.push(field);
      }
      // A practice-areas page names the work in headings and list items rather than in structured
      // data, and the home page's own service list is often just its navigation read as a list. The
      // dedicated page wins, and anything that is a nav label is not a service.
      if (/practice|service|area|expertise/i.test(link.key + link.label)) {
        // The practice-areas page lists the work as links to each area's own page. Those labels are
        // the firm's own names for what it does; the page's headings are article titles.
        const areaLinks = [...sub.html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{2,90}?)<\/a>/gi)]
          .map((m) => ({ href: m[1], label: m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() }))
          .map((l) => ({ ...l, label: decodeEntitiesOnce(l.label) }))
          // A practice area is a name, not a phone number, a call to action or the site's marketing
          // credit. Letters, ampersands, commas and spaces only, and never one of the site's own
          // furniture words.
          .filter((l) => /^[A-Za-z][A-Za-z&,'\- ]{2,58}$/.test(l.label))
          .filter((l) => !/\b(click|tap|here|call|now|contact|read|more|learn|home|about|menu|resources|blog|news|privacy|sitemap|marketing|login|search)\b/i.test(l.label))
          .filter((l) => !/^(services?|practice areas?|home|about us)$/i.test(l.label));
        const areaLinkLabels = [...new Set(areaLinks.map((l) => l.label))];
        const items = areaLinkLabels.length >= 3 ? areaLinkLabels : [...sub.html.matchAll(/<(h2|h3)\b[^>]*>([\s\S]{2,90}?)<\/\1>/gi)]
          .map((m) => m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
          .filter((t) => t.length >= 3 && t.length <= 60);
        const navLabels = new Set((intake.facts.navLabels?.value || []).map((l) => String(l).toLowerCase().trim()));
        const unique = [...new Set(items)].filter((t) => !navLabels.has(t.toLowerCase())).slice(0, 10);
        // The richest list wins: a single practice-area page lists one area and its siblings, the index
        // page lists them all, and letting the last page read overwrite the list loses five of seven.
        // Every page contributes: a practice-areas index lists all of them, an area's own page adds the
        // wording that page uses. Taking the longest single list loses whatever the other pages named,
        // and a firm with seven practice areas ends up advertising four.
        const union = [...new Set([...(intake.facts.services?.value || []), ...unique])];
        if (union.length >= 2) {
          intake.facts.services = { value: union, source: `${intake.facts.services?.source ? `${intake.facts.services.source}, ` : ''}collected across the pages read` };
          read.push('services');
        }
      }
      // Faces: the names and roles the page itself prints. A name is a heading of two or three
      // capitalised words; the role is the line under it. Their photographs come with them when the
      // page carries one with the name in its alt text.
      if (/attorney|team|people|our-firm|staff|lawyer/i.test(`${link.key} ${link.label}`) && !intake.facts.people) {
        // Names on a people page: a heading that starts with two or three capitalised words, the role
        // after the comma or in the paragraph that follows. Read by position, because the markup of a
        // heading is not a reliable boundary.
        const people = [];
        const headings = [...sub.html.matchAll(/<(h1|h2|h3|h4)\b[^>]*>([\s\S]{2,160}?)<\/\1>/gi)];
        for (const h of headings) {
          const heading = decodeEntitiesOnce(h[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
          const name = heading.split(/[,.|\u00b7\u2014\u2013]/)[0].trim();
          if (!/^[A-Z][a-z]+(?:\s+[A-Z][a-z'.-]+){1,2}$/.test(name)) continue;
          if (/^(contact|practice|areas|home|about|resources)$/i.test(name)) continue;
          const after = sub.html.slice(h.index + h[0].length, h.index + h[0].length + 800);
          const para = (/<p\b[^>]*>([\s\S]{2,300}?)<\/p>/i.exec(after) || [, ''])[1];
          const rest = heading.slice(name.length).replace(/^[\s,.|\u00b7\u2014\u2013]+/, '').trim();
          const role = decodeEntitiesOnce(`${rest} ${para.replace(/<[^>]+>/g, ' ')}`).replace(/\s+/g, ' ').trim().slice(0, 180);
          const photo = [...sub.html.matchAll(/<img\b[^>]*alt="([^"]*)"[^>]*src="([^"]+)"/gi)]
            .map((x) => ({ alt: decodeEntitiesOnce(x[1]), src: x[2] }))
            .find((x) => name.split(' ').every((part) => x.alt.toLowerCase().includes(part.toLowerCase())));
          people.push({ name, role, photo: photo ? new URL(photo.src, sub.finalUrl).toString() : '' });
          if (people.length >= 6) break;
        }
        if (people.length) {
          intake.facts.people = { value: people, source: `names and roles on ${sub.finalUrl}` };
          read.push('people');
        }
      }
      if (read.length) pages.push({ url: sub.finalUrl, fields: read });
    } catch { /* a page that will not load leaves the facts already read standing */ }
  }
  intake.pages = pages;

  const brief = briefFromFacts(intake, { name: options.name || null });
  return {
    source: { requestedUrl: url, finalUrl: page.finalUrl, status: page.status, bytes: page.bytes, fetchedAt: new Date().toISOString() },
    intake,
    pages,
    brief,
    needsConfirmation: [...intake.gaps, 'audience']
  };
}
