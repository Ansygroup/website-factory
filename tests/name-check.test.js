// A city with one letter changed passed every gate the build had: the sentence was the firm's, it
// traced to the intake, and only the spelling was wrong. This gate is the one that catches it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkNames, namesInPack } from '../services/qa/name-check.js';

const source = 'Estate Planning, Elder Law & Probate Lawyers in York, Kennebunk & Portland. Brennan & Rogers, PLLC.';
const brief = { contentPack: { brand: { name: 'Brennan & Rogers, PLLC' }, contact: { offices: [{ label: 'Kennebunk' }, { label: 'York' }] } } };

test('a town printed one letter wrong fails', () => {
  const v = checkNames('<h1>Lawyers in York, Kennenbunk & Portland</h1>', { sourceText: source, names: namesInPack(brief) });
  assert.equal(v.ok, false);
  assert.match(v.problems[0].detail, /Kennenbunk/);
});

test('the same town printed right passes', () => {
  const v = checkNames('<h1>Lawyers in York, Kennebunk & Portland</h1><p>Brennan & Rogers, PLLC</p>', { sourceText: source, names: namesInPack(brief) });
  assert.equal(v.ok, true);
});

test('a person whose name lost a word fails', () => {
  const pack = { contentPack: { ...brief.contentPack, people: [{ name: 'Mary Kathryn Brennan' }] } };
  const v = checkNames('<p>Mary Brennan</p>', { sourceText: `${source} Mary Kathryn Brennan`, names: namesInPack(pack) });
  assert.equal(v.ok, false);
  assert.match(v.problems[0].detail, /Mary Kathryn Brennan/);
});

test('menu words are not names and do not fail a page', () => {
  const pack = { contentPack: { ...brief.contentPack, highlights: { items: [{ title: 'Team' }, { title: 'About' }, { title: 'Areas' }] } } };
  const v = checkNames('<h1>Lawyers in York, Kennebunk & Portland</h1><p>Team</p>', { sourceText: source, names: namesInPack(pack) });
  assert.equal(v.ok, true);
});
