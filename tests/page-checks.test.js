// The gate that measured one page of seven. These cases are the three defects a real build shipped
// while every content gate passed: a navigation heading, an encoded tel: payload, and a page that was
// never marked noindex.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPage } from '../services/qa/page-checks.js';

const page = ({ head = '', body = '' }) => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const NOINDEX = '<meta name="robots" content="noindex, nofollow">';

test('a page headed by the menu fails, the way six inner pages did', () => {
  const v = checkPage(page({ head: NOINDEX, body: '<main><h1 class="assistive-text">Main menu</h1></main>' }), { file: 'probate.html' });
  assert.equal(v.ok, false);
  assert.deepEqual(v.problems.map((p) => p.id), ['page.heading']);
});

test('an undiallable tel: payload fails', () => {
  const v = checkPage(page({ head: NOINDEX, body: '<main><h1>Probate</h1><a href="tel:00420052006200720">x</a></main>' }), { file: 'probate.html', phoneDigits: '2033487722' });
  assert.equal(v.ok, false);
  assert.ok(v.problems.some((p) => p.id === 'page.phone_dialable'));
});

test("the template's number instead of the practice's fails", () => {
  const v = checkPage(page({ head: NOINDEX, body: '<main><h1>Probate</h1><a href="tel:+441612407788">x</a></main>' }), { file: 'probate.html', phoneDigits: '2033487722' });
  assert.equal(v.ok, false);
  assert.deepEqual(v.problems.map((p) => p.id), ['page.phone_matches']);
});

test('a page that can be indexed fails', () => {
  const v = checkPage(page({ body: '<main><h1>Probate</h1><a href="tel:+12033487722">x</a></main>' }), { file: 'probate.html', phoneDigits: '2033487722' });
  assert.deepEqual(v.problems.map((p) => p.id), ['page.noindex']);
});

test('a page that is right passes', () => {
  const v = checkPage(page({ head: NOINDEX, body: '<main><h1>Probate</h1><a href="tel:+12033487722">(203) 348-7722</a></main>' }), { file: 'probate.html', phoneDigits: '2033487722' });
  assert.equal(v.ok, true);
  assert.equal(v.heading, 'Probate');
});
