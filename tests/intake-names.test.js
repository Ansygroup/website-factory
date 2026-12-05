// A firm's own name, its own offices, and its own list of services. Each of these was wrong on a real
// build while every gate passed: the title stood in for the name, the menu stood in for the services,
// and four of five attorneys were lost to a full stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { briefFromFacts } from '../services/site-intake/extract.js';

const intake = (facts) => ({ facts, gaps: [] });
const html = (title, body = '') => `<html><head><title>${title}</title></head><body>${body}</body></html>`;

test('the name the site states beats the title it wrote for search engines', () => {
  const brief = briefFromFacts(intake({ name: { value: 'Brennan & Rogers, PLLC' } }),
    { html: html('Estate Planning & Elder Law Attorneys in Maine | Brennan & Rogers') });
  assert.equal(brief.name, 'Brennan & Rogers, PLLC');
});

test('a theme placeholder still loses to the title that names the practice', () => {
  const brief = briefFromFacts(intake({ name: { value: 'First Design' } }),
    { html: html('Trusts and Estates Administration | Minnesota - Law Offices of Donald W. Anderson PLLC') });
  assert.match(brief.name, /Law Offices of Donald W\. Anderson/);
});

test('an explicit name passed by the caller wins', () => {
  const brief = briefFromFacts(intake({ name: { value: 'Brennan & Rogers, PLLC' } }),
    { name: 'Brennan Rogers', html: html('Attorneys in Maine | Brennan & Rogers') });
  assert.equal(brief.name, 'Brennan Rogers');
});
