import {
  addEvent, addUsage, claimTask, createApproval, getProject, getRun, listApprovals,
  listTasks, releaseTask, setTaskStatus, updateProjectLifecycle, updateRun
} from '../store/repo.js';
import { STAGE_LIFECYCLE, transitionProject } from '../domain/lifecycle.js';
import { APPROVAL_CLASS, APPROVAL_CLASS_LABEL } from '../policy/policy.js';

const RETRYABLE = new Set(['TIMEOUT', 'TRANSIENT', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND']);

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} exceeded ${ms}ms`);
      err.code = 'TIMEOUT';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function classifyFailure(err) {
  const code = err?.code || '';
  if (code === 'TIMEOUT' || RETRYABLE.has(code)) return { failureClass: 'transient_infrastructure', retryable: true };
  if (code === 'SCHEMA_INVALID') return { failureClass: 'output_schema', retryable: true };
  if (code === 'POLICY_VIOLATION') return { failureClass: 'security_policy_block', retryable: false };
  if (code === 'MISSING_DEPENDENCY') return { failureClass: 'missing_dependency', retryable: false };
  return { failureClass: 'nonrecoverable', retryable: false };
}

export class Scheduler {
  constructor({ db, artifacts, handlers, workerId = `wrk_${process.pid}`, leaseSeconds = 120, taskTimeoutMs = 240000, policy = {}, log = () => {} }) {
    this.db = db;
    this.artifacts = artifacts;
    this.handlers = handlers;
    this.workerId = workerId;
    this.leaseSeconds = leaseSeconds;
    this.taskTimeoutMs = taskTimeoutMs;
    this.policy = { autoApproveClass2: true, ...policy };
    this.log = log;
  }

  contextFor({ project, run, task }) {
    const self = this;
    const workspace = this.policy.workspaceDir;
    return {
      project,
      run,
      task,
      workspace,
      db: this.db,
      artifactsByType: (type) => self.artifacts.list({ runId: run.id, type }).map((row) => self.artifacts.readJson(row)),
      now: () => new Date().toISOString(),
      log: (message, payload = {}) => {
        addEvent(this.db, { runId: run.id, projectId: project.id, type: 'task.log', actor: task.agent_role, payload: { task: task.name, message, ...payload } });
        self.log(`[${task.name}] ${message}`);
      },
      upstream: (type) => {
        const rows = self.artifacts.list({ runId: run.id, type });
        if (!rows.length) {
          const err = new Error(`missing upstream artifact ${type} for task ${task.name}`);
          err.code = 'MISSING_DEPENDENCY';
          throw err;
        }
        return self.artifacts.readJson(rows[rows.length - 1]);
      },
      upstreamRow: (type) => {
        const rows = self.artifacts.list({ runId: run.id, type });
        return rows.length ? rows[rows.length - 1] : null;
      },
      emit: (payload) => self.artifacts.save({ projectId: project.id, runId: run.id, ...payload }),
      addUsage: (entry) => addUsage(this.db, { orgId: project.org_id, projectId: project.id, runId: run.id, ...entry })
    };
  }

  async step(runId) {
    const run = getRun(this.db, runId);
    if (!run) throw new Error(`run not found: ${runId}`);
    if (run.status !== 'running') return { done: true, reason: `run is ${run.status}` };

    const claimed = claimTask(this.db, { runId, workerId: this.workerId, leaseSeconds: this.leaseSeconds });
    if (!claimed) return this.finalize(run);

    const { task, reclaimed } = claimed;
    if (reclaimed) {
      addEvent(this.db, { runId, projectId: run.project_id, type: 'task.lease_reclaimed', actor: this.workerId, payload: { task: task.name, note: 'expired lease reclaimed; resuming from durable state' } });
    }

    const project = getProject(this.db, run.project_id);

    // Policy gate for anything above a reversible local change.
    if (task.approval_class >= APPROVAL_CLASS.EXTERNAL_REVERSIBLE) {
      const approvals = listApprovals(this.db, { runId });
      let approval = approvals.find((a) => a.action === task.name && a.status !== 'rejected');
      if (!approval) {
        const auto = task.approval_class === APPROVAL_CLASS.EXTERNAL_REVERSIBLE && this.policy.autoApproveClass2;
        approval = createApproval(this.db, {
          projectId: project.id, runId, actionClass: task.approval_class, action: task.name,
          scope: { stage: task.stage, contract: task.output_contract },
          requestedBy: task.agent_role, status: auto ? 'approved' : 'pending'
        });
        if (auto) {
          this.db.prepare('UPDATE approvals SET decided_by = ?, decided_at = ? WHERE id = ?').run('policy:auto-class2', new Date().toISOString(), approval.id);
        }
        addEvent(this.db, { runId, projectId: project.id, type: auto ? 'approval.auto_granted' : 'approval.required', actor: 'policy', payload: { task: task.name, actionClass: task.approval_class, label: APPROVAL_CLASS_LABEL[task.approval_class] } });
      }
      if (approval.status !== 'approved') {
        setTaskStatus(this.db, task.id, 'needs_approval', { leaseOwner: null, leaseExpiresAt: null });
        updateRun(this.db, runId, { status: 'needs_review' });
        addEvent(this.db, { runId, projectId: project.id, type: 'run.needs_review', actor: 'policy', payload: { task: task.name, reason: 'approval required' } });
        return { done: true, reason: 'approval required', task: task.name };
      }
    }

    const estimate = task.estimate_usd || 0;
    if (run.spent_usd + run.reserved_usd + estimate > run.budget_limit_usd) {
      releaseTask(this.db, task.id, { status: 'ready' });
      updateRun(this.db, runId, { status: 'paused_budget' });
      updateProjectLifecycle(this.db, project.id, 'paused_budget');
      addEvent(this.db, { runId, projectId: project.id, type: 'run.paused_budget', actor: 'policy', payload: { spent: run.spent_usd, reserved: run.reserved_usd, estimate, limit: run.budget_limit_usd } });
      return { done: true, reason: 'budget limit reached', task: task.name };
    }

    updateRun(this.db, runId, { reserved_usd: run.reserved_usd + estimate, current_stage: task.stage });
    addEvent(this.db, { runId, projectId: project.id, type: 'task.started', actor: this.workerId, payload: { task: task.name, attempt: task.attempts + 1, agent: task.agent_role } });

    const handler = this.handlers[task.name];
    if (!handler) {
      setTaskStatus(this.db, task.id, 'failed', { error: `no handler registered for ${task.name}`, failureClass: 'configuration' });
      updateRun(this.db, runId, { status: 'failed', reserved_usd: Math.max(0, run.reserved_usd) });
      return { done: true, reason: `missing handler ${task.name}` };
    }

    const startedAt = Date.now();
    try {
      const result = await withTimeout(handler(this.contextFor({ project, run, task })), this.taskTimeoutMs, `task ${task.name}`);
      const usage = result?.usage || [];
      const actual = usage.reduce((sum, u) => sum + (u.costUsd || 0), 0);
      for (const entry of usage) {
        addUsage(this.db, { orgId: project.org_id, projectId: project.id, runId, kind: entry.kind, units: entry.units ?? 0, costUsd: entry.costUsd ?? 0, meta: entry.meta || {} });
      }
      setTaskStatus(this.db, task.id, 'succeeded', {
        outputArtifactId: result?.outputArtifactId || null,
        leaseOwner: null, leaseExpiresAt: null, finishedAt: new Date().toISOString(), error: null
      });
      const latest = getRun(this.db, runId);
      updateRun(this.db, runId, {
        reserved_usd: Math.max(0, latest.reserved_usd - estimate),
        spent_usd: latest.spent_usd + actual,
        current_stage: task.stage
      });
      addEvent(this.db, {
        runId, projectId: project.id, type: 'task.succeeded', actor: task.agent_role,
        payload: { task: task.name, ms: Date.now() - startedAt, summary: result?.summary || '', artifactId: result?.outputArtifactId || null }
      });
      this.advanceProject(project, task);
      return { done: false, task: task.name, status: 'succeeded' };
    } catch (err) {
      const { failureClass, retryable } = classifyFailure(err);
      const attempts = task.attempts;
      const latest = getRun(this.db, runId);
      updateRun(this.db, runId, { reserved_usd: Math.max(0, latest.reserved_usd - estimate) });
      const message = String(err?.message || err).slice(0, 800);
      addEvent(this.db, {
        runId, projectId: project.id, type: 'task.failed', actor: task.agent_role,
        payload: { task: task.name, failureClass, retryable, message, details: err?.details || null }
      });
      if (retryable && attempts < task.max_attempts) {
        const backoffMs = Math.min(30000, 1000 * 2 ** attempts);
        setTaskStatus(this.db, task.id, 'retry_wait', {
          leaseOwner: null, leaseExpiresAt: null, error: message, failureClass,
          retryAfter: new Date(Date.now() + backoffMs).toISOString()
        });
        return { done: false, task: task.name, status: 'retry_wait', retryInMs: backoffMs };
      }
      setTaskStatus(this.db, task.id, 'failed', { leaseOwner: null, leaseExpiresAt: null, error: message, failureClass, finishedAt: new Date().toISOString() });
      updateRun(this.db, runId, { status: 'failed' });
      updateProjectLifecycle(this.db, project.id, 'failed');
      addEvent(this.db, { runId, projectId: project.id, type: 'run.failed', actor: 'scheduler', payload: { task: task.name, failureClass, message } });
      return { done: true, reason: 'failed', task: task.name, status: 'failed', failureClass, error: message };
    }
  }

  advanceProject(project, task) {
    const target = STAGE_LIFECYCLE[task.stage];
    if (!target) return;
    const current = getProject(this.db, project.id);
    if (!current || current.lifecycle === target) return;
    try {
      const next = transitionProject(current.lifecycle, target);
      updateProjectLifecycle(this.db, project.id, next);
    } catch (err) {
      addEvent(this.db, {
        runId: task.run_id, projectId: project.id, type: 'lifecycle.transition_rejected',
        actor: 'scheduler', payload: { from: current.lifecycle, to: target, reason: err.message }
      });
    }
  }

  finalize(run) {
    const tasks = listTasks(this.db, run.id);
    const project = getProject(this.db, run.project_id);
    const failed = tasks.filter((t) => t.status === 'failed');
    const pending = tasks.filter((t) => !['succeeded', 'skipped'].includes(t.status));
    if (!pending.length) {
      updateRun(this.db, run.id, { status: 'completed' });
      try { updateProjectLifecycle(this.db, project.id, transitionProject(getProject(this.db, project.id).lifecycle, 'completed')); } catch { updateProjectLifecycle(this.db, project.id, 'completed'); }
      addEvent(this.db, { runId: run.id, projectId: project.id, type: 'run.completed', actor: 'scheduler', payload: { tasks: tasks.length } });
      return { done: true, reason: 'completed' };
    }
    if (failed.length) {
      updateRun(this.db, run.id, { status: 'failed' });
      return { done: true, reason: 'failed', failed: failed.map((t) => t.name) };
    }
    const waiting = tasks.filter((t) => t.status === 'needs_approval');
    if (waiting.length) {
      updateRun(this.db, run.id, { status: 'needs_review' });
      return { done: true, reason: 'approval required', waiting: waiting.map((t) => t.name) };
    }
    const retrying = tasks.filter((t) => t.status === 'retry_wait');
    if (retrying.length) {
      const next = retrying.map((t) => new Date(t.retry_after || Date.now()).getTime()).sort((a, b) => a - b)[0];
      return { done: false, reason: 'retry scheduled', retryAfter: retrying[0].retry_after, retryInMs: Math.max(0, next - Date.now()) };
    }
    return { done: true, reason: 'no claimable task', pending: pending.map((t) => `${t.name}:${t.status}`) };
  }

  async drain(runId, { maxSteps = 200 } = {}) {
    const history = [];
    for (let i = 0; i < maxSteps; i += 1) {
      const result = await this.step(runId);
      history.push(result);
      if (result.done) return { history, final: result, run: getRun(this.db, runId) };
      if (result.status === 'retry_wait') {
        await new Promise((resolve) => setTimeout(resolve, Math.min(result.retryInMs || 50, 200)));
      } else if (result.retryInMs) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(result.retryInMs + 20, 5000)));
      }
    }
    return { history, final: { done: false, reason: 'max steps' }, run: getRun(this.db, runId) };
  }
}
