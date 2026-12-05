import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { componentFacts, buildThreeUIDemo, COMPONENT_FILE, CSP } from '../services/threeui-demo/index.js';
const sha256Of = (text) => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

test('the vendored ThreeUI component is licence-clean and reaches nothing on the network', () => {
  const facts = componentFacts();
  assert.equal(facts.licenceFirstLine, 'MIT License');
  assert.match(facts.licenceHolder, /Meng To/);
  assert.equal(facts.canvas, true, 'the component is a canvas piece');
  assert.deepEqual(facts.externalRequests.sort(), ['https://fonts.googleapis.com', 'https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,100..900&display=swap', 'https://fonts.gstatic.com'], 'the only outside hosts it names are the Inter font');
  assert.equal(facts.sha256.length, 64);
});

test('the demo page never autoloads motion and keeps its content without JavaScript', () => {
  const out = mkdtempSync(join(tmpdir(), 'threeui-'));
  const { dir, facts } = buildThreeUIDemo({ brief: { name: 'Gallery', contentPack: { brand: { name: 'معرض' }, hero: { title: 'عنوان', lede: 'وصف' } } }, outDir: out });
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  assert.equal(html.indexOf('class="skip" href="#main"') < html.indexOf('<main'), true, 'skip link comes before main');
  assert.equal(/<iframe/.test(html), false, 'no iframe in the served markup: the component loads only on request');
  assert.match(html, /prefers-reduced-motion/);
  const served = readFileSync(join(dir, 'component/index.html'), 'utf8');
  const vendored = readFileSync(join('docs/corpus/vendor/threeui', COMPONENT_FILE), 'utf8');
  assert.match(served, /http-equiv="Content-Security-Policy"/, 'the served copy carries a CSP meta');
  assert.match(served, /default-src 'none'/);
  assert.match(served, /font-src data:/, 'so the third-party font request cannot leave the page');
  assert.equal(served, vendored.replace('<head>', `<head>\n<meta http-equiv="Content-Security-Policy" content="${CSP}">`), 'the only change to the vendored bytes is that one line');
  assert.equal(sha256Of(vendored), componentFacts().sha256, 'the vendored file on disk is untouched');
  assert.match(html, /id="main"/);
  assert.match(html, /زرّ معدني سائل/, 'the page copy is in the HTML itself, not injected by script');
  assert.match(html, /liquid-metal-button/, 'the footer names the component actually shipped');
  assert.ok(html.includes(facts.sha256), 'the page states the exact bytes it ships');
  assert.ok(html.includes('MIT License'), 'the licence is on the page, not only in a file');
  assert.equal(COMPONENT_FILE, 'liquid-metal-button.html');
});
