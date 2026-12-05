import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseBrief } from './lib.js';

const PROBE = new URL('../services/browser-lab/probe.mjs', import.meta.url).pathname;

function runProbe(ctx, job) {
  const jobPath = join(ctx.workspace, `probe-${ctx.run.id}-${job.mode}.json`);
  writeFileSync(jobPath, JSON.stringify(job, null, 2));
  try {
    const out = execFileSync(process.execPath, [PROBE, jobPath], { cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8', timeout: 240000, stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, result: JSON.parse(out) };
  } catch (err) {
    return { ok: false, error: String(err.stderr || err.message).slice(0, 600) };
  }
}

// The skip link has to be the first focusable element on the page and it has to point at something
// that exists. Matching a literal class string is how this check passed a build that had no usable
// skip link, so it reads the markup instead.
export function skipLinkCheck(html) {
  const body = html.slice(html.search(/<body[^>]*>/i));
  const firstAnchor = body.match(/<a\b[^>]*>/i);
  if (!firstAnchor) return { ok: false, detail: 'no anchor element in the page body' };
  const tag = firstAnchor[0];
  const classes = (tag.match(/class="([^"]*)"/i) || [, ''])[1].split(/\s+/);
  const href = (tag.match(/href="#([^"]+)"/i) || [, ''])[1];
  if (!classes.includes('skip')) return { ok: false, detail: 'first focusable element is not a skip link' };
  if (!href) return { ok: false, detail: 'skip link does not target an in-page id' };
  const target = new RegExp(`id="${href}"`).test(html);
  return { ok: target, detail: target ? `skip link targets #${href}` : `skip link target #${href} is missing` };
}

// Third-party origins: anything the page LOADS from another host is a dependency we do not control
// and a request the visitor did not ask for. Anchors are navigation, not loads, so they are allowed.
export function thirdPartyOrigins(html) {
  const loaded = [...html.matchAll(/<(script|img|iframe|link)\b[^>]*\b(?:src|href)="(https?:\/\/[^"]+)"/gi)]
    .filter((m) => m[1].toLowerCase() !== 'link' || /rel="(?:stylesheet|preconnect|dns-prefetch|modulepreload|preload)"/i.test(m[0]))
    .map((m) => { try { return new URL(m[2]).host; } catch { return m[2]; } });
  return [...new Set(loaded)];
}

// A font-family the CSS names but never ships is a promise the page cannot keep: the reader's device
// silently substitutes a face we did not choose. That is how the demo's Arabic headline came out with
// DejaVu on one device, which splits the lam-alef word into two pieces. This check is structural:
// every named family must have an @font-face in the shipped CSS, unless it is a generic or an OS face.
const GENERIC_FAMILIES = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif',
  'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong', 'inherit', 'initial', 'unset', 'revert',
  '-apple-system', 'blinkmacsystemfont', 'segoe ui', 'roboto', 'helvetica', 'helvetica neue', 'arial',
  'verdana', 'tahoma', 'trebuchet ms', 'georgia', 'times', 'times new roman', 'courier', 'courier new',
  'menlo', 'monaco', 'consolas', 'sfmono-regular', 'cantarell', 'ubuntu', 'noto sans', 'noto sans arabic',
  'dejavu sans', 'liberation sans', 'liberation mono', 'liberation serif', 'chalkboard', 'chalkboard se',
  'comic sans ms', 'apple color emoji', 'segoe ui emoji', 'segoe ui symbol', 'noto color emoji', 'noto emoji'
]);
// The list above is faces a reader's OS already has, including the fallback stacks a vendored library
// ships. Anything else in a font-family must be declared with @font-face in the same build.


export function declaredFontsCheck(cssText) {
  const declared = new Set([...cssText.matchAll(/@font-face[^{]*{([^}]*)}/gi)]
    .map((m) => (m[1].match(/font-family:[^;;]+/i) || [])[0] || '')
    .map((d) => d.replace(/font-family:/i, '').replace(/["']/g, '').trim().toLowerCase())
    .filter(Boolean));
  const missing = new Set();
  for (const decl of cssText.matchAll(/font-family:[^;}]+/gi)) {
    for (const part of decl[0].replace(/font-family:/i, '').split(',')) {
      const family = part.replace(/["']/g, '').trim();
      if (!family || family.startsWith('var(')) continue;
      const key = family.toLowerCase();
      if (GENERIC_FAMILIES.has(key) || declared.has(key)) continue;
      missing.add(family);
    }
  }
  return { ok: missing.size === 0, missing: [...missing] };
}

// Two failures a client notices before anything else: the page's shell disagrees with the language of
// its own text (an English business inside an Arabic RTL shell), and a phone number renders reversed.
// Both are read off the built HTML, not the source, so a renderer that ignores the intake is caught.
const ARABIC_CHARS = /[\u0600-\u06FF]/g;
const LATIN_CHARS = /[A-Za-z]/g;

function visibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ');
}

export function shellLanguageCheck(html) {
  const text = visibleText(html);
  const arabic = (text.match(ARABIC_CHARS) || []).length;
  const latin = (text.match(LATIN_CHARS) || []).length;
  const detected = arabic > latin ? 'ar' : 'en';
  const lang = ((html.match(/<html[^>]+lang="([^"]+)"/i) || [])[1] || '').split('-')[0].toLowerCase();
  const dir = ((html.match(/<html[^>]+dir="([^"]+)"/i) || [])[1] || '').toLowerCase();
  const expectedDir = detected === 'ar' ? 'rtl' : 'ltr';
  const ok = lang === detected && dir === expectedDir;
  return {
    ok,
    detected,
    lang,
    dir,
    detail: `visible text reads ${detected} (${latin} latin / ${arabic} arabic chars), shell says lang="${lang}" dir="${dir}"`
  };
}

// Bidi: in an RTL run the leading + of a phone number is reordered to the end, so the number reads
// 201035295888+ and dialling it fails. Text nodes are checked as the visitor sees them.
// Provenance is ours, not the client's. A caption naming where we got a photograph belongs in the
// manifest and the run report; on the page it makes the site look like a staging build.
// Parity: the rebuild may not contain less than the original. Every product, price, question, section
// heading and contact route the intake read has to be present in the built pages. This is the gate
// whose absence let a page with no products and no FAQ score 94.1: nothing compared the rebuild to
// the site it was rebuilding.
const norm = (value) => String(value || '')
  .toLowerCase()
  .replace(/&amp;/g, '&')
  .replace(/[\u2018\u2019\u201c\u201d]/g, '')
  .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
  .trim();

export function parityCheck(content, builtText) {
  const text = norm(builtText);
  const missing = [];
  for (const product of content.products || []) {
    if (product?.name && !text.includes(norm(product.name))) missing.push(`product: ${product.name}`);
    if (product?.price && !text.includes(norm(product.price))) missing.push(`price: ${product.name} ${product.price}`);
  }
  for (const item of content.faq || []) {
    if (item?.question && !text.includes(norm(item.question))) missing.push(`faq: ${item.question}`);
  }
  for (const section of content.sections || []) {
    if (section?.heading && !text.includes(norm(section.heading))) missing.push(`section: ${section.heading}`);
  }
  const contact = content.contact || {};
  if (contact.phones?.[0] && !text.includes(norm(contact.phones[0]).replace(/\s/g, ''))) missing.push(`phone: ${contact.phones[0]}`);
  if (contact.address && !text.includes(norm(contact.address))) missing.push(`address: ${contact.address}`);
  if (contact.emails?.[0] && !text.includes(norm(contact.emails[0]))) missing.push(`email: ${contact.emails[0]}`);
  return {
    ok: missing.length === 0,
    missing,
    detail: missing.length
      ? `${missing.length} item(s) from the original are not on the rebuild: ${missing.slice(0, 6).join(' | ')}`
      : `${(content.products || []).length} products, ${(content.faq || []).length} questions, ${(content.sections || []).length} sections all present`
  };
}

export function provenanceLeak(html) {
  const text = visibleText(html);
  const banned = [/owner'?s own image/i, /from their current site/i, /manifest\.json/i, /stock fallback/i];
  const hits = banned.filter((re) => re.test(text)).map((re) => String(re));
  return {
    ok: hits.length === 0,
    detail: hits.length ? `internal provenance in visible text: ${hits.join(', ')}` : 'no internal provenance in visible text'
  };
}

export function phoneDirectionCheck(html) {
  const nodes = [...html.replace(/<script[\s\S]*?<\/script>/gi, ' ').matchAll(/>([^<>]+)</g)].map((m) => m[1]);
  const reversed = nodes.filter((t) => /\d[\d\s\-()]{5,}\s*\+/.test(t)).map((t) => t.trim().slice(0, 40));
  const phoneLike = nodes.filter((t) => /\+?\d[\d\s\-()]{7,}\d/.test(t));
  const telLinks = [...html.matchAll(/href="tel:([^"]+)"/gi)].map((m) => m[1]);
  const ok = reversed.length === 0 && (phoneLike.length === 0 || telLinks.length > 0);
  const detail = reversed.length
    ? `phone renders reversed: ${reversed.join(' | ')}`
    : phoneLike.length && !telLinks.length
      ? `a phone is shown but nothing is dialable (no tel: link)`
      : telLinks.length ? `${telLinks.length} tel: link(s), no reversed number` : 'no phone on the page';
  return { ok, detail, reversed, telLinks };
}

export async function functionalQa(ctx) {
  const source = ctx.upstream('site.source.v1');
  const workspace = ctx.upstream('workspace.manifest.v1');
  const siteDir = workspace.siteDir;
  const checks = [];
  const defects = [];
  const add = (id, ok, detail, severity = 'major', evidence = {}) => {
    checks.push({ id, status: ok ? 'pass' : 'fail', detail, severity });
    if (!ok) defects.push({ severity, kind: id, summary: detail, evidence });
  };

  const pagePaths = source.files.filter((f) => f.path.endsWith('.html')).map((f) => f.path);
  const pageSet = new Set(source.files.map((f) => f.path));

  for (const pagePath of pagePaths) {
    const html = readFileSync(join(siteDir, pagePath), 'utf8');
    const label = pagePath;
    add(`html.lang[${label}]`, /<html[^>]+lang="[a-z-]+"/i.test(html), 'html lang attribute present');
    add(`html.dir[${label}]`, /<html[^>]+dir="(rtl|ltr)"/i.test(html), 'direction declared');
    const shell = shellLanguageCheck(html);
    add(`i18n.shell_language[${label}]`, shell.ok, shell.detail, 'critical', { detected: shell.detected, lang: shell.lang, dir: shell.dir });
    const provenance = provenanceLeak(html);
    add(`content.no_provenance[${label}]`, provenance.ok, provenance.detail, 'critical');
    const phoneDir = phoneDirectionCheck(html);
    add(`i18n.phone_direction[${label}]`, phoneDir.ok, phoneDir.detail, 'critical', { reversed: phoneDir.reversed, telLinks: phoneDir.telLinks });
    add(`meta.viewport[${label}]`, /name="viewport"/i.test(html), 'responsive viewport meta present', 'critical');
    const title = (html.match(/<title[^>]*>([^<]*)<\/title>/i) || [, ''])[1].trim();
    add(`seo.title[${label}]`, title.length >= 10 && title.length <= 75, `title length ${title.length}`);
    const desc = (html.match(/name="description" content="([^"]*)"/i) || [, ''])[1];
    add(`seo.description[${label}]`, desc.length >= 40 && desc.length <= 200, `description length ${desc.length}`);
    const h1s = [...html.matchAll(/<h1[\s>]/gi)].length;
    add(`a11y.single_h1[${label}]`, h1s === 1, `${h1s} h1 elements`, 'critical');
    const skip = skipLinkCheck(html);
    add(`a11y.skip_link[${label}]`, skip.ok, skip.detail, 'critical');
    add(`a11y.img_alt[${label}]`, !/<img(?![^>]*\balt=)/i.test(html), 'every img has alt');
    add(`security.no_inline_handlers[${label}]`, !/\son(click|load|error|mouseover)=/i.test(html), 'no inline event handlers', 'critical');
    add(`security.https_only[${label}]`, !/(?:src|href)="http:\/\//i.test(html), 'no insecure http assets', 'critical');
    const origins = thirdPartyOrigins(html);
    add(`security.third_party_origins[${label}]`, origins.length === 0,
      origins.length ? `loads from ${origins.join(', ')}` : 'every load is same-origin', 'critical', origins);
    const jsonLd = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
    let ldOk = true;
    if (jsonLd) { try { JSON.parse(jsonLd[1]); } catch { ldOk = false; } }
    add(`seo.jsonld[${label}]`, ldOk, 'JSON-LD parses');
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((href) => !/^(https?:|mailto:|tel:|#)/.test(href));
    const broken = links.filter((href) => !pageSet.has(href.split('#')[0]));
    add(`links.internal[${label}]`, broken.length === 0, broken.length ? `broken: ${broken.join(', ')}` : `${links.length} internal links resolve`, 'critical', { broken });
  }

  // Parity runs on the whole build, not one page: a product may live on any of them.
  let brief = null;
  try { brief = parseBrief(ctx.project); } catch { brief = null; }
  if (brief?.contentPack) {
    const builtText = pagePaths
      .filter((p) => p.endsWith('.html'))
      .map((p) => readFileSync(join(siteDir, p), 'utf8')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        // Entities are how a quote reaches the page; the original's text has the character itself.
        .replace(/&#x27;|&#39;|&apos;/gi, "'")
        .replace(/&quot;|&#34;/gi, '"')
        .replace(/&amp;/gi, '&')
        .replace(/&nbsp;/gi, ' '))
      .join(' ');
    const parity = parityCheck(brief.contentPack, builtText);
    add('content.parity', parity.ok, parity.detail, 'critical', { missing: parity.missing });
  }

  add('delivery.robots', existsSync(join(siteDir, 'robots.txt')), 'robots.txt present');
  add('delivery.sitemap', existsSync(join(siteDir, 'sitemap.xml')), 'sitemap.xml present');
  add('delivery.404', existsSync(join(siteDir, '404.html')), '404 page present');
  const css = readFileSync(join(siteDir, 'assets/styles.css'), 'utf8');
  add('a11y.reduced_motion', /prefers-reduced-motion/.test(css), 'reduced-motion rules present');
  add('a11y.focus_visible', /:focus-visible/.test(css), 'visible focus styles present');

  // Every stylesheet the build ships, together: a family may be declared in one file and used in
  // another, so the check reads the whole set rather than the override file alone.
  const cssFiles = readdirSync(join(siteDir, 'assets')).filter((f) => f.endsWith('.css'));
  const shippedCss = cssFiles.map((f) => readFileSync(join(siteDir, 'assets', f), 'utf8')).join(String.fromCharCode(10));
  const fonts = declaredFontsCheck(shippedCss);
  add('type.declared_fonts', fonts.ok,
    fonts.ok ? 'every named family ships with the build' : 'names ' + fonts.missing.join(', ') + ' with no @font-face',
    'critical', fonts.missing);

  // Real browser pass: navigation and overflow at phone and desktop widths.
  const probe = runProbe(ctx, {
    mode: 'smoke',
    siteDir,
    outDir: join(ctx.workspace, 'screenshots', ctx.run.id),
    pages: pagePaths.filter((p) => p !== '404.html'),
    viewports: [{ name: 'phone', width: 390, height: 844 }, { name: 'desktop', width: 1440, height: 900 }]
  });

  let browserStatus = 'skipped';
  if (probe.ok) {
    browserStatus = 'pass';
    for (const result of probe.result.results) {
      const pageName = result.page;
      add(`browser.console[${pageName}@${result.viewport}]`, result.consoleErrors.length === 0, result.consoleErrors.join(' | ') || 'no console errors', 'critical', { errors: result.consoleErrors });
      add(`browser.overflow[${pageName}@${result.viewport}]`, result.metrics.overflowPx <= 1, `overflow ${result.metrics.overflowPx}px at ${result.width}px`, 'critical', { overflowPx: result.metrics.overflowPx });
      add(`browser.h1[${pageName}@${result.viewport}]`, result.metrics.h1Count === 1, `${result.metrics.h1Count} h1 in DOM`);
      add(`browser.text[${pageName}@${result.viewport}]`, result.metrics.bodyTextLength > 400, `${result.metrics.bodyTextLength} chars of visible text`);
      add(`layout.empty_cards[${pageName}@${result.viewport}]`, (result.metrics.emptyCards || 0) === 0, `${result.metrics.emptyCards || 0} empty card(s)`, 'critical');
      add(`layout.clipped_text[${pageName}@${result.viewport}]`, (result.metrics.clippedText || 0) === 0, `${result.metrics.clippedText || 0} clipped text box(es)`, 'critical');
      add(`layout.overlap[${pageName}@${result.viewport}]`, (result.metrics.overlaps || 0) === 0, `${result.metrics.overlaps || 0} overlapping box pair(s)`, 'critical');
      if (result.navigation.checked) {
        add(`browser.nav[${pageName}@${result.viewport}]`, result.navigation.failures.length === 0, result.navigation.failures.join(' | ') || `${result.navigation.checked} nav links work`, 'critical');
      }
    }
  } else {
    // A missing browser is a broken environment, not a quiet skip: the browser checks are how the
    // site is actually tested, so their absence has to fail the build and say why.
    const missing = /Executable doesn't exist|playwright install|browserType\.launch/i.test(String(probe.error));
    checks.push({
      id: 'browser.unavailable',
      status: 'fail',
      severity: 'critical',
      detail: missing
        ? 'Playwright Chromium is not installed in this image: run npx playwright install --with-deps chromium. Browser QA did not run.'
        : `browser probe failed: ${String(probe.error).slice(0, 300)}`
    });
    browserStatus = 'unavailable';
  }

  const failed = checks.filter((c) => c.status === 'fail');
  const report = {
    suite: 'functional',
    status: failed.length ? 'fail' : browserStatus === 'skipped' ? 'partial' : 'pass',
    checks,
    browser: browserStatus,
    ranAt: ctx.now()
  };
  const artifact = ctx.emit({ type: 'test.report.v1', content: report, provenance: { agent: 'functional_qa', pages: pagePaths.length } });
  ctx.emit({
    type: 'defect.list.v1',
    content: { defects, count: defects.length },
    provenance: { agent: 'functional_qa', reportArtifactId: artifact.id }
  });
  ctx.log('functional qa finished', { checks: checks.length, failed: failed.length, browser: browserStatus });
  return {
    outputArtifactId: artifact.id,
    summary: `functional QA: ${checks.length - failed.length}/${checks.length} checks passed (browser ${browserStatus})`,
    usage: [
      { kind: 'compute', units: 1, costUsd: 0 },
      { kind: 'browser.page', units: probe.ok ? probe.result.results.length : 0, costUsd: 0 }
    ]
  };
}
