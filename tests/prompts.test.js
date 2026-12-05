// The prompt library is grounded: every file names the 21st.dev components it came from, says when it
// applies and what it prevents, and the loader reports a broken file instead of dropping it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPrompts, promptFor, renderPrompt, promptCoverage } from '../services/prompts/index.js';

const ROOT = process.cwd();

test('every prompt file parses and is grounded in a 21st.dev source', () => {
  const { prompts, problems } = loadPrompts(ROOT);
  assert.deepEqual(problems, []);
  assert.ok(prompts.length >= 5, `expected at least 5 prompts, found ${prompts.length}`);
  for (const p of prompts) {
    assert.ok(p.sources.some((s) => s.startsWith('https://21st.dev/')), `${p.file}: no 21st.dev source`);
    assert.ok(p.when.length > 20, `${p.file}: "when" is too thin to decide anything`);
    assert.ok(p.prevents.length > 20, `${p.file}: "prevents" is too thin to decide anything`);
    assert.ok(p.components.length >= 1, `${p.file}: no component named`);
  }
});

test('the section types the factory builds all have a prompt', () => {
  const coverage = promptCoverage(ROOT, ['hero', 'pricing', 'testimonials', 'booking-form', 'navigation']);
  assert.deepEqual(coverage.missing, []);
  assert.equal(coverage.covered.length, 5);
});

test('a prompt never ships with a placeholder silently blanked', () => {
  const hero = promptFor(ROOT, 'hero');
  const rendered = renderPrompt(hero, { business: 'D7 Dental Clinic' });
  assert.match(rendered, /D7 Dental Clinic/);
  assert.match(rendered, /\{\{headline\}\}/, 'an unfilled placeholder was blanked instead of left visible');
});

test('a section with no prompt is reported, not invented', () => {
  const coverage = promptCoverage(ROOT, ['hero', 'spa-menu']);
  assert.deepEqual(coverage.missing, ['spa-menu']);
  assert.equal(promptFor(ROOT, 'spa-menu'), null);
});
