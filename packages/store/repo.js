import { randomUUID } from 'node:crypto';
import { nowIso, json, parseJson, tx } from './db.js';

const id = (prefix) => `${prefix}_${randomUUID().replace(/-/g, '')}`;

/* ---------------------------------- identity --------------------------------- */

export function createOrg(db, name) {
  const row = { id: id('org'), name, created_at: nowIso() };
  db.prepare('INSERT INTO orgs (id, name, created_at) VALUES (?, ?, ?)').run(row.id, row.name, row.created_at);
  return row;
}

export function createUser(db, { orgId, email, role = 'owner' }) {
  const row = { id: id('usr'), org_id: orgId, email, role, created_at: nowIso() };
  db.prepare('INSERT INTO users (id, org_id, email, role, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(row.id, row.org_id, row.email, row.role, row.created_at);
  return row;
}

export function createApiKey(db, { userId, keyHash, scopes = ['project:read', 'project:write', 'run:write'] }) {
  const row = { id: id('key'), user_id: userId, key_hash: keyHash, scopes: json(scopes), created_at: nowIso(), revoked_at: null };
  db.prepare('INSERT INTO api_keys (id, user_id, key_hash, scopes, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(row.id, row.user_id, row.key_hash, row.scopes, row.created_at, row.revoked_at);
  return row;
}

export function findApiKey(db, keyHash) {
  const row = db.prepare(`
    SELECT k.*, u.org_id, u.role, u.email
    FROM api_keys k JOIN users u ON u.id = k.user_id
    WHERE k.key_hash = ? AND k.revoked_at IS NULL`).get(keyHash);
  if (!row) return null;
  return { ...row, scopes: parseJson(row.scopes, []) };
}

export function getOrg(db, orgId) {
  return db.prepare('SELECT * FROM orgs WHERE id = ?').get(orgId) || null;
}

/* ---------------------------------- projects --------------------------------- */

export function createProject(db, { orgId, clientId = null, name, brief, businessUrl = null, goals = [], constraints = {}, lifecycle = 'draft' }) {
  const ts = nowIso();
  const row = {
    id: id('prj'), org_id: orgId, client_id: clientId, name, brief,
    business_url: businessUrl, goals: json(goals), constraints: json(constraints),
    lifecycle, created_at: ts, updated_at: ts
  };
  db.prepare(`INSERT INTO projects (id, org_id, client_id, name, brief, business_url, goals, constraints, lifecycle, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.org_id, row.client_id, row.name, row.brief, row.business_url, row.goals, row.constraints, row.lifecycle, row.created_at, row.updated_at);
  return getProject(db, row.id);
}

function hydrateProject(row) {
  if (!row) return null;
  return { ...row, goals: parseJson(row.goals, []), constraints: parseJson(row.constraints, {}) };
}

export function getProject(db, projectId) {
  return hydrateProject(db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId));
}

export function listProjects(db, orgId) {
  return db.prepare('SELECT * FROM projects WHERE org_id = ? ORDER BY created_at DESC').all(orgId).map(hydrateProject);
}

export function updateProjectLifecycle(db, projectId, lifecycle) {
  db.prepare('UPDATE projects SET lifecycle = ?, updated_at = ? WHERE id = ?').run(lifecycle, nowIso(), projectId);
  return getProject(db, projectId);
}

export function updateProjectConstraints(db, projectId, constraints) {
  db.prepare('UPDATE projects SET constraints = ?, updated_at = ? WHERE id = ?').run(json(constraints), nowIso(), projectId);
  return getProject(db, projectId);
}

export function addReference(db, { projectId, url, accessState = 'unverified' }) {
  const row = { id: id('ref'), project_id: projectId, url, access_state: accessState, created_at: nowIso() };
  db.prepare('INSERT INTO reference_sites (id, project_id, url, access_state, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(row.id, row.project_id, row.url, row.access_state, row.created_at);
  return row;
}

export function recordReferenceFetch(db, { id: refId, status, contentHash }) {
  db.prepare('UPDATE reference_sites SET access_state = ?, fetched_at = ?, content_hash = ?, http_status = ? WHERE id = ?')
    .run('fetched', nowIso(), contentHash, status, refId);
}

export function listReferences(db, projectId) {
  return db.prepare('SELECT * FROM reference_sites WHERE project_id = ? ORDER BY created_at ASC').all(projectId);
}

/* ------------------------------------ runs ----------------------------------- */

export function createRun(db, { projectId, budgetLimitUsd = 5, idempotencyKey = null, policyProfile = 'supervised', status = 'queued', stage = null }) {
  const ts = nowIso();
  const row = {
    id: id('run'), project_id: projectId, status, current_stage: stage,
    budget_limit_usd: budgetLimitUsd, spent_usd: 0, reserved_usd: 0,
    idempotency_key: idempotencyKey, policy_profile: policyProfile, created_at: ts, updated_at: ts
  };
  db.prepare(`INSERT INTO runs (id, project_id, status, current_stage, budget_limit_usd, spent_usd, reserved_usd, idempotency_key, policy_profile, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.project_id, row.status, row.current_stage, row.budget_limit_usd, row.spent_usd, row.reserved_usd, row.idempotency_key, row.policy_profile, row.created_at, row.updated_at);
  return getRun(db, row.id);
}

export function getRun(db, runId) {
  return db.prepare('SELECT * FROM runs WHERE id = ?').get(runId) || null;
}

export function findRunByIdempotency(db, projectId, key) {
  return db.prepare('SELECT * FROM runs WHERE project_id = ? AND idempotency_key = ?').get(projectId, key) || null;
}

export function listRuns(db, { orgId = null, projectId = null } = {}) {
  if (projectId) return db.prepare('SELECT * FROM runs WHERE project_id = ? ORDER BY created_at DESC').all(projectId);
  return db.prepare(`SELECT r.* FROM runs r JOIN projects p ON p.id = r.project_id WHERE p.org_id = ? ORDER BY r.created_at DESC`).all(orgId);
}

export function updateRun(db, runId, patch) {
  const allowed = ['status', 'current_stage', 'budget_limit_usd', 'spent_usd', 'reserved_usd', 'policy_profile'];
  const keys = Object.keys(patch).filter((k) => allowed.includes(k));
  if (!keys.length) return getRun(db, runId);
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  db.prepare(`UPDATE runs SET ${sets}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => patch[k]), nowIso(), runId);
  return getRun(db, runId);
}

/* ------------------------------------ tasks ---------------------------------- */

export function createTask(db, task) {
  const ts = nowIso();
  const row = {
    id: id('tsk'), run_id: task.runId, name: task.name, stage: task.stage, agent_role: task.agentRole,
    status: task.status || 'queued', attempts: 0, max_attempts: task.maxAttempts ?? 2,
    depends_on: json(task.dependsOn || []), output_contract: task.outputContract,
    acceptance: json(task.acceptance || []), approval_class: task.approvalClass ?? 1,
    estimate_usd: task.estimateUsd ?? 0, capabilities: json(task.capabilities || []),
    lease_owner: null, lease_expires_at: null, retry_after: null, output_artifact_id: null,
    error: null, failure_class: null, started_at: null, finished_at: null, created_at: ts, updated_at: ts
  };
  db.prepare(`INSERT INTO tasks (id, run_id, name, stage, agent_role, status, attempts, max_attempts, depends_on, output_contract,
              acceptance, approval_class, estimate_usd, capabilities, lease_owner, lease_expires_at, retry_after, output_artifact_id,
              error, failure_class, started_at, finished_at, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.run_id, row.name, row.stage, row.agent_role, row.status, row.attempts, row.max_attempts, row.depends_on,
      row.output_contract, row.acceptance, row.approval_class, row.estimate_usd, row.capabilities, row.lease_owner,
      row.lease_expires_at, row.retry_after, row.output_artifact_id, row.error, row.failure_class, row.started_at,
      row.finished_at, row.created_at, row.updated_at);
  return getTask(db, row.id);
}

function hydrateTask(row) {
  if (!row) return null;
  return { ...row, depends_on: parseJson(row.depends_on, []), acceptance: parseJson(row.acceptance, []), capabilities: parseJson(row.capabilities, []) };
}

export function getTask(db, taskId) {
  return hydrateTask(db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId));
}

export function getTaskByName(db, runId, name) {
  return hydrateTask(db.prepare('SELECT * FROM tasks WHERE run_id = ? AND name = ?').get(runId, name));
}

export function listTasks(db, runId) {
  return db.prepare('SELECT * FROM tasks WHERE run_id = ? ORDER BY created_at ASC, name ASC').all(runId).map(hydrateTask);
}

export function setTaskStatus(db, taskId, status, patch = {}) {
  const sets = ['status = ?', 'updated_at = ?'];
  const args = [status, nowIso()];
  for (const [key, value] of Object.entries(patch)) {
    const column = { outputArtifactId: 'output_artifact_id', leaseOwner: 'lease_owner', leaseExpiresAt: 'lease_expires_at', retryAfter: 'retry_after', error: 'error', failureClass: 'failure_class', startedAt: 'started_at', finishedAt: 'finished_at', attempts: 'attempts' }[key];
    if (!column) throw new Error(`setTaskStatus: unknown field ${key}`);
    sets.push(`${column} = ?`);
    args.push(value);
  }
  args.push(taskId);
  db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...args);
  return getTask(db, taskId);
}

// Atomically claim one runnable task. A task whose lease expired (worker crash) is reclaimed,
// which is what makes a run resumable rather than restartable.
export function claimTask(db, { runId, workerId, leaseSeconds = 120 }) {
  const now = nowIso();
  const leaseUntil = new Date(Date.now() + leaseSeconds * 1000).toISOString();
  return tx(db, () => {
    const tasks = db.prepare('SELECT * FROM tasks WHERE run_id = ?').all(runId).map(hydrateTask);
    const byName = new Map(tasks.map((t) => [t.name, t]));
    const ready = tasks.filter((t) => {
      // 'queued' means "waiting for dependencies"; it becomes claimable once they succeed.
      const claimable = t.status === 'queued' || t.status === 'ready'
        || (t.status === 'retry_wait' && (!t.retry_after || t.retry_after <= now))
        || (t.status === 'running' && (!t.lease_expires_at || t.lease_expires_at <= now));
      if (!claimable) return false;
      return t.depends_on.every((dep) => byName.get(dep) && byName.get(dep).status === 'succeeded');
    }).sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
    if (!ready.length) return null;
    const task = ready[0];
    const reclaimed = task.status === 'running';
    db.prepare(`UPDATE tasks SET status = 'running', lease_owner = ?, lease_expires_at = ?, started_at = COALESCE(started_at, ?),
                attempts = attempts + ?, updated_at = ? WHERE id = ?`)
      .run(workerId, leaseUntil, now, reclaimed ? 0 : 1, now, task.id);
    return { task: getTask(db, task.id), reclaimed };
  });
}

export function releaseTask(db, taskId, { status, retryAfter = null, error = null, failureClass = null, attempts = null }) {
  const patch = { leaseOwner: null, leaseExpiresAt: null, retryAfter, error, failureClass };
  if (attempts !== null) patch.attempts = attempts;
  return setTaskStatus(db, taskId, status, patch);
}

/* ---------------------------------- artifacts -------------------------------- */

export function createArtifactRow(db, row) {
  const record = {
    id: id('art'), project_id: row.projectId, run_id: row.runId ?? null, type: row.type, version: row.version || 'v1',
    sha256: row.sha256, bytes: row.bytes, media_type: row.mediaType, storage_path: row.storagePath,
    provenance: json(row.provenance || {}), visibility: row.visibility || 'project', trust: row.trust || 'trusted',
    created_at: nowIso()
  };
  db.prepare(`INSERT INTO artifacts (id, project_id, run_id, type, version, sha256, bytes, media_type, storage_path, provenance, visibility, trust, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(record.id, record.project_id, record.run_id, record.type, record.version, record.sha256, record.bytes,
      record.media_type, record.storage_path, record.provenance, record.visibility, record.trust, record.created_at);
  return getArtifact(db, record.id);
}

function hydrateArtifact(row) {
  if (!row) return null;
  return { ...row, provenance: parseJson(row.provenance, {}) };
}

export function getArtifact(db, artifactId) {
  return hydrateArtifact(db.prepare('SELECT * FROM artifacts WHERE id = ?').get(artifactId));
}

export function listArtifacts(db, { runId = null, projectId = null, type = null } = {}) {
  const clauses = [];
  const args = [];
  if (runId) { clauses.push('run_id = ?'); args.push(runId); }
  if (projectId) { clauses.push('project_id = ?'); args.push(projectId); }
  if (type) { clauses.push('type = ?'); args.push(type); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return db.prepare(`SELECT * FROM artifacts ${where} ORDER BY created_at ASC`).all(...args).map(hydrateArtifact);
}

/* ----------------------------------- events ---------------------------------- */

export function addEvent(db, { runId = null, projectId = null, type, actor = 'system', payload = {} }) {
  db.prepare('INSERT INTO events (run_id, project_id, type, actor, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(runId, projectId, type, actor, json(payload), nowIso());
}

export function listEvents(db, { runId = null, projectId = null, limit = 500 } = {}) {
  const clauses = [];
  const args = [];
  if (runId) { clauses.push('run_id = ?'); args.push(runId); }
  if (projectId) { clauses.push('project_id = ?'); args.push(projectId); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  args.push(limit);
  return db.prepare(`SELECT * FROM events ${where} ORDER BY id ASC LIMIT ?`).all(...args)
    .map((r) => ({ ...r, payload: parseJson(r.payload, {}) }));
}

/* --------------------------------- approvals --------------------------------- */

export function createApproval(db, { projectId, runId = null, actionClass, action, scope = {}, requestedBy = 'system', status = 'pending' }) {
  const row = { id: id('apr'), project_id: projectId, run_id: runId, action_class: actionClass, action, scope: json(scope), status, requested_by: requestedBy, created_at: nowIso() };
  db.prepare(`INSERT INTO approvals (id, project_id, run_id, action_class, action, scope, status, requested_by, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.project_id, row.run_id, row.action_class, row.action, row.scope, row.status, row.requested_by, row.created_at);
  return row;
}

export function decideApproval(db, approvalId, { status, decidedBy }) {
  db.prepare('UPDATE approvals SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?')
    .run(status, decidedBy, nowIso(), approvalId);
  return db.prepare('SELECT * FROM approvals WHERE id = ?').get(approvalId);
}

export function listApprovals(db, { projectId = null, runId = null } = {}) {
  if (runId) return db.prepare('SELECT * FROM approvals WHERE run_id = ? ORDER BY created_at ASC').all(runId);
  return db.prepare('SELECT * FROM approvals WHERE project_id = ? ORDER BY created_at ASC').all(projectId);
}

/* ------------------------------- usage ledger -------------------------------- */

export function addUsage(db, { orgId, projectId = null, runId = null, kind, units, costUsd, meta = {} }) {
  db.prepare(`INSERT INTO usage_ledger (id, org_id, project_id, run_id, kind, units, cost_usd, meta, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id('usg'), orgId, projectId, runId, kind, units, costUsd, json(meta), nowIso());
}

export function listUsage(db, { runId = null, orgId = null }) {
  if (runId) return db.prepare('SELECT * FROM usage_ledger WHERE run_id = ? ORDER BY created_at ASC').all(runId).map((r) => ({ ...r, meta: parseJson(r.meta, {}) }));
  return db.prepare('SELECT * FROM usage_ledger WHERE org_id = ? ORDER BY created_at ASC').all(orgId).map((r) => ({ ...r, meta: parseJson(r.meta, {}) }));
}

/* ------------------------- tests, defects, deployments ----------------------- */

export function createTestRun(db, { runId, suite, status, checksTotal, checksPassed, reportArtifactId = null }) {
  const row = { id: id('tst'), run_id: runId, suite, status, checks_total: checksTotal, checks_passed: checksPassed, report_artifact_id: reportArtifactId, created_at: nowIso() };
  db.prepare(`INSERT INTO test_runs (id, run_id, suite, status, checks_total, checks_passed, report_artifact_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.run_id, row.suite, row.status, row.checks_total, row.checks_passed, row.report_artifact_id, row.created_at);
  return row;
}

export function listTestRuns(db, runId) {
  return db.prepare('SELECT * FROM test_runs WHERE run_id = ? ORDER BY created_at ASC').all(runId);
}

export function addDefect(db, { runId, testRunId = null, severity, kind, summary, evidence = {}, status = 'open' }) {
  const row = { id: id('dfc'), run_id: runId, test_run_id: testRunId, severity, kind, summary, evidence: json(evidence), status, created_at: nowIso() };
  db.prepare(`INSERT INTO defects (id, run_id, test_run_id, severity, kind, summary, evidence, status, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.run_id, row.test_run_id, row.severity, row.kind, row.summary, row.evidence, row.status, row.created_at);
  return row;
}

export function listDefects(db, runId) {
  return db.prepare('SELECT * FROM defects WHERE run_id = ? ORDER BY created_at ASC').all(runId).map((r) => ({ ...r, evidence: parseJson(r.evidence, {}) }));
}

export function createDeployment(db, { projectId, runId = null, target, status, url = null, health = null, rollbackRef = null, providerRef = null }) {
  const row = { id: id('dep'), project_id: projectId, run_id: runId, target, status, url, health: health ? json(health) : null, rollback_ref: rollbackRef, provider_ref: providerRef, created_at: nowIso() };
  db.prepare(`INSERT INTO deployments (id, project_id, run_id, target, status, url, health, rollback_ref, provider_ref, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.project_id, row.run_id, row.target, row.status, row.url, row.health, row.rollback_ref, row.provider_ref, row.created_at);
  return row;
}

export function updateDeployment(db, deploymentId, patch) {
  const sets = [];
  const args = [];
  for (const [key, column] of Object.entries({ status: 'status', health: 'health', url: 'url', providerRef: 'provider_ref' })) {
    if (key in patch) { sets.push(`${column} = ?`); args.push(key === 'health' && patch[key] ? json(patch[key]) : patch[key]); }
  }
  if (!sets.length) return db.prepare('SELECT * FROM deployments WHERE id = ?').get(deploymentId);
  args.push(deploymentId);
  db.prepare(`UPDATE deployments SET ${sets.join(', ')} WHERE id = ?`).run(...args);
  return db.prepare('SELECT * FROM deployments WHERE id = ?').get(deploymentId);
}

export function listDeployments(db, projectId) {
  return db.prepare('SELECT * FROM deployments WHERE project_id = ? ORDER BY created_at ASC').all(projectId)
    .map((r) => ({ ...r, health: parseJson(r.health, null) }));
}
