// The design knowledge base, vendored from ui-ux-pro-max (MIT, see vendor/ui-ux-pro-max/LICENSE).
//
// It is data, not code: a table of interface categories with a recommended pattern, a colour mood and
// a type mood, a palette per product type, a font pairing per mood, and a motion profile per trigger.
// The factory asks it one question before it builds (what is this business, what does the table say a
// page like this should look like), records the answer with the reason, and applies the palette.
//
// The knowledge base proposes. The gates decide. When the two disagree the gates win and the
// disagreement is recorded rather than explained away.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const VENDOR = join(HERE, '..', '..', 'vendor', 'ui-ux-pro-max', 'data');

// A CSV reader that understands quoted fields, doubled quotes and newlines inside quotes. The data
// has all three.
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === ',') { row.push(field); field = ''; continue; }
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
    if (ch === '\r') continue;
    field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [header, ...rest] = rows.filter((r) => r.length > 1);
  if (!header) return [];
  return rest.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] || '').trim()])));
}

let cache = null;
export function loadKnowledge(dir = VENDOR) {
  if (cache) return cache;
  const read = (name) => parseCsv(readFileSync(join(dir, `${name}.csv`), 'utf8'));
  cache = {
    reasoning: read('ui-reasoning'),
    colors: read('colors'),
    typography: read('typography'),
    motion: read('motion'),
    styles: read('styles')
  };
  return cache;
}

const words = (value) => String(value || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);

// How well a row answers the question: a token of the category, or of the row's own text, appearing in
// what we know about the business. Deterministic, and the score is kept so the choice can be explained.
function score(row, terms, fields, weight = 1) {
  const haystack = new Set(fields.flatMap((f) => words(row[f])));
  let hits = 0;
  const matched = [];
  for (const [term, termWeight] of terms) {
    if (haystack.has(term)) { hits += weight * termWeight; matched.push(term); }
  }
  return { score: hits, matched };
}

/**
 * Ask the knowledge base what a page for this business should look like.
 * @param {{ industry?: string, business?: string, services?: string[], keywords?: string[] }} input
 */
export function lookupDesign(input = {}, knowledge = loadKnowledge()) {
  // Not every word is worth the same. The vertical the template was chosen for says more about the
  // business than a sentence of its marketing copy does, and a page that matched on the word "book"
  // in "Book a consultation" would be a worse answer than one that matched on "dental".
  const weighted = new Map();
  const add = (list, weight) => {
    for (const term of list) weighted.set(term, Math.max(weighted.get(term) || 0, weight));
  };
  add(words(input.keywords), 5);
  add(words(input.industry), 3);
  add((input.services || []).flatMap(words), 2);
  add(words(input.business), 1);
  const terms = [...weighted.entries()];
  if (!terms.length) return { matched: false, reason: 'nothing to match on' };

  let best = null;
  for (const row of knowledge.reasoning) {
    const category = row.UI_Category || '';
    const byName = score({ name: category }, terms, ['name'], 2);
    const byText = score(row, terms, ['Style_Priority', 'Color_Mood', 'Typography_Mood', 'Key_Effects', 'Recommended_Pattern'], 1);
    const total = byName.score + byText.score;
    if (!best || total > best.total) best = { total, row, category, matched: [...byName.matched, ...byText.matched] };
  }
  if (!best || best.total === 0) return { matched: false, reason: `no category matched ${terms.join(', ')}` };

  const paletteRow = knowledge.colors.find((c) => c['Product Type'] === best.category) || null;
  const typeRow = knowledge.typography
    .map((t) => ({ row: t, s: score(t, words(best.category).concat(words(best.row.Typography_Mood)).map((w) => [w, 1]), ['Best For', 'Mood/Style Keywords', 'Category'], 1).score }))
    .sort((a, b) => b.s - a.s)[0];
  // Only motion this page can perform. This factory ships no client JavaScript, so a carousel or a
  // scroll-driven reveal is a suggestion nobody can honour, and a suggestion someone will trust.
  const JS_ONLY = /carousel|auto-rotation|scroll|parallax|drag|marquee|video|3d|page transition/i;
  const motionRow = knowledge.motion
    .filter((m) => !JS_ONLY.test(`${m.Category} ${m.Keywords}`))
    .filter((m) => /hover|press|focus|transition|state/i.test(`${m.Category} ${m.Keywords} ${m.Trigger}`))
    .map((m) => ({ row: m, s: score(m, words(best.row.Key_Effects).map((w) => [w, 1]), ['Keywords', 'Category'], 1).score }))
    .sort((a, b) => b.s - a.s)[0];

  return {
    matched: true,
    source: 'ui-ux-pro-max',
    category: best.category,
    score: best.total,
    matchedTerms: [...new Set(best.matched)],
    pattern: best.row.Recommended_Pattern || '',
    style: best.row.Style_Priority || '',
    colorMood: best.row.Color_Mood || '',
    typographyMood: best.row.Typography_Mood || '',
    palette: paletteRow ? {
      primary: paletteRow.Primary,
      onPrimary: paletteRow['On Primary'],
      accent: paletteRow.Accent,
      onAccent: paletteRow['On Accent'],
      background: paletteRow.Background,
      foreground: paletteRow.Foreground,
      card: paletteRow.Card,
      muted: paletteRow.Muted,
      mutedForeground: paletteRow['Muted Foreground'],
      border: paletteRow.Border,
      ring: paletteRow.Ring
    } : null,
    typography: typeRow ? { name: typeRow.row['Font Pairing Name'], heading: typeRow.row['Heading Font'], body: typeRow.row['Body Font'], mood: typeRow.row['Mood/Style Keywords'] } : null,
    motion: motionRow ? { category: motionRow.row.Category, intensity: motionRow.row['Intensity Tier'], duration: motionRow.row.Duration, easing: motionRow.row.Easing } : null,
    reasons: [
      `category "${best.category}" matched ${[...new Set(best.matched)].join(', ')}`,
      paletteRow ? `palette from colors.csv row "${best.category}"` : 'no palette row for that category',
      typeRow ? `type pairing "${typeRow.row['Font Pairing Name']}" matched the category's typography mood` : 'no type pairing matched',
      motionRow ? `motion "${motionRow.row.Category}" matched the category's key effects` : 'no motion row matched'
    ]
  };
}

// The palette the page will actually use. A client's own colour always wins: the knowledge base may
// choose the neutrals, the secondary accent, and the type and motion moods, but it never repaints a
// business that already told us what colour it is. When there is no brand signal at all it may choose
// the palette, and it says so.
// The label colour on a brand colour, picked by contrast ratio rather than by a luminance guess: a
// white label on a bright cyan is unreadable even though the colour is "dark" by luminance alone.
export function onColor(hex) {
  const v = String(hex || '').replace('#', '');
  const full = v.length === 3 ? v.split('').map((c) => c + c).join('') : v.slice(0, 6);
  if (full.length !== 6) return '#ffffff';
  const lin = (c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(full.slice(i, i + 2), 16)));
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const contrast = (a, c) => (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05);
  const dark = 0.006; // #0b0c0e
  return contrast(luminance, 1) >= contrast(luminance, dark) ? '#ffffff' : '#0b0c0e';
}

// A darker step of the brand, for small labels and hovers that sit on top of the brand itself.
export function shade(hex, amount = 0.3) {
  const v = String(hex || '').replace('#', '');
  const full = v.length === 3 ? v.split('').map((c) => c + c).join('') : v.slice(0, 6);
  if (full.length !== 6) return hex;
  const parts = [0, 2, 4].map((i) => Math.round(parseInt(full.slice(i, i + 2), 16) * (1 - amount)));
  return `#${parts.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

export function resolvePalette(decision, brand = null) {
  if (!decision || !decision.matched || !decision.palette) {
    return { paletteSource: 'none', reason: 'no knowledge-base match, nothing applied' };
  }
  const p = decision.palette;
  if (brand && brand.color) {
    // The brand colour goes into the token the page actually paints with, not into a note beside it.
    // A palette recorded but never written to --accent leaves the template's own colour on the page
    // and calls it the client's, which is the same defect as inventing a colour.
    return {
      paletteSource: 'brand',
      brandColor: brand.color,
      brandSource: brand.source,
      reason: `the business carries its own colour (${brand.color} from ${brand.source}); it is applied to --accent and --accent-2, and the knowledge base only informs neutrals, type and motion`,
      tokens: {
        '--accent': brand.color,
        '--accent-ink': onColor(brand.color),
        '--accent-2': shade(brand.color, 0.3),
        '--ink-2': p.mutedForeground,
        '--ink-3': p.mutedForeground,
        '--paper-2': p.card,
        '--paper-3': p.muted,
        '--line': p.border,
        '--line-strong': p.border,
        '--focus': p.ring
      }
    };
  }
  return {
    paletteSource: 'knowledge-base',
    reason: `no brand colour in the intake, so the palette comes from colors.csv row "${decision.category}"`,
    tokens: {
      '--accent': p.primary,
      '--accent-ink': p.onPrimary,
      '--accent-2': p.accent,
      '--ink': p.foreground,
      '--ink-2': p.mutedForeground,
      '--ink-3': p.mutedForeground,
      '--paper': p.background,
      '--paper-2': p.card,
      '--paper-3': p.muted,
      '--line': p.border,
      '--line-strong': p.border,
      '--focus': p.ring
    }
  };
}

// A record that implies work we did not do is how the next person builds on sand. Every field says
// whether it was applied or only recorded, and why.
export function applicationStatus(decision, palette, { shippedFonts = [] } = {}) {
  const fonts = shippedFonts.map((f) => String(f).toLowerCase());
  const heading = (decision.typography?.heading || '').toLowerCase();
  const body = (decision.typography?.body || '').toLowerCase();
  const typeShipped = Boolean(heading && fonts.includes(heading) && fonts.includes(body));
  return {
    palette: palette.tokens && Object.keys(palette.tokens).length
      ? { status: 'applied', tokens: Object.keys(palette.tokens), source: palette.paletteSource }
      : { status: 'recorded, not applied', reason: palette.reason },
    typography: typeShipped
      ? { status: 'applied', pairing: decision.typography.name }
      : { status: 'recorded, not applied', pairing: decision.typography?.name || null, reason: decision.typography ? `${decision.typography.heading} / ${decision.typography.body} is not a font this build ships` : 'no pairing matched' },
    motion: { status: 'recorded, not applied', profile: decision.motion?.category || null, reason: 'this factory ships no client JavaScript, and the CSS motion it does ship is stripped to token-timed hover transitions' }
  };
}

// The decision as CSS our templates already understand. The template's tokens are semantic, so a
// palette can be applied without touching a single rule: only the values change. The selector carries
// a theme attribute too, because a template's palette variant is written as [data-theme="..."] and a
// plain :root override would lose to it.
export function designCss(decision, brand = null) {
  const resolved = resolvePalette(decision, brand);
  const entries = Object.entries(resolved.tokens || {}).filter(([, value]) => value);
  if (!entries.length) return '';
  const body = entries.map(([k, v]) => `${k}: ${v};`).join(' ');
  return `:root, [data-theme] { ${body} }`;
}
