import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildComparison } from '../services/style-packs/compare.js';

const ROOT = resolve('.');
const brief = JSON.parse(readFileSync(join(ROOT, 'examples/demo-brief.json'), 'utf8'));
const manifestPath = join(ROOT, 'dist/demo/assets/photos/manifest.json');
const photos = [];
if (existsSync(manifestPath)) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  for (const image of manifest.images.slice(0, 1)) {
    const hero = image.derivatives.find((d) => d.kind === 'hero' && d.width >= 1200) || image.derivatives[0];
    photos.push({
      file: join(ROOT, 'dist/demo/assets/photos', hero.path),
      alt: image.alt || image.title,
      author: image.author,
      licence: image.licence,
      source: image.source
    });
  }
}
const outDir = join(ROOT, 'dist/compare');
const result = buildComparison({ brief, outDir, photos });
console.log(JSON.stringify(result.builds.map((b) => ({ id: b.id, library: b.library, licence: b.licence, bytes: b.bytes })), null, 1));

const { chromium } = await import('playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
mkdirSync(join(ROOT, 'dist/compare/shots'), { recursive: true });
for (const build of result.builds) {
  await page.goto(`file://${build.dir}/index.html`, { waitUntil: 'load' });
  await page.screenshot({ path: join(ROOT, 'dist/compare/shots', `${build.id}.png`), fullPage: true });
}
const wide = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
await wide.goto(`file://${result.comparison}`, { waitUntil: 'load' });
await wide.waitForTimeout(1200);
await wide.screenshot({ path: join(ROOT, 'dist/compare/shots/side-by-side.png'), fullPage: false });
await browser.close();
console.log('shots written');
