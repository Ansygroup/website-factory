// Inner pages for a law-firm rebuild. The chrome (banner, header, footer, phone, motion) is the home
// page's own; only the main region changes, and its content is the page's own words.
const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function splitChrome(homeHtml) {
  const mainStart = homeHtml.search(/<main\b/i);
  const mainEnd = homeHtml.search(/<\/main>/i);
  if (mainStart === -1 || mainEnd === -1) return null;
  return {
    head: homeHtml.slice(0, mainStart),
    main: homeHtml.slice(mainStart, mainEnd + '</main>'.length),
    tail: homeHtml.slice(mainEnd + '</main>'.length)
  };
}

export function lawFirmPages(homeHtml, { pages, firmName = '', navHome = 'Home' } = {}) {
  const chrome = splitChrome(homeHtml);
  if (!chrome || !pages?.length) return [];
  const out = [];
  for (const page of pages) {
    const head = chrome.head
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(page.h1)} | ${esc(firmName)}</title>`)
      .replace(/(<meta[^>]+name=["']description["'][^>]+content=["'])[^"']*(['"])/i,
        `$1${esc((page.blocks.find((b) => b.tag === 'p') || {}).text || page.h1).slice(0, 180)}$2`);
    const body = page.blocks
      .filter((b) => b.tag !== 'h1')
      .map((b) => (b.tag === 'h2' || b.tag === 'h3'
        ? `<h2 class="display-3">${esc(b.text)}</h2>`
        : `<p>${esc(b.text)}</p>`))
      .join('\n          ');
    const main = `<main id="main">
    <section class="section" id="page">
      <div class="wrap stack stack--l">
        <p class="eyebrow">${esc(page.label || '')}</p>
        <h1 class="display-2">${esc(page.h1)}</h1>
        <div class="stack stack--s">
          ${body}
        </div>
      </div>
    </section>
  </main>`;
    // Same directory, so the assets, the phone and the footer behave exactly as on the home page.
    let html = `${head}${main}${chrome.tail}`;
    // Clean URLs: Cloudflare Pages serves /about-the-firm from about-the-firm.html, and a link that
    // carries the extension takes a redirect hop to get there.
    html = html.replace(/href="#(areas|contact)"/g, './#$1');
    html = html.replace(/<a class="brand" href="[^"]*"/, '<a class="brand" href="./"');
    const navLinks = [`<a href="./">${esc(navHome)}</a>`,
      ...pages.map((p) => `<a href="./${esc(String(p.file).replace(/\.html$/, ''))}">${esc(p.label || p.h1)}</a>`)].join('');
    html = html.replace(/<nav class="nav"[^>]*>[\s\S]*?<\/nav>/i, `<nav class="nav" aria-label="Primary">${navLinks}</nav>`);
    out.push({ file: page.file, html });
  }
  return out;
}
