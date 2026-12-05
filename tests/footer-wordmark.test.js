// The wordmark is the business's name. Two defects came from this in the first real build: the
// footer's wordmark kept the demo practice's name, and the footer's address line printed the street
// and the business name on one line, so the page read as if the clinic were called "84 Benburb
// Street D7 Dental Clinic". Both are checked here against the real template, not a stub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fillTemplate } from '../services/templates/index.js';

const TEMPLATE = '.factory/templates/dental-clinic/index.html';
const html = existsSync(TEMPLATE) ? readFileSync(TEMPLATE, 'utf8') : '';

const brief = {
  name: 'D7 Dental Clinic | Dentist in Dublin 7',
  industry: 'dental clinic',
  contentPack: {
    brand: { name: 'D7 Dental Clinic | Dentist in Dublin 7', tagline: '' },
    hero: { headline: '', lede: '' },
    contact: { address: '84 Benburb Steet, Dublin 7', phones: ['+353015327187'], emails: ['reception@client.example'], hours: [] },
    products: [],
    photos: []
  }
};

const stripTags = (s) => s.replace(/<svg[\s\S]*?<\/svg>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('every wordmark on the page is the business name, footer included', { skip: !html && 'template not cached' }, () => {
  const out = fillTemplate(html, brief, { photos: [], logo: null, illustrative: [] }).html;
  const wordmarks = [...out.matchAll(/<a\b[^>]*class="[^"]*\bbrand\b[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => stripTags(m[1]));
  assert.ok(wordmarks.length >= 2, `expected a header and a footer wordmark, found ${wordmarks.length}`);
  for (const w of wordmarks) assert.equal(w, 'D7 Dental Clinic', `wordmark reads "${w}"`);
});

test('the footer prints street and locality on separate lines, then the contact routes', { skip: !html && 'template not cached' }, () => {
  const out = fillTemplate(html, brief, { photos: [], logo: null, illustrative: [] }).html;
  const footer = out.slice(out.indexOf('<footer'));
  const para = /<p class="small"[^>]*>([\s\S]*?)<\/p>/.exec(footer);
  assert.ok(para, 'the footer has no contact paragraph');
  const lines = para[1].split('<br>').map((l) => stripTags(l));
  assert.deepEqual(lines.slice(0, 2), ['84 Benburb Steet', 'Dublin 7']);
  assert.match(para[1], /href="tel:\+353015327187"/);
  assert.match(para[1], /href="mailto:reception@client\.example"/);
  assert.ok(!/84 Benburb Steet[^<]*D7 Dental Clinic/.test(stripTags(para[1])), 'address and name ran together');
});

test('shot without a url fails loudly instead of building something', () => {
  let code = 0;
  let out = '';
  try {
    out = execFileSync(process.execPath, ['apps/cli/factory.js', 'shot'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    code = error.status;
    out = String(error.stdout || '');
  }
  assert.equal(code, 2);
  assert.match(out, /shot needs --url/);
});
