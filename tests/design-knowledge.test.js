import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, loadKnowledge, lookupDesign, designCss } from '../services/design-knowledge/index.js';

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
  assert.match(css, /^:root \{ --accent: #0EA5E9;/);
  assert.match(css, /--paper: #F0F9FF;/);
});
