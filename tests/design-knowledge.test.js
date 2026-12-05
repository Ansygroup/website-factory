import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, loadKnowledge, lookupDesign, designCss, resolvePalette, applicationStatus } from '../services/design-knowledge/index.js';

test('the csv reader handles quoted fields, doubled quotes and commas inside quotes', () => {
  const rows = parseCsv('a,b\n"x, y","he said ""hi"""\n');
  assert.deepEqual(rows, [{ a: 'x, y', b: 'he said "hi"' }]);
});

test('the vendored tables load and carry the rows the lookup needs', () => {
  const k = loadKnowledge();
  assert.ok(k.reasoning.length > 100);
  assert.ok(k.colors.some((r) => r['Product Type'] === 'Dental Practice'));
  assert.ok(k.typography.length > 50);
  assert.ok(k.motion.length > 10);
});

// The word "book" in "Book a consultation" must not beat the vertical the template was chosen for.
test('the vertical outranks a stray word in the marketing copy', () => {
  const d = lookupDesign({
    industry: 'local business',
    business: 'Achieve your perfect smile with Sample Dental Clinic in Dublin. Book a consultation today.',
    services: ['Exam', 'Teeth whitening consultation'],
    keywords: ['dental']
  });
  assert.equal(d.matched, true);
  assert.equal(d.category, 'Dental Practice');
  assert.equal(d.palette.primary, '#0EA5E9');
  assert.ok(d.reasons.some((r) => r.includes('Dental Practice')));
});

test('a different business gets a different category and palette', () => {
  const d = lookupDesign({ industry: 'restaurant', business: 'Neapolitan pizza', services: ['Margherita'], keywords: ['restaurant'] });
  assert.equal(d.category, 'Restaurant/Food Service');
  assert.notEqual(d.palette.primary, '#0EA5E9');
});

test('nothing to match on says so instead of guessing', () => {
  const d = lookupDesign({});
  assert.equal(d.matched, false);
  assert.match(d.reason, /nothing to match on/);
  assert.equal(designCss(d), '');
});

test('the decision becomes token values our templates already read', () => {
  const css = designCss(lookupDesign({ keywords: ['dental'] }));
  assert.match(css, /^:root, \[data-theme\] \{ --accent: #0EA5E9;/);
  assert.match(css, /--paper: #F0F9FF;/);
});

// The rule the owner asked for: a business that already told us its colour does not get repainted by a
// table of suggested palettes.
test('a brand colour wins and reaches the accent the page actually paints with', () => {
  const d = lookupDesign({ keywords: ['dental'] });
  const brand = resolvePalette(d, { color: '#0d6e63', source: 'theme-color meta on the page' });
  assert.equal(brand.paletteSource, 'brand');
  assert.equal(brand.brandColor, '#0d6e63');
  // Recorded is not applied: the colour has to land on the token the page uses, or the template's own
  // colour stays on screen while the record calls it the client's.
  assert.equal(brand.tokens['--accent'], '#0d6e63');
  assert.equal(brand.tokens['--accent-ink'], '#ffffff', 'a dark brand takes a white label');
  assert.ok(brand.tokens['--accent-2']);
  assert.ok(brand.tokens['--paper-2']);
  assert.match(brand.reason, /carries its own colour/);
  assert.match(brand.reason, /applied to --accent/);
});

test('a pale brand colour takes a dark label instead of an unreadable white one', () => {
  const d = lookupDesign({ keywords: ['dental'] });
  const pale = resolvePalette(d, { color: '#d6f24b', source: 'rendered site' });
  assert.equal(pale.tokens['--accent'], '#d6f24b');
  assert.equal(pale.tokens['--accent-ink'], '#0b0c0e');
});

test('with no brand signal the lookup may choose, and says that it did', () => {
  const d = lookupDesign({ keywords: ['dental'] });
  const chosen = resolvePalette(d, null);
  assert.equal(chosen.paletteSource, 'knowledge-base');
  assert.equal(chosen.tokens['--accent'], d.palette.primary);
  assert.match(chosen.reason, /no brand colour in the intake/);
});

test('the applied style also matches a theme attribute, so a template palette variant cannot outrank it', () => {
  const css = designCss(lookupDesign({ keywords: ['dental'] }), null);
  assert.match(css, /^:root, \[data-theme\] \{/);
});

// A suggestion the page cannot honour is worse than no suggestion, because someone will trust it.
test('motion candidates are limited to what a page without JavaScript can do', () => {
  const d = lookupDesign({ keywords: ['dental'] });
  assert.ok(d.motion, 'a motion profile is still chosen');
  assert.doesNotMatch(`${d.motion.category} ${d.motion.duration}`, /carousel|scroll|parallax|auto/i);
  assert.match(d.motion.category, /hover|press|focus|transition|state/i);
});

test('a field that was only recorded says so, and a shipped pairing says applied', () => {
  const d = lookupDesign({ keywords: ['dental'] });
  const pal = resolvePalette(d, { color: '#0d6e63', source: 'theme-color' });
  const notShipped = applicationStatus(d, pal, { shippedFonts: ['Geist'] });
  assert.equal(notShipped.typography.status, 'recorded, not applied');
  assert.match(notShipped.typography.reason, /not a font this build ships/);
  assert.equal(notShipped.motion.status, 'recorded, not applied');
  assert.equal(notShipped.palette.status, 'applied');

  const shipped = applicationStatus(d, pal, { shippedFonts: [d.typography.heading, d.typography.body] });
  assert.equal(shipped.typography.status, 'applied');
});

test('the brand case takes the accent from the business and the neutrals from the knowledge base', () => {
  const d = lookupDesign({ keywords: ['dental'] });
  const pal = resolvePalette(d, { color: '#0d6e63', source: 'theme-color' });
  for (const token of ['--ink-2', '--ink-3', '--paper-2', '--paper-3', '--line', '--focus', '--accent-2']) {
    assert.ok(pal.tokens[token], `${token} should be informed by the knowledge base`);
  }
  assert.equal(pal.tokens['--accent'], '#0d6e63');
  assert.equal(pal.tokens['--paper'], undefined, 'the page keeps its own paper');
});
