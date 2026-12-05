import { sha256, parseBrief } from './lib.js';
import { sanitizeUntrusted, scanUntrusted } from '../packages/policy/policy.js';

const MAX_BYTES = 400_000;
const TIMEOUT_MS = 12_000;

async function fetchPage(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'user-agent': 'WebsiteFactoryBot/0.2 (+reference inspection; data only)' }
    });
    const reader = res.body ? await res.text() : '';
    const body = reader.slice(0, MAX_BYTES);
    return { status: res.status, body, finalUrl: res.url };
  } finally {
    clearTimeout(timer);
  }
}

function extract(html, url) {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [, ''])[1].replace(/\s+/g, ' ').trim();
  const headings = [...html.matchAll(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi)]
    .map((m) => m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 12);
  const colors = [...new Set([...html.matchAll(/#[0-9a-f]{6}\b/gi)].map((m) => m[0].toLowerCase()))].slice(0, 12);
  const fonts = [...new Set([...html.matchAll(/font-family\s*:\s*([^;}{]+)/gi)].map((m) => m[1].trim()))].slice(0, 8);
  const navLabels = [...html.matchAll(/<nav[^>]*>([\s\S]*?)<\/nav>/gi)]
    .flatMap((m) => [...m[1].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)].map((a) => a[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()))
    .filter(Boolean)
    .slice(0, 12);
  return { title, headings, colors, fonts, navLabels, url };
}

export async function referenceIntelligence(ctx) {
  const brief = parseBrief(ctx.project);
  const refs = (brief.referenceUrls || []).filter(Boolean);
  const observations = [];
  const pages = [];
  const gaps = [];
  const injectionSignals = [];
  let untrusted = false;

  if (!refs.length) {
    gaps.push('لم تُقدَّم روابط مرجعية، فمرحلة البحث اعتمدت على وصف النشاط فقط.');
  }

  for (const url of refs.slice(0, 6)) {
    try {
      const page = await fetchPage(url);
      const hash = sha256(page.body);
      const parsed = extract(page.body, page.finalUrl);
      pages.push({ url, status: page.status, title: parsed.title, bytes: page.body.length, contentHash: hash });

      // Raw reference content is stored as untrusted data and never executed or followed.
      const raw = ctx.emit({
        type: 'reference.raw.v1',
        content: sanitizeUntrusted(page.body, { source: url }),
        mediaType: 'text/plain',
        trust: 'untrusted',
        provenance: { agent: 'reference_intelligence', url, fetchedAt: ctx.now(), note: 'external page, data only' }
      });
      untrusted = true;

      const scan = scanUntrusted(page.body);
      if (scan.flagged) {
        injectionSignals.push(...scan.signals.map((s) => `${url}: ${s}`));
        ctx.log('instruction-like content detected in reference page; quarantined', { url, signals: scan.signals.length });
      }

      if (parsed.title) observations.push({ kind: 'page-title', value: parsed.title.slice(0, 200), source: url });
      for (const heading of parsed.headings.slice(0, 6)) observations.push({ kind: 'heading', value: heading.slice(0, 200), source: url });
      if (parsed.colors.length) observations.push({ kind: 'palette', value: parsed.colors.join(', '), source: url });
      if (parsed.fonts.length) observations.push({ kind: 'fonts', value: parsed.fonts.join(' | ').slice(0, 300), source: url });
      if (parsed.navLabels.length) observations.push({ kind: 'navigation', value: parsed.navLabels.join(' · ').slice(0, 300), source: url });
    } catch (err) {
      pages.push({ url, status: 0, title: '', bytes: 0, contentHash: 'unavailable' });
      gaps.push(`تعذّر الوصول إلى ${url}: ${String(err.message).slice(0, 120)}`);
    }
  }

  const report = {
    pages,
    observations,
    gaps,
    untrusted,
    injectionSignals
  };
  const artifact = ctx.emit({
    type: 'reference.report.v1',
    content: report,
    provenance: { agent: 'reference_intelligence', references: refs, policy: 'untrusted content stored as data only' }
  });
  return {
    outputArtifactId: artifact.id,
    summary: `${pages.length} reference pages inspected, ${observations.length} observations, ${injectionSignals.length} injection signals quarantined`,
    usage: [{ kind: 'browser.page', units: pages.length, costUsd: 0 }]
  };
}
