import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderSite } from '../services/site-renderer/render.js';

const profile = {
  selectedId: 'ink-ember',
  dna: {
    palette: { ground: '#F5EEE3', ink: '#17130F', accent: '#B4462A', muted: '#6F6357', support: '#5A6349' },
    type: { display: 'Almarai', body: 'IBM Plex Sans Arabic', scale: [0.85, 1, 1.25, 1.6, 2.1, 2.8, 3.6] },
    space: { unit: 8, rhythm: [8, 16, 24, 40, 64] },
    motion: { style: 'quiet reveal', durationMs: 220, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
    texture: 'paper'
  }
};

const ux = { pages: [{ slug: 'index', sections: ['hero', 'highlights'], journey: 'landing' }, { slug: 'visit', sections: ['hours'], journey: 'visit' }] };

const brief = {
  name: 'Fixture Cafe',
  business: 'A fixture business used by the renderer test.',
  audience: 'locals',
  goals: ['visit'],
  pages: ['index', 'visit'],
  contentPack: {
    lang: 'ar', dir: 'rtl',
    brand: { name: 'Fixture Cafe', latin: 'FIXTURE', tagline: 'tagline', city: 'Cairo' },
    hero: { eyebrow: 'eyebrow', titleHtml: 'عنوان <em>مميز</em>', lede: 'وصف قصير للمكان.', cta: { label: 'القائمة', href: 'visit.html' } },
    specs: [{ label: 'label', value: 'value' }],
    highlights: { title: 'title', lede: 'lede', items: [{ title: 't', detail: 'd' }] },
    story: { heading: 'h', pull: 'p', lede: 'l', paragraphs: ['one'], milestones: [{ year: '2024', title: 't', detail: 'd' }] },
    menu: { heading: 'm', lede: 'l', groups: [{ name: 'g', items: [{ name: 'n', detail: 'd', price: '10' }] }] },
    visit: { heading: 'v', lede: 'l', address: 'addr', hours: [{ day: 'd', time: 't' }] }
  }
};

test('the renderer produces a complete, linked, accessible site', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'wf-site-'));
  const result = renderSite({ brief, requirements: { pages: ux.pages }, profile, ux, outDir, baseUrl: 'https://example.test/demo/', generatedAt: '2026-12-05T00:00:00.000Z' });
  assert.deepEqual(result.pages.sort(), ['index.html', 'visit.html']);
  const index = readFileSync(join(outDir, 'index.html'), 'utf8');
  assert.equal((index.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(index, /name="viewport"/);
  assert.match(index, /dir="rtl"/);
  assert.match(index, /class="skip"/);
  assert.match(index, /assets\/fonts\.css/);
  assert.equal(index.includes('fonts.googleapis.com'), false, 'no third-party font request');
  const sitemap = readFileSync(join(outDir, 'sitemap.xml'), 'utf8');
  assert.match(sitemap, /https:\/\/example\.test\/demo\/index\.html/);
  assert.ok(existsSync(join(outDir, 'robots.txt')));
  assert.ok(existsSync(join(outDir, '404.html')));
  const fonts = readdirSync(join(outDir, 'assets/fonts')).filter((f) => f.endsWith('.woff2'));
  assert.ok(fonts.length >= 4, 'self-hosted fonts copied');
  const css = readFileSync(join(outDir, 'assets/styles.css'), 'utf8');
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /--ground: #F5EEE3/);
  for (const href of [...index.matchAll(/href="([^"]+)"/g)].map((m) => m[1])) {
    if (/^(https?:|mailto:|tel:|#)/.test(href)) continue;
    assert.ok(existsSync(join(outDir, href)), `internal link resolves: ${href}`);
  }
});

const photoSet = {
  images: [
    {
      id: 'fixture-roastery', alt: 'محمصة قهوة', licence: 'CC BY 4.0', author: 'Fixture Author',
      source: 'Wikimedia Commons', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Fixture.jpg',
      derivatives: [
        { kind: 'hero', width: 480, path: 'images/fixture-roastery-hero-480.jpg', ratio: '3:2' },
        { kind: 'hero', width: 1600, path: 'images/fixture-roastery-hero-1600.jpg', ratio: '3:2' },
        { kind: 'portrait', width: 480, path: 'images/fixture-roastery-portrait-480.jpg', ratio: '4:5' },
        { kind: 'portrait', width: 1200, path: 'images/fixture-roastery-portrait-1200.jpg', ratio: '4:5' }
      ]
    },
    {
      id: 'fixture-shop', alt: 'واجهة المحل', licence: 'CC BY-SA 4.0', author: 'Second Author',
      source: 'Wikimedia Commons', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Fixture2.jpg',
      derivatives: [{ kind: 'portrait', width: 768, path: 'images/fixture-shop-portrait-768.jpg', ratio: '4:5' }]
    },
    {
      id: 'fixture-espresso', alt: 'ماكينة إسبريسو', licence: 'CC BY-SA 3.0', author: 'Third Author',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/3.0/', source: 'Wikimedia Commons',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Fixture3.jpg',
      derivatives: [{ kind: 'hero', width: 1200, path: 'images/fixture-espresso-hero-1200.jpg', ratio: '3:2' }]
    }
  ]
};

test('real photography renders as responsive, credited, locally served images', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'wf-photos-'));
  const storyUx = { pages: [{ slug: 'index', sections: ['hero'] }, { slug: 'story', sections: ['story'] }, { slug: 'menu', sections: ['menu'] }] };
  renderSite({ brief, requirements: { pages: storyUx.pages }, profile, ux: storyUx, outDir, baseUrl: '/', generatedAt: '2026-12-05T00:00:00.000Z', photos: photoSet });
  const index = readFileSync(join(outDir, 'index.html'), 'utf8');
  const story = readFileSync(join(outDir, 'story.html'), 'utf8');

  assert.match(index, /<img src="assets\/photos\/images\/fixture-roastery-hero-/, 'hero photo is served from the site');
  assert.match(index, /srcset="assets\/photos\/images\/fixture-roastery-hero-480\.jpg 480w, assets\/photos\/images\/fixture-roastery-hero-1600\.jpg 1600w"/);
  assert.match(index, /sizes="\(min-width: 1100px\) 1100px, 100vw"/);
  assert.match(index, /width="1600" height="1067"/, 'intrinsic size prevents layout shift');
  assert.match(index, /fetchpriority="high"/, 'above-the-fold photo is not lazy');
  assert.match(index, /aspect-ratio:3\/2/);
  assert.match(index, /صورة: <a href="https:\/\/commons\.wikimedia\.org\/wiki\/File:Fixture\.jpg"[^>]*>Fixture Author<\/a> · CC BY 4\.0 · Wikimedia Commons/, 'attribution travels with the photo');

  assert.match(story, /fixture-shop-portrait-768/, 'the story page uses the second photo');
  const menu = readFileSync(join(outDir, 'menu.html'), 'utf8');
  assert.match(menu, /fixture-espresso-hero-1200/, 'the menu page uses the third photo');
  assert.match(menu, /rel="license noopener noreferrer">CC BY-SA 3\.0</, 'the licence deed is linked when known');
  assert.match(story, /loading="lazy"/, 'below-the-fold photo is lazy');
  assert.equal(/https?:\/\/(?!commons\.wikimedia\.org)[^"]*\.(?:jpg|png|webp)/.test(index + story), false, 'no hotlinked images');
});

test('a site with no licensed photography renders cleanly, with no empty photo frame', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'wf-nophotos-'));
  renderSite({ brief, requirements: { pages: ux.pages }, profile, ux, outDir, baseUrl: '/', generatedAt: '2026-12-05T00:00:00.000Z', photos: { images: [] } });
  const index = readFileSync(join(outDir, 'index.html'), 'utf8');
  assert.equal(index.includes('assets/photos/'), false);
  assert.equal(index.includes('photo-band'), false);
});
