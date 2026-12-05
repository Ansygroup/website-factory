import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openMigrated } from '../packages/store/db.js';
import * as repo from '../packages/store/repo.js';
import { createArtifactStore } from '../packages/artifacts/store.js';
import { Scheduler } from '../packages/engine/scheduler.js';

function harness() {
  const db = openMigrated(':memory:');
  const root = mkdtempSync(join(tmpdir(), 'wf-artifacts-'));
  const artifacts = createArtifactStore({ db, root });
  const org = repo.createOrg(db, 'Test Org');
  const project = repo.createProject(db, { orgId: org.id, name: 'Fixture', brief: '{}', goals: ['g'] });
  return { db, artifacts, project, org };
}

function makeRun(ctx, tasks, budget = 5) {
  const run = repo.createRun(ctx.db, { projectId: ctx.project.id, budgetLimitUsd: budget });
  repo.updateRun(ctx.db, run.id, { status: 'running' });
  for (const task of tasks) repo.createTask(ctx.db, { runId: run.id, stage: task.name, agentRole: task.name, outputContract: 'test.report.v1', status: 'queued', ...task });
  return repo.getRun(ctx.db, run.id);
}

const emit = (ctx) => async (c) => {
  const artifact = c.emit({ type: 'test.report.v1', content: { suite: c.task.name, checks: [], status: 'pass' }, provenance: { agent: c.task.name } });
  return { outputArtifactId: artifact.id, summary: 'ok', usage: [{ kind: 'compute', units: 1, costUsd: 0.01 }] };
};

test('a run drains its DAG in dependency order and completes', async () => {
  const ctx = harness();
  const run = makeRun(ctx, [
    { name: 'first', dependsOn: [], estimateUsd: 0.01 },
    { name: 'second', dependsOn: ['first'], estimateUsd: 0.01 }
  ]);
  const scheduler = new Scheduler({ db: ctx.db, artifacts: ctx.artifacts, handlers: { first: emit(ctx), second: emit(ctx) } });
  const result = await scheduler.drain(run.id);
  assert.equal(result.final.reason, 'completed');
  const tasks = repo.listTasks(ctx.db, run.id);
  assert.deepEqual(tasks.map((t) => t.status), ['succeeded', 'succeeded']);
  assert.equal(repo.getProject(ctx.db, ctx.project.id).lifecycle, 'completed');
  assert.equal(repo.getRun(ctx.db, run.id).spent_usd, 0.02);
});

test('an expired lease is reclaimed and the run resumes instead of restarting', async () => {
  const ctx = harness();
  const run = makeRun(ctx, [
    { name: 'first', dependsOn: [], estimateUsd: 0.01 },
    { name: 'second', dependsOn: ['first'], estimateUsd: 0.01 }
  ]);
  const scheduler = new Scheduler({ db: ctx.db, artifacts: ctx.artifacts, handlers: { first: emit(ctx), second: emit(ctx) } });
  await scheduler.step(run.id);
  // Simulate a worker that died mid-task: the task is 'running' with an expired lease.
  const second = repo.getTaskByName(ctx.db, run.id, 'second');
  repo.setTaskStatus(ctx.db, second.id, 'running', { leaseOwner: 'dead-worker', leaseExpiresAt: '2000-01-01T00:00:00.000Z' });
  const resumed = await scheduler.drain(run.id);
  assert.equal(resumed.final.reason, 'completed');
  const events = repo.listEvents(ctx.db, { runId: run.id }).map((e) => e.type);
  assert.ok(events.includes('task.lease_reclaimed'), 'reclaim recorded');
  assert.equal(repo.listTasks(ctx.db, run.id).every((t) => t.status === 'succeeded'), true);
});

test('the budget gate pauses the run instead of overspending', async () => {
  const ctx = harness();
  const run = makeRun(ctx, [{ name: 'expensive', dependsOn: [], estimateUsd: 4 }], 1);
  const scheduler = new Scheduler({ db: ctx.db, artifacts: ctx.artifacts, handlers: { expensive: emit(ctx) } });
  const result = await scheduler.step(run.id);
  assert.equal(result.reason, 'budget limit reached');
  assert.equal(repo.getRun(ctx.db, run.id).status, 'paused_budget');
  assert.equal(repo.getTaskByName(ctx.db, run.id, 'expensive').status, 'ready');
});

test('a retryable failure retries then fails the run with a classified reason', async () => {
  const ctx = harness();
  const run = makeRun(ctx, [{ name: 'flaky', dependsOn: [], estimateUsd: 0.01, maxAttempts: 1 }]);
  const scheduler = new Scheduler({ db: ctx.db, artifacts: ctx.artifacts, handlers: { flaky: async () => { const err = new Error('timeout'); err.code = 'TIMEOUT'; throw err; } } });
  const result = await scheduler.drain(run.id);
  assert.equal(result.final.reason, 'failed');
  const task = repo.getTaskByName(ctx.db, run.id, 'flaky');
  assert.equal(task.status, 'failed');
  assert.equal(task.failure_class, 'transient_infrastructure');
  assert.equal(repo.getProject(ctx.db, ctx.project.id).lifecycle, 'failed');
});

test('class 2 actions are auto-approved and recorded; class 3 stops for a person', async () => {
  const ctx = harness();
  const run = makeRun(ctx, [
    { name: 'preview', dependsOn: [], estimateUsd: 0.01, approvalClass: 2 },
    { name: 'production', dependsOn: ['preview'], estimateUsd: 0.01, approvalClass: 3 }
  ]);
  const scheduler = new Scheduler({ db: ctx.db, artifacts: ctx.artifacts, handlers: { preview: emit(ctx), production: emit(ctx) }, policy: { autoApproveClass2: true } });
  const result = await scheduler.drain(run.id);
  assert.equal(result.final.reason, 'approval required');
  const approvals = repo.listApprovals(ctx.db, { runId: run.id });
  assert.equal(approvals.find((a) => a.action === 'preview').status, 'approved');
  assert.equal(approvals.find((a) => a.action === 'production').status, 'pending');
  assert.equal(repo.getRun(ctx.db, run.id).status, 'needs_review');
});

test('artifact ids are content addressed and stable', () => {
  const ctx = harness();
  const a = ctx.artifacts.save({ projectId: ctx.project.id, type: 'test.report.v1', content: { a: 1 } });
  const b = ctx.artifacts.save({ projectId: ctx.project.id, type: 'test.report.v1', content: { a: 1 } });
  const c = ctx.artifacts.save({ projectId: ctx.project.id, type: 'test.report.v1', content: { a: 2 } });
  assert.equal(a.sha256, b.sha256);
  assert.notEqual(a.sha256, c.sha256);
  assert.notEqual(a.id, b.id);
});
