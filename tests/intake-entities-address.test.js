import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeEntitiesOnce } from '../services/site-intake/extract.js';
import { checkBuild } from '../services/templates/build-rules.js';

// The defect the owner caught on a real rebuild: the page's own entity escaped a second time reached
// the reader as "&amp;#8217;", in the headline, first thing on the page.
test('an entity is decoded exactly once, never twice', () => {
  assert.equal(decodeEntitiesOnce('you&#8217;ve'), 'you\u2019ve');
  assert.equal(decodeEntitiesOnce('you&amp;#8217;ve'), 'you&#8217;ve');
  assert.equal(decodeEntitiesOnce('a &amp; b'), 'a & b');
  assert.equal(decodeEntitiesOnce('&lt;b&gt;'), '<b>');
});

test('a double-encoded entity fails the build, named where it sits', () => {
  const bad = checkBuild({ html: '<h1>The smile you&amp;#8217;ve always wanted</h1>', css: [] });
  const gate = bad.find((c) => c.id === 'hygiene.entities_decoded');
  assert.equal(gate.ok, false);
  assert.match(gate.detail, /&amp;#8217;/);
  const good = checkBuild({ html: '<h1>The smile you\u2019ve always wanted</h1>', css: [] });
  assert.equal(good.find((c) => c.id === 'hygiene.entities_decoded').ok, true);
});
