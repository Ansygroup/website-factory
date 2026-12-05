// Read a site's inner pages: its headings and the blocks of its own text, in the order it wrote them.
// A rebuild that keeps only the front page throws away everything the business wrote elsewhere, and a
// page whose text sits in divs rather than <p> tags must still come out with its words.
const clean = (s) => String(s || '')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'")
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#x([0-9a-f]+);/gi, (m, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (m, dec) => String.fromCodePoint(Number(dec)))
  .replace(/\s+/g, ' ').trim();

export function blocksFrom(html) {
  const main = (/<main\b[\s\S]*?<\/main>/i.exec(html) || [/<body\b[\s\S]*?<\/body>/i.exec(html) || [html]][0])[0];
  // A heading is read from its whole inner markup, not a 300-character window: a page builder wraps
  // every heading in a stack of spans, and a window that stops inside the markup misses the heading
  // entirely and leaves the document title to stand in for it.
  const headings = new Map();
  for (const m of main.matchAll(/<(h1|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = clean(m[2]);
    if (text.length >= 3) headings.set(text, m[1].toLowerCase());
  }
  // One pass over the page's text: headings are recognised by their own text, everything else that is
  // long enough to be a sentence is a paragraph. Divs and spans are not a reason to lose the words.
  const text = main
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|li|td|tr|h1|h2|h3|h4|h5|h6|section|article|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  const h1Text = clean((/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(main) || [, ''])[1]);
  const blocks = [];
  const seen = new Set();
  let h1Used = false;
  for (const raw of text.split('\n')) {
    const line = clean(raw);
    if (!line) continue;
    // The page's own h1 first, even when its markup splits the words across spans.
    if (!h1Used && h1Text && (line === h1Text || line.startsWith(h1Text.slice(0, 30)))) {
      h1Used = true;
      seen.add(`h:${line}`);
      blocks.push({ tag: 'h1', text: line });
      continue;
    }
    const tag = headings.get(line);
    if (tag) {
      if (seen.has(`h:${line}`)) continue;
      seen.add(`h:${line}`);
      blocks.push({ tag, text: line });
      continue;
    }
    // An address, an office label or a phone line is short and still a fact the page states.
    const shortFact = /office|service area|\b\d{5}\b|phone|fax|@/i.test(line) && line.length >= 10;
    if (line.length < 40 && !shortFact) continue;
    const key = `p:${line.slice(0, 90)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    blocks.push({ tag: 'p', text: line });
    if (blocks.length >= 60) break;
  }
  return blocks;
}

// A screen-reader "Main menu" heading is the first h1 on an accessible-menu build, and it is not the
// page's heading. The first h1 that names something other than the navigation is.
const H1_CHROME = /^(main menu|menu|navigation|nav|skip to (main )?content|search|breadcrumb|toggle navigation)$/i;

export function headingCandidates(html) {
  return [...String(html || '').matchAll(/<h1\b([^>]*)>([\s\S]*?)<\/h1>/gi)]
    .filter((m) => !/aria-hidden=["']true|\bhidden\b|sr-only|screen-reader|visually-hidden|assistive-text/i.test(m[1]))
    .map((m) => clean(m[2]))
    .filter((t) => t.length >= 3 && !H1_CHROME.test(t));
}

/** The page's own top heading, read through whatever markup wraps it, or '' when it has none. */
export function visibleHeading(html) {
  const mainHtml = (/<main\b[\s\S]*?<\/main>/i.exec(String(html || '')) || [''])[0];
  return headingCandidates(mainHtml)[0] || headingCandidates(html)[0] || '';
}

export async function readPage(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'website-factory' } });
  if (!res.ok) return null;
  const html = await res.text();
  const title = clean((/<title[^>]*>([\s\S]{0,240}?)<\/title>/i.exec(html) || [, ''])[1]);
  const blocks = blocksFrom(html);
  // The page's own h1, read straight from the tag: the heading text on these sites is often inside
  // spans, so the block pass alone can miss it and fall back to the title.
  // The heading a reader sees comes first; the document's own h1 is often an SEO string carrying the
  // firm name and a pipe, which is a title, not a heading.
  // The heading the reader sees at the top of the page comes first. Only when the page has no heading
  // at all does the document title stand in, and then only its part before the pipe or dash: "Estate
  // Taxes | Minnesota - Law Offices of …" is a title with the firm bolted on, and "Estate Taxes" on
  // its own is a fragment of a title, not a heading.
  const visible = visibleHeading(html) || (blocks.find((b) => b.tag === 'h1') || {}).text;
  const fromTitle = title.split(/\s*[|\u2013\u2014]\s*/)[0].trim() || title;
  const h1 = visible || fromTitle;
  return { url, title, h1, titleOnly: !visible, blocks };
}
