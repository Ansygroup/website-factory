import test from 'node:test';
import assert from 'node:assert/strict';
import { inkFor, repairCss } from '../services/design-knowledge/contrast.js';

// The repair has to pick an ink that reads on the surface the text actually sits on. These are the
// three surfaces a rebuild produces: the brand colour, a light page, and a dark band.
test('text on the brand colour takes the brand ink', () => {
  assert.equal(inkFor('rgb(0, 196, 208)', { accent: '#00c4d0' }), 'var(--accent-ink)');
});

test('text on a light surface takes the page ink and on a dark one the paper', () => {
  assert.equal(inkFor('rgb(255, 255, 255)'), 'var(--ink)');
  assert.equal(inkFor('rgb(11, 12, 14)'), 'var(--paper)');
});

test('the repair writes one rule per failing selector, and nothing when nothing failed', () => {
  const { css, rules } = repairCss([
    { selector: 'div.form-row div.field label', bg: 'rgb(0, 196, 208)' }
  ], { accent: '#00c4d0' });
  assert.equal(rules.length, 1);
  assert.match(css, /div\.form-row div\.field label \{ color: var\(--accent-ink\); \}/);
  assert.equal(repairCss([]).css, '');
});
