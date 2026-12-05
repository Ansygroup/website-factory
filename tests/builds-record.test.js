// A record that cannot fail is decoration. This proves the rebuild record reports a shipped page that
// breaks a rule, and names the file and the rule, not just a count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildRecord } from '../services/builds/record.js';

const page = ({ h1, tel = '+12033487722', noindex = true }) => `<!doctype html><html><head>
<meta charset="utf-8">${noindex ? '<meta name="robots" content="noindex, nofollow">' : ''}<title>Example Firm, LLC</title></head>
<body><aside data-factory-concept="concept">Concept rebuild. <a href="https://example-firm.com/">See the original</a></aside>
<h1>${h1}</h1><a href="tel:${tel}">call</a></body></html>`;

test('a clean build records its original, its pages and a passing gate', () => {
  const dir = mkdtempSync(join(tmpdir(), 'build-'));
  try {
    writeFileSync(join(dir, 'index.html'), page({ h1: 'Real Estate Closings and Foreclosure Defense' }));
    writeFileSync(join(dir, 'contact.html'), page({ h1: 'Talk to the firm' }));
    const record = buildRecord(dir, { slug: 'abc123-example', rebuildBase: 'https://example.test' });
    assert.equal(record.pages.count, 2);
    assert.equal(record.pages.files[0], 'index.html');
    assert.equal(record.originalUrl, 'https://example-firm.com/');
    assert.equal(record.business, 'Example Firm, LLC');
    assert.equal(record.rebuildUrl, 'https://example.test/abc123-example/');
    assert.equal(record.gate.ok, true);
    assert.equal(record.gate.pagesChecked, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a page headed by its navigation fails the gate, and the record names the file and the rule', () => {
  const dir = mkdtempSync(join(tmpdir(), 'build-'));
  try {
    writeFileSync(join(dir, 'index.html'), page({ h1: 'Real Estate Closings and Foreclosure Defense' }));
    writeFileSync(join(dir, 'attorneys.html'), page({ h1: 'Main menu' }));
    const record = buildRecord(dir, { slug: 'abc123-example' });
    assert.equal(record.gate.ok, false);
    assert.equal(record.gate.failed.length, 1);
    assert.equal(record.gate.failed[0].file, 'attorneys.html');
    assert.deepEqual(record.gate.failed[0].ids, ['page.heading']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('an undiallable number and an indexable page both fail', () => {
  const dir = mkdtempSync(join(tmpdir(), 'build-'));
  try {
    writeFileSync(join(dir, 'index.html'), page({ h1: 'Real Estate Closings', tel: '00420052006200720', noindex: false }));
    const record = buildRecord(dir, { slug: 'abc123-example' });
    assert.equal(record.gate.ok, false);
    const ids = record.gate.failed[0].ids;
    assert.ok(ids.includes('page.phone_dialable'), ids.join(','));
    assert.ok(ids.includes('page.noindex'), ids.join(','));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
