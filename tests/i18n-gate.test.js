import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { shellLanguageCheck, phoneDirectionCheck, provenanceLeak } from '../agents/functional-qa.js';

// The failure this gate exists for: an English business rendered inside an Arabic RTL shell.
const ARABIC_SHELL_ENGLISH_PAGE = `<!doctype html>
<html lang="ar" dir="rtl">
<head><title>Sample Roastery</title></head>
<body>
<a class="skip pack-skip" href="#main">تجاوز إلى المحتوى</a>
<nav><a href="#">الرئيسية</a><a href="#menu">القائمة</a></nav>
<header><h1>Roasted in small batches, in Cairo</h1>
<p>Specialty coffee roasted every week for people who care where it comes from.</p>
<ul><li><span>Phone</span><span>201035295888+</span></li></ul>
</header></body></html>`;

const ENGLISH_PAGE_FIXED = `<!doctype html>
<html lang="en" dir="ltr">
<head><title>Sample Roastery</title></head>
<body>
<a class="skip pack-skip" href="#main">Skip to content</a>
<nav><a href="#">Home</a><a href="#menu">Menu</a></nav>
<header><h1>Roasted in small batches, in Cairo</h1>
<p>Specialty coffee roasted every week for people who care where it comes from.</p>
<ul><li><span>Phone</span><span><a href="tel:+201035295888" dir="ltr"><bdi dir="ltr">+201035295888</bdi></a></span></li></ul>
</header></body></html>`;

const ARABIC_PAGE = `<!doctype html>
<html lang="ar" dir="rtl"><head><title>محمصة</title></head><body>
<h1>قهوة محمصة على دفعات صغيرة</h1>
<p>نحمص القهوة كل أسبوع لمن يهتم بمصدرها. القاهرة، مصر. للتواصل اتصل بنا في أي وقت.</p>
<a href="tel:+201035295888" dir="ltr"><bdi dir="ltr">+201035295888</bdi></a>
</body></html>`;

test('shell language gate fails an Arabic shell around English text', () => {
  const result = shellLanguageCheck(ARABIC_SHELL_ENGLISH_PAGE);
  assert.equal(result.ok, false);
  assert.equal(result.detected, 'en');
  assert.equal(result.lang, 'ar');
});

test('shell language gate passes a page whose shell matches its text', () => {
  assert.equal(shellLanguageCheck(ENGLISH_PAGE_FIXED).ok, true);
  assert.equal(shellLanguageCheck(ARABIC_PAGE).ok, true);
});

test('phone gate fails a reversed number and a phone with no tel: link', () => {
  const reversed = phoneDirectionCheck(ARABIC_SHELL_ENGLISH_PAGE);
  assert.equal(reversed.ok, false);
  assert.ok(reversed.reversed.length > 0);
  const noTel = phoneDirectionCheck('<html><body><p>Call +201035295888 any time</p></body></html>');
  assert.equal(noTel.ok, false);
});

test('phone gate passes a dialable number on both directions', () => {
  assert.equal(phoneDirectionCheck(ENGLISH_PAGE_FIXED).ok, true);
  assert.equal(phoneDirectionCheck(ARABIC_PAGE).ok, true);
});

// The gate has to bite on the build that shipped the defect, not only on a hand-written sample.
test('the shipped demo build passes the shell and phone gates', () => {
  // This used to assert the artifact on disk still carried the defect, which only ever proved the
  // artifact was stale once we fixed it. The defect itself is covered by the reversed samples above;
  // what this keeps is a regression check on the build we actually ship.
  const path = 'dist/demo/index.html';
  if (!existsSync(path)) return;
  const html = readFileSync(path, 'utf8');
  assert.equal(shellLanguageCheck(html).ok, true, 'the shipped build must not mix an Arabic shell with English content');
  assert.equal(phoneDirectionCheck(html).ok, true, 'the shipped build must render phone numbers in reading order');
});

// Provenance is ours, not the client's: a caption naming where a photograph came from must never
// reach a client-facing page, and the gate has to fail the build that shipped one.
test('provenance gate fails a page that shows where our images came from', () => {
  const leaky = '<html><body><figure><img src="a.jpg" alt=""><figcaption>Photo: the business\'s own, from their current site</figcaption></figure></body></html>';
  assert.equal(provenanceLeak(leaky).ok, false);
  const manifestLeak = '<html><body><p>Per-image provenance is in assets/photos/manifest.json</p></body></html>';
  assert.equal(provenanceLeak(manifestLeak).ok, false);
  const clean = '<html><body><figure><img src="a.jpg" alt="Coffee cherries in a basket"></figure></body></html>';
  assert.equal(provenanceLeak(clean).ok, true);
});

// A stock credit is a licence obligation, not our bookkeeping: CC BY attribution must keep passing.
test('provenance gate allows required licence attribution', () => {
  const stock = '<html><body><p>Photo: Jane Doe · CC BY 4.0 · Wikimedia Commons</p></body></html>';
  assert.equal(provenanceLeak(stock).ok, true);
});
