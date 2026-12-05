import test from 'node:test';
import assert from 'node:assert/strict';
import { MODE_CHECKS, MODE_NAMES, assertNoDoubleCoverage, modeReport } from '../packages/quality/impeccable.js';

test('no check is run twice under two mode names', () => {
  assert.equal(assertNoDoubleCoverage(), new Set(Object.values(MODE_CHECKS).flat()).size);
  const seen = new Map();
  for (const [mode, ids] of Object.entries(MODE_CHECKS)) {
    for (const id of ids) {
      assert.equal(seen.has(id), false, `${id} appears in ${seen.get(id)} and ${mode}`);
      seen.set(id, mode);
    }
  }
});

test('every mode claims at least one real check, and a duplicate claim throws', () => {
  for (const mode of MODE_NAMES) assert.ok(MODE_CHECKS[mode].length > 0, `${mode} has no checks`);
  assert.throws(() => assertNoDoubleCoverage({ audit: ['a11y.skip_link'], critique: ['a11y.skip_link'] }), /claimed by both/);
});

test('the mode report says which modes the run covered, and which failed', () => {
  const checks = [
    { id: 'a11y.skip_link[index.html]', status: 'pass' },
    { id: 'a11y.focus_visible', status: 'fail' },
    { id: 'type.ratio', status: 'pass' },
    { id: 'some.unmapped.check', status: 'fail' }
  ];
  const report = modeReport(checks);
  assert.deepEqual(report.coveredModes.sort(), ['audit', 'typeset']);
  assert.ok(report.uncoveredModes.includes('animate'));
  assert.deepEqual(report.modes.audit.failing, ['a11y.focus_visible']);
  assert.equal(report.modes.audit.checks, 2, 'page-suffixed checks count towards their mode');
  assert.deepEqual(report.failingModes, ['audit']);
  assert.equal(report.modes.critique.covered, false, 'an unmapped check does not make a mode covered');
});
