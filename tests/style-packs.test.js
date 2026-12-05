import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STYLE_PACKS, stylePack } from '../services/style-packs/index.js';
import { buildComparison } from '../services/style-packs/compare.js';

const ALLOWED_LICENCES = ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC', '0BSD', 'CC0-1.0'];

test('every style pack ships a vendored stylesheet and a licence that allows redistribution', () => {
  for (const id of Object.keys(STYLE_PACKS)) {
    const pack = stylePack(id);
    assert.ok(ALLOWED_LICENCES.includes(pack.licence), `${id} licence ${pack.licence} is not on the allowlist`);
    assert.ok(existsSync(join(pack.vendorDir, pack.cssFile)), `${id} has no vendored css`);
    const licence = pack.readLicence();
    assert.match(licence, /MIT License|Apache License/i, `${id} licence file is not a licence`);
    assert.ok(pack.readCss().length > 50_000, `${id} stylesheet looks like a stub`);
  }
});

test('a comparison build renders each pack from that library\'s own components, not our house blocks', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'wf-packs-'));
  const brief = {
    name: 'Fixture Cafe', business: 'A fixture business.', industry: 'coffee',
    contentPack: {
      lang: 'ar', dir: 'rtl',
      brand: { name: 'Fixture Cafe', latin: 'FIXTURE', city: 'Cairo' },
      hero: { title: 'عنوان', lede: 'وصف', cta: { label: 'القائمة' }, secondary: { label: 'زورنا' } },
      specs: [{ label: 'l', value: 'v' }],
      highlights: { items: [{ title: 't1', detail: 'd1' }, { title: 't2', detail: 'd2' }] }
    }
  };
  const { builds } = buildComparison({ brief, outDir, photos: [] });
  assert.equal(builds.length, Object.keys(STYLE_PACKS).length);

  const bootstrap = readFileSync(join(outDir, 'bootstrap-rtl/index.html'), 'utf8');
  assert.match(bootstrap, /class="navbar navbar-expand-lg"/);
  assert.match(bootstrap, /class="card pack-card"/);
  assert.match(bootstrap, /bootstrap\.rtl\.min\.css/);
  assert.equal(bootstrap.includes('site-header'), false, 'no house blocks leaked in');
  assert.match(bootstrap, /dir="rtl"/);

  const daisy = readFileSync(join(outDir, 'daisyui-soft/index.html'), 'utf8');
  assert.match(daisy, /class="navbar bg-base-100/);
  assert.match(daisy, /class="card-body"/);
  assert.match(daisy, /full\.css/);
  assert.equal(daisy.includes('site-header'), false);

  // The spec card is a shared partial: it must never collapse into one run of text again.
  for (const build of builds) {
    const html = readFileSync(join(outDir, build.id, 'index.html'), 'utf8');
    const css = readFileSync(join(outDir, build.id, 'assets/styles.css'), 'utf8');
    const block = html.match(/<ul class="pack-spec">([\s\S]*?)<\/ul>/);
    assert.ok(block, `${build.id}: spec list is missing`);
    const rows = [...block[1].matchAll(/<li class="pack-spec-row">([\s\S]*?)<\/li>/g)];
    assert.ok(rows.length >= 1, `${build.id}: no spec rows`);
    for (const row of rows) {
      const label = row[1].match(/<span class="pack-spec-label">([^<]*)<\/span>/);
      const value = row[1].match(/<span class="pack-spec-value">([^<]*)<\/span>/);
      assert.ok(label && value, `${build.id}: a spec row is not a label + value pair`);
      assert.ok(label[1].trim() && value[1].trim(), `${build.id}: a spec row has an empty side`);
      assert.notEqual(label[1].trim(), value[1].trim(), `${build.id}: label and value are the same text`);
      assert.ok(label.index < value.index, `${build.id}: value comes before the label`);
    }
    assert.match(css, /\.pack-spec-row\s*{[^}]*display:\s*flex/, `${build.id}: the spec row is not a flex row`);
    assert.match(css, /\.pack-spec-row\s*{[^}]*gap:\s*[0-9.]+rem/, `${build.id}: the spec row has no gap between label and value`);
    assert.match(css, /\.pack-spec-value\s*{[^}]*text-align:\s*end/, `${build.id}: the value is not pinned to the end`);
  }

  const comparison = readFileSync(join(outDir, 'index.html'), 'utf8');
  for (const build of builds) {
    assert.ok(comparison.includes(`${build.id}/index.html`), `${build.id} is linked from the comparison page`);
    assert.ok(existsSync(join(outDir, build.id, 'assets/LCENSE.txt')) === false);
    assert.ok(existsSync(join(outDir, build.id, 'assets/LICENSE.txt')), 'licence travels with the build');
  }
});
