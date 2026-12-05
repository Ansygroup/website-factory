// Motion is pinned, vendored and optional. These tests hold the three properties the build depends
// on: the files come from the repository (never a CDN), the script refuses to animate when the reader
// asked for less motion, and the hero library only appears when there is more than one photograph.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installMotion, MOTION, HERO_LIBRARY, motionRecord } from '../services/motion/index.js';

const ROOT = process.cwd();
const html = '<html><head></head><body><main><section class="hero"><figure class="figure"><img src="assets/photo-01.jpg" alt="a"></figure></section></main></body></html>';

const run = (photos) => {
  const dir = mkdtempSync(join(tmpdir(), 'motion-'));
  const result = installMotion(html, { assetsDir: dir, photos, root: ROOT });
  return { dir, result };
};

test('the engine is copied out of vendor/ and wired with a local script tag', () => {
  const { dir, result } = run([]);
  assert.ok(existsSync(join(dir, MOTION.file)), 'engine not copied into the build');
  assert.match(result.html, new RegExp(`<script src="assets/${MOTION.file}" defer>`));
  assert.ok(!/https?:\/\/[^"]*\.js/.test(result.html), 'a script points off-origin');
  rmSync(dir, { recursive: true, force: true });
});

test('the script returns before animating when the reader asked for less motion', () => {
  const { dir, result } = run([]);
  assert.match(result.html, /prefers-reduced-motion/);
  assert.match(result.html, /if \(window\.matchMedia[^\n]*reduce[^\n]*\) return;/);
  rmSync(dir, { recursive: true, force: true });
});

test('nothing is hidden in the markup: motion is enhancement', () => {
  const { dir, result } = run([]);
  assert.ok(!/opacity\s*:\s*0(?![.\d])/.test(result.html), 'the markup hides content until a script runs');
  assert.ok(!/visibility\s*:\s*hidden/.test(result.html));
  rmSync(dir, { recursive: true, force: true });
});

test('the hero library appears only with three or more of the business\u2019s own photographs', () => {
  const own = (n) => Array.from({ length: n }, (_, i) => ({ src: `assets/photo-0${i + 1}.jpg`, alt: `photo ${i + 1}`, naturalWidth: 1200 }));
  const two = run(own(2));
  assert.equal(two.result.carousel, false);
  assert.ok(!two.result.html.includes('embla__container'));
  assert.ok(!existsSync(join(two.dir, HERO_LIBRARY.file)));
  rmSync(two.dir, { recursive: true, force: true });

  const three = run(own(3));
  assert.equal(three.result.carousel, true);
  assert.ok(existsSync(join(three.dir, HERO_LIBRARY.file)));
  assert.equal((three.result.html.match(/class="figure embla__slide"/g) || []).length, 3);
  assert.match(three.result.html, /data-embla-next/);
  assert.match(three.result.html, new RegExp(`<script src="assets/${HERO_LIBRARY.file}" defer>`));
  // The illustrative photographs we download ourselves are not the business's own, so they never
  // become a carousel that implies they are.
  const illustrative = run([{ src: 'assets/illustrative-01.jpg' }, { src: 'assets/illustrative-02.jpg' }, { src: 'assets/illustrative-03.jpg' }]);
  assert.equal(illustrative.result.carousel, false);
  rmSync(illustrative.dir, { recursive: true, force: true });
  rmSync(three.dir, { recursive: true, force: true });
});

test('the design record says what the page actually does with motion', () => {
  const record = motionRecord({ used: [MOTION], carousel: false });
  assert.equal(record.libraries[0].license, 'MIT');
  assert.match(record.heroCarousel, /no carousel/);
  assert.match(record.reducedMotion, /prefers-reduced-motion/);
  assert.match(record.withoutJavascript, /complete/);
});

test('the vendored files are the pinned versions, not whatever a CDN serves today', () => {
  const engine = readFileSync(join(ROOT, 'vendor', MOTION.file), 'utf8');
  assert.ok(engine.length > 50000, 'the vendored engine looks truncated');
  const hero = readFileSync(join(ROOT, 'vendor', HERO_LIBRARY.file), 'utf8');
  assert.match(hero, /EmblaCarousel/);
});
