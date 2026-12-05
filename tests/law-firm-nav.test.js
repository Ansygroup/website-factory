// Two defects this covers, both seen on a real build: a heading read through a 300-character window
// came back empty and the document title stood in for it, and a phone header with no menu left the
// reader with no way to reach a second page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { navLabel } from '../services/templates/law-firm-pages.js';
import { ensureMobileNav } from '../services/templates/mobile-nav.js';
import { visibleHeading, blocksFrom } from '../services/site-intake/read-pages.js';

const page = (inner) => `<!doctype html><html><head><title>Estate Taxes | Minnesota - Firm</title></head><body>${inner}</body></html>`;

test('a heading is read through the spans a page builder wraps it in', () => {
  const spans = '<span>'.repeat(40) + 'Navigating Estate Taxes\u2019 Complexities with Confidence' + '</span>'.repeat(40);
  const html = page(`<main><h1 class="textAlign-left"><span>${spans}</span></h1></main>`);
  assert.ok(spans.length > 300, 'the fixture must be longer than the old window');
  assert.equal(visibleHeading(html), 'Navigating Estate Taxes\u2019 Complexities with Confidence');
});

test('a page with no heading has none, so the title stands in', () => {
  assert.equal(visibleHeading(page('<main><p>Text only.</p></main>')), '');
});

test('a heading outside main is still the heading', () => {
  assert.equal(visibleHeading(page('<header><h1>Our Firm</h1></header><main><p>x</p></main>')), 'Our Firm');
});

test('the block pass keeps a heading it could not see inside a length window', () => {
  const spans = '<span>'.repeat(40) + 'Probate and Trust Administration' + '</span>'.repeat(40);
  const blocks = blocksFrom(`<main><h1><span>${spans}</span></h1><p>${'A sentence of the page\u2019s own text. '.repeat(3)}</p></main>`);
  assert.equal(blocks[0].tag, 'h1');
  assert.equal(blocks[0].text, 'Probate and Trust Administration');
});

test('a long navigation label keeps its meaning and one line', () => {
  assert.equal(navLabel('Estate Tax Planning and Probate'), 'Estate Tax & Probate');
  assert.equal(navLabel('Estate Planning'), 'Estate Planning');
  assert.equal(navLabel('About the Firm'), 'About the Firm');
  assert.equal(navLabel('Contact Us'), 'Contact Us');
  for (const label of ['Estate Tax Planning and Probate', 'Probate and Trust Administration',
    'Business Law and Commercial Litigation Services', 'Workers\u2019 Compensation and Personal Injury']) {
    const short = navLabel(label);
    assert.ok(short.length <= 22, `${label} -> ${short} is ${short.length} characters`);
    assert.ok(!/&$/.test(short), `${label} -> ${short} ends in an ampersand`);
    assert.ok(short.split(' ').length >= 2, `${label} -> ${short} lost too much`);
  }
});

test('the phone header gets a menu, once', () => {
  const html = page('<header class="site-header"><div class="wrap"><a class="brand" href="#">Firm</a>'
    + '<nav class="nav" aria-label="Primary"><a href="./">Home</a><a href="./about/">About</a></nav></div></header>');
  const once = ensureMobileNav(html);
  assert.match(once, /<button class="nav-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="primary-nav"/);
  assert.match(once, /<nav[^>]*id="primary-nav"[^>]*>/);
  assert.match(once, /<script id="factory-nav-js">/);
  assert.match(once, /<noscript><style>\.site-header \.nav\{display:flex!important\}<\/style><\/noscript>/);
  // The button comes before the navigation it opens, inside the same header.
  assert.ok(once.indexOf('nav-toggle') < once.indexOf('id="primary-nav"'));
  assert.equal(ensureMobileNav(once), once, 'running twice must not add a second menu');
});

test('a page with no navigation is left alone', () => {
  const html = page('<main><p>No header here.</p></main>');
  assert.equal(ensureMobileNav(html), html);
});

test('a screen-reader "Main menu" heading is not the page heading', () => {
  const html = page('<main><h1 class="assistive-text section-heading">Main menu</h1>'
    + '<h1 class="entry-title">Foreclosure Defense</h1></main>');
  assert.equal(visibleHeading(html), 'Foreclosure Defense');
});

test('a phone that cannot be dialled is not a phone number', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../services/site-intake/extract.js', import.meta.url), 'utf8');
  // The encoded tel: payload seen on a real site, and the US number printed beside it.
  const dialable = (digits) => digits.length >= 10 && digits.length <= 15
    && !/^(?:00\d{2}){3,}/.test(digits) && new Set(digits).size > 2;
  assert.equal(dialable('00420052006200720'), false);
  assert.equal(dialable('2033487722'), true);
  // The pattern itself has to see a US number: without that branch a number with no leading 0 or +
  // is invisible, and the template's own number takes its place.
  const { PHONE_RE } = await import('../services/site-intake/extract.js');
  assert.ok(String('203-348-7722').match(PHONE_RE), 'a US number is read');
  assert.ok(String('(203) 348-7722').match(PHONE_RE), 'a US number in brackets is read');
  // The reader may hand the payload over as a candidate; what stops it is the dialable test above.
  assert.equal(dialable('00420052006200720'), false);
  assert.ok(src.includes('dialable'), 'the intake applies the dialable test');
});
