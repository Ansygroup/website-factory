import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { skipLinkCheck } from '../agents/functional-qa.js';
import { renderSiteWithPack } from '../services/style-packs/render.js';
import { STYLE_PACKS } from '../services/style-packs/index.js';

test('the skip-link check reads the markup instead of matching a class string', () => {
  const good = '<html><body><a class="skip pack-skip" href="#main">تجاوز</a><header id="main">x</header></body></html>';
  assert.equal(skipLinkCheck(good).ok, true);

  const extraClasses = '<html><body><a class="visually-hidden skip" href="#content">skip</a><main id="content"></main></body></html>';
  assert.equal(skipLinkCheck(extraClasses).ok, true);

  const noSkip = '<html><body><a href="#main">home</a><header id="main"></header></body></html>';
  assert.equal(skipLinkCheck(noSkip).ok, false);
  assert.match(skipLinkCheck(noSkip).detail, /not a skip link/);

  const missingTarget = '<html><body><a class="skip" href="#main">skip</a><header></header></body></html>';
  assert.equal(skipLinkCheck(missingTarget).ok, false);
  assert.match(skipLinkCheck(missingTarget).detail, /target #main is missing/);

  const notFirst = '<html><body><nav><a href="/">home</a></nav><a class="skip" href="#main">skip</a><header id="main"></header></body></html>';
  assert.equal(skipLinkCheck(notFirst).ok, false, 'a skip link that comes after the nav is not a skip link');
});

test('every pack build opens with a working skip link and ships visible focus styles', () => {
  const brief = {
    name: 'Fixture Cafe', business: 'A fixture business.',
    contentPack: { brand: { name: 'Fixture Cafe', latin: 'FIXTURE', city: 'Cairo' }, hero: { title: 'عنوان', lede: 'وصف' }, specs: [{ label: 'l', value: 'v' }], highlights: { items: [] } }
  };
  for (const id of Object.keys(STYLE_PACKS)) {
    const outDir = mkdtempSync(join(tmpdir(), `wf-a11y-${id}-`));
    renderSiteWithPack({ packId: id, brief, ux: { pages: [{ slug: 'index' }] }, outDir, photos: [] });
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    assert.equal(skipLinkCheck(html).ok, true, `${id}: skip link is usable`);
    const css = readFileSync(join(outDir, 'assets/styles.css'), 'utf8');
    assert.match(css, /:focus-visible/, `${id}: focus styles are declared`);
    assert.match(css, /:focus-visible[^}]*outline:\s*3px solid #[0-9A-Fa-f]{6}/, `${id}: the focus ring is a visible outline`);
  }
});
