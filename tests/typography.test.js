import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { declaredFontsCheck } from '../agents/functional-qa.js';
import { renderSiteWithPack } from '../services/style-packs/render.js';
import { STYLE_PACKS } from '../services/style-packs/index.js';

const root = new URL('..', import.meta.url).pathname;
const fontsCss = readFileSync(join(root, 'services/site-renderer/fonts/fonts.css'), 'utf8');
const brief = JSON.parse(readFileSync(join(root, 'examples/demo-brief.json'), 'utf8'));

// This is the defect the owner caught on the deployed demo: the stylesheet asked for an Arabic face
// that the build never shipped, so the reader's device picked one for us and the headline came out
// with the lam-alef word split in two. The check has to fail on that CSS before it can be trusted.
test('a family the CSS names but never ships is caught', () => {
  const bare = "body { font-family: 'IBM Plex Sans Arabic', system-ui, sans-serif; }";
  const result = declaredFontsCheck(bare);
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, ['IBM Plex Sans Arabic']);
});

test('shipping the @font-face clears it, and generic or OS families never trip it', () => {
  const ok = declaredFontsCheck(`${fontsCss}\nbody { font-family: 'IBM Plex Sans Arabic', system-ui, sans-serif; }`);
  assert.equal(ok.ok, true, `unexpected missing: ${JSON.stringify(ok.missing)}`);
  assert.equal(declaredFontsCheck('body { font-family: system-ui, -apple-system, Arial, sans-serif; }').ok, true);
});

test('the console names only families it ships', () => {
  const consoleCss = readFileSync(join(root, 'apps/console/styles.css'), 'utf8');
  const result = declaredFontsCheck(consoleCss);
  assert.equal(result.ok, true, `console names unsupplied families: ${JSON.stringify(result.missing)}`);
});

test('every style pack ships the fonts its own CSS names', () => {
  for (const packId of Object.keys(STYLE_PACKS)) {
    const outDir = mkdtempSync(join(tmpdir(), `pack-${packId}-`));
    const built = renderSiteWithPack({ packId, brief, ux: { pages: [{ slug: 'index' }] }, outDir, photos: [] });
    const assets = join(outDir, 'assets');
    assert.ok(existsSync(join(assets, 'fonts.css')), `${packId}: assets/fonts.css is missing`);
    assert.ok(existsSync(join(assets, 'fonts', 'almarai-800-arabic.woff2')), `${packId}: Arabic woff2 files are missing`);
    const indexHtml = readFileSync(join(outDir, 'index.html'), 'utf8');
    assert.match(indexHtml, /assets\/fonts\.css/, `${packId}: the page never links the font stylesheet`);
    const shipped = readdirSync(assets).filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(assets, f), 'utf8')).join('\n');
    const result = declaredFontsCheck(shipped);
    assert.equal(result.ok, true, `${packId} ships CSS naming ${JSON.stringify(result.missing)} with no @font-face`);
    assert.ok(built.pages.includes('index.html'));
  }
});
