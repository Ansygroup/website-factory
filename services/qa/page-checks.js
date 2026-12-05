// The content gates ran on the home page only, so a build whose six inner pages were headed "Main menu"
// and carried a number nobody can dial passed every one of them. A gate that measures one page of seven
// reports confidence it has not earned: every rule below runs on every page the build ships.

const H1_CHROME = /^(main menu|menu|navigation|nav|skip to (main )?content|search|breadcrumb|toggle navigation)$/i;

const clean = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** What one built page must be true of, in the build's own terms. */
export function checkPage(html, { file = 'index.html', phoneDigits = '' } = {}) {
  const problems = [];
  const h1s = [...String(html).matchAll(/<h1\b([^>]*)>([\s\S]*?)<\/h1>/gi)]
    .filter((m) => !/aria-hidden=["']true|\bhidden\b|sr-only|screen-reader|visually-hidden|assistive-text/i.test(m[1]))
    .map((m) => clean(m[2]))
    .filter(Boolean);
  const heading = h1s.find((t) => t.length >= 3 && !H1_CHROME.test(t)) || '';
  if (!heading) problems.push({ id: 'page.heading', detail: h1s.length ? `the only heading names the navigation ("${h1s[0]}")` : 'no heading' });

  // A number a visitor taps and a number they read have to be the same one, and it has to be the
  // practice's own: the template's demo number is not.
  const telHrefs = [...new Set([...String(html).matchAll(/href=["']tel:([^"']+)["']/gi)].map((m) => m[1].replace(/\D/g, '')))];
  const badTel = telHrefs.filter((d) => d.length < 10 || d.length > 15 || /^(?:00\d{2}){3,}/.test(d));
  if (badTel.length) problems.push({ id: 'page.phone_dialable', detail: `tel: ${badTel.join(', ')} cannot be dialled` });
  if (phoneDigits && telHrefs.some((d) => !d.endsWith(phoneDigits))) {
    problems.push({ id: 'page.phone_matches', detail: `tel: ${telHrefs.join(', ')} is not the practice's ${phoneDigits}` });
  }
  if (!/name=["']robots["'][^>]*noindex/i.test(String(html))) problems.push({ id: 'page.noindex', detail: 'page is indexable' });
  return { file, ok: problems.length === 0, heading, problems };
}

/** Every page of the build, in one verdict. */
export function checkPages(pages) {
  return pages.map((p) => checkPage(p.html, { file: p.file, phoneDigits: p.phoneDigits }));
}
