import test from 'node:test';
import assert from 'node:assert/strict';
import { transitionProject, transitionTask, EXCEPTIONAL_STATES } from '../packages/domain/lifecycle.js';
import { assertAcyclic, TASK_GRAPH } from '../packages/engine/graph.js';
import { validate } from '../packages/contracts/validate.js';
import { requirementsSpec } from '../packages/contracts/schemas.js';

test('project lifecycle walks forward and refuses illegal jumps', () => {
  assert.equal(transitionProject('draft', 'intake_ready'), 'intake_ready');
  assert.equal(transitionProject('validating', 'repairing'), 'repairing');
  assert.throws(() => transitionProject('draft', 'deployed'), /invalid project lifecycle transition/);
  assert.throws(() => transitionProject('completed', 'building'), /invalid/);
});

test('exceptional states are reachable from anywhere', () => {
  for (const state of EXCEPTIONAL_STATES) {
    assert.equal(transitionProject('building', state), state);
  }
});

test('task state machine rejects skipping a lease', () => {
  assert.equal(transitionTask('queued', 'running'), 'running');
  assert.equal(transitionTask('running', 'retry_wait'), 'retry_wait');
  assert.throws(() => transitionTask('succeeded', 'running'), /invalid task transition/);
});

test('task graph is acyclic and every dependency exists', () => {
  assert.equal(assertAcyclic(TASK_GRAPH), true);
  assert.throws(() => assertAcyclic([{ name: 'a', dependsOn: ['b'] }, { name: 'b', dependsOn: ['a'] }]), /cycle/);
});

test('requirements contract rejects unknown fields and short summaries', () => {
  const good = {
    summary: 'A short but sufficient summary of the work.',
    pages: [{ slug: 'index', title: 'Home', purpose: 'Explain the offer' }],
    goals: ['clarity'],
    assumptions: [],
    openQuestions: []
  };
  assert.deepEqual(validate(requirementsSpec, good), []);
  const withExtra = { ...good, extra: true };
  assert.match(validate(requirementsSpec, withExtra)[0], /unexpected property/);
  const tooShort = { ...good, summary: 'short' };
  assert.match(validate(requirementsSpec, tooShort)[0], /shorter than/);
});
