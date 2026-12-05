import test from 'node:test';
import assert from 'node:assert/strict';
import { licenceVerdict, cropWindow, cropGeometry, srcset, assertUsable, buildManifest, WIDTHS } from '../services/photo-pipeline/index.js';

test('licences are accepted or refused explicitly, never guessed', () => {
  assert.equal(licenceVerdict('CC0').ok, true);
  assert.equal(licenceVerdict('Public domain').ok, true);
  assert.equal(licenceVerdict('CC BY 4.0').ok, true);
  assert.equal(licenceVerdict('CC BY-SA 4.0').ok, true);
  assert.equal(licenceVerdict('CC BY-NC 4.0').ok, false);
  assert.equal(licenceVerdict('CC BY-ND 4.0').ok, false);
  assert.equal(licenceVerdict('All rights reserved').ok, false);
  assert.equal(licenceVerdict('').ok, false);
  assert.match(licenceVerdict('CC BY-NC 4.0').reason, /refuses reuse/);
});

test('a crop window keeps the focal point and the requested ratio', () => {
  const source = { width: 1600, height: 1000 };
  const left = cropWindow(source, { w: 1, h: 1 }, { x: 0, y: 0.5 });
  const right = cropWindow(source, { w: 1, h: 1 }, { x: 1, y: 0.5 });
  assert.equal(left.width, 1000);
  assert.equal(left.x, 0);
  assert.equal(right.x, 600);
  assert.equal(left.y, 0);
  const portrait = cropWindow(source, { w: 4, h: 5 }, { x: 0.5, y: 0.5 });
  assert.equal(portrait.height, 1000);
  assert.equal(portrait.width, 800);
  assert.match(cropGeometry(portrait), /^800x1000\+\d+\+0$/);
});

test('srcset lists only the widths that were produced, for the right crop', () => {
  const entry = {
    primary: 'hero',
    derivatives: [
      { kind: 'hero', width: 480, path: 'images/x-hero-480.jpg' },
      { kind: 'hero', width: 1200, path: 'images/x-hero-1200.jpg' },
      { kind: 'portrait', width: 480, path: 'images/x-portrait-480.jpg' }
    ]
  };
  assert.equal(srcset(entry), 'images/x-hero-480.jpg 480w, images/x-hero-1200.jpg 1200w');
  assert.ok(WIDTHS.includes(1200));
});

test('a photo without provenance never reaches a page', () => {
  const good = { id: 'a', licence: 'CC BY 4.0', source: 'Wikimedia Commons', author: 'Someone', derivatives: [{ kind: 'hero', width: 480, path: 'a.jpg' }] };
  assert.equal(assertUsable(good).ok, true);

  const noAuthor = { ...good, author: '' };
  assert.equal(assertUsable(noAuthor).ok, false);
  assert.match(assertUsable(noAuthor).problems.join(' '), /no author/);

  const badLicence = { ...good, licence: 'CC BY-NC 4.0' };
  assert.equal(assertUsable(badLicence).ok, false);

  const manifest = buildManifest([good, noAuthor, badLicence]);
  assert.equal(manifest.images.length, 1);
  assert.equal(manifest.rejected.length, 2);
});
