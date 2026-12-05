// Fetch a business's live site for intake. One page, bounded, no crawling: the factory builds from
// what the owner's current site actually says, and a huge or hanging page must fail loudly rather
// than silently producing an empty brief.
import { extractFacts, briefFromFacts } from './extract.js';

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
  const brief = briefFromFacts(intake, { name: options.name || null });
  return {
    source: { requestedUrl: url, finalUrl: page.finalUrl, status: page.status, bytes: page.bytes, fetchedAt: new Date().toISOString() },
    intake,
    brief,
    needsConfirmation: [...intake.gaps, 'audience']
  };
}
