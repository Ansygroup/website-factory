// What a shipped rebuild can be held to after the fact.
//
// The console used to show one engine run, from the demo, while the real work was four sites built
// through `fill`. A published build carries no ledger, so the evidence for it has to come from the
// files that actually shipped: which pages exist, which site they came from, and whether the content
// gates still pass when they are re-run on those files. Nothing here is remembered; every field is
// read off the published HTML at record time.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { checkPages } from '../qa/page-checks.js';

// Entities are decoded here: a name read from a <title> arrives as "Brennan &amp; Rogers", and a record
// that carries the escape through prints it twice.
const clean = (s) => String(s || '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/\s+/g, ' ').trim();

/** The pages a build directory actually ships, home page first. */
export function pagesIn(dir) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.html'))
    .sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)));
}

/**
 * One rebuild, measured on its own files.
 * @param {string} dir published build directory
 * @param {{slug?:string, rebuildBase?:string, builtAt?:string}} opts
 */
export function buildRecord(dir, { slug, rebuildBase = 'https://ansy-demos.pages.dev', builtAt } = {}) {
  const files = pagesIn(dir);
  if (!files.length) throw new Error(`${dir} ships no pages`);
  const html = Object.fromEntries(files.map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
  const home = html['index.html'] || html[files[0]];

  // The concept banner is the one place a rebuild must name where it came from, so the original URL
  // is read from it rather than passed in: a record that trusts a caller can be wrong about the site.
  const aside = (home.match(/<aside[^>]*data-factory-concept[^>]*>[\s\S]*?<\/aside>/i) || [''])[0];
  const originalUrl = (aside.match(/href="(https?:\/\/[^"]+)"/) || [])[1] || '';

  const business = clean((home.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
  const phoneDigits = ((home.match(/href=["']tel:([^"']+)["']/i) || [])[1] || '').replace(/\D/g, '');
  const verdicts = checkPages(files.map((f) => ({ file: f, html: html[f], phoneDigits })));
  const failed = verdicts.filter((v) => !v.ok);
  const name = slug || dir.split('/').filter(Boolean).pop();

  return {
    slug: name,
    business,
    originalUrl,
    rebuildUrl: `${rebuildBase}/${name}/`,
    pages: { count: files.length, files },
    gate: {
      ok: failed.length === 0,
      pagesChecked: verdicts.length,
      rules: ['page.heading', 'page.phone_dialable', 'page.phone_matches', 'page.noindex'],
      failed: failed.map((v) => ({ file: v.file, ids: v.problems.map((p) => p.id), detail: v.problems.map((p) => p.detail).join('; ') }))
    },
    builtAt: builtAt || statSync(dir).mtime.toISOString(),
    recordedAt: new Date().toISOString()
  };
}

/** Newest build first: the console leads with what was made last. */
export function sortBuilds(builds) {
  return [...builds].sort((a, b) => String(b.builtAt || '').localeCompare(String(a.builtAt || '')));
}
