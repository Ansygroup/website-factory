import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import * as repo from '../../packages/store/repo.js';
import { nowIso } from '../../packages/store/db.js';
import { graphForRun, assertAcyclic } from '../../packages/engine/graph.js';
import { validate } from '../../packages/contracts/validate.js';
import { projectBrief } from '../../packages/contracts/schemas.js';

const RATE = new Map();

function errorBody(code, message, extra = {}) {
  return { error: { code, message, requestId: extra.requestId || null, details: extra.details || null, retryable: Boolean(extra.retryable) } };
}

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) reject(Object.assign(new Error('body too large'), { code: 'BODY_TOO_LARGE' }));
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch { reject(Object.assign(new Error('invalid JSON body'), { code: 'INVALID_JSON' })); }
    });
    req.on('error', reject);
  });
}

export async function startServer({ db, artifacts, workspaceDir, port = 8787, host = '127.0.0.1' }) {
  const routes = [];
  const route = (method, pattern, handler, options = {}) => routes.push({ method, pattern, handler, options });

  const auth = (req) => {
    const header = req.headers.authorization || '';
    const match = header.match(/^Bearer\s+(.+)$/);
    if (!match) return null;
    const key = repo.findApiKey(db, createHash('sha256').update(match[1]).digest('hex'));
    if (!key) return null;
    const window = Math.floor(Date.now() / 60000);
    const bucket = `${key.id}:${window}`;
    const count = (RATE.get(bucket) || 0) + 1;
    RATE.set(bucket, count);
    if (count > 600) return { ...key, rateLimited: true };
    return key;
  };

  const scopedProject = (key, projectId) => {
    const project = repo.getProject(db, projectId);
    if (!project || project.org_id !== key.org_id) return null;
    return project;
  };

  route('GET', /^\/api\/v1\/health$/, async (req, res) => send(res, 200, { ok: true, at: nowIso() }), { open: true });

  route('POST', /^\/api\/v1\/projects$/, async (req, res, key) => {
    const body = await readBody(req);
    const brief = body.brief && typeof body.brief === 'object' ? body.brief : null;
    if (!brief) return send(res, 400, errorBody('BRIEF_REQUIRED', 'brief object is required'));
    const errors = validate(projectBrief, brief);
    if (errors.length) return send(res, 422, errorBody('BRIEF_INVALID', 'brief failed validation', { details: errors }));
    const project = repo.createProject(db, {
      orgId: key.org_id,
      name: brief.name,
      brief: JSON.stringify(brief),
      businessUrl: brief.referenceUrls?.[0] || null,
      goals: brief.goals || [],
      constraints: brief.constraints || {}
    });
    repo.addEvent(db, { projectId: project.id, type: 'project.created', actor: key.email, payload: { name: project.name } });
    send(res, 201, { project });
  });

  route('GET', /^\/api\/v1\/projects$/, async (req, res, key) => send(res, 200, { projects: repo.listProjects(db, key.org_id) }));

  route('GET', /^\/api\/v1\/projects\/([^/]+)$/, async (req, res, key, [id]) => {
    const project = scopedProject(key, id);
    if (!project) return send(res, 404, errorBody('PROJECT_NOT_FOUND', 'project not found in this organization'));
    send(res, 200, { project });
  });

  route('PATCH', /^\/api\/v1\/projects\/([^/]+)$/, async (req, res, key, [id]) => {
    const project = scopedProject(key, id);
    if (!project) return send(res, 404, errorBody('PROJECT_NOT_FOUND', 'project not found in this organization'));
    const body = await readBody(req);
    const constraints = { ...project.constraints, ...(body.constraints || {}) };
    const updated = repo.updateProjectConstraints(db, id, constraints);
    repo.addEvent(db, { projectId: id, type: 'project.updated', actor: key.email, payload: { constraints } });
    send(res, 200, { project: updated });
  });

  route('POST', /^\/api\/v1\/projects\/([^/]+)\/references$/, async (req, res, key, [id]) => {
    const project = scopedProject(key, id);
    if (!project) return send(res, 404, errorBody('PROJECT_NOT_FOUND', 'project not found in this organization'));
    const body = await readBody(req);
    if (!/^https:\/\//.test(body.url || '')) return send(res, 422, errorBody('URL_INVALID', 'reference url must be https'));
    const reference = repo.addReference(db, { projectId: id, url: body.url });
    send(res, 201, { reference });
  });

  route('POST', /^\/api\/v1\/projects\/([^/]+)\/runs$/, async (req, res, key, [id]) => {
    const project = scopedProject(key, id);
    if (!project) return send(res, 404, errorBody('PROJECT_NOT_FOUND', 'project not found in this organization'));
    const body = await readBody(req);
    const idempotencyKey = body.idempotencyKey || req.headers['idempotency-key'] || null;
    if (idempotencyKey) {
      const existing = repo.findRunByIdempotency(db, id, idempotencyKey);
      if (existing) return send(res, 200, { run: existing, reused: true });
    }
    const run = repo.createRun(db, {
      projectId: id,
      budgetLimitUsd: body.budgetUsd ?? project.constraints.budgetUsd ?? 5,
      idempotencyKey,
      policyProfile: project.constraints.autonomy || 'supervised'
    });
    assertAcyclic();
    for (const node of graphForRun()) {
      repo.createTask(db, {
        runId: run.id, name: node.name, stage: node.stage, agentRole: node.agentRole,
        dependsOn: node.dependsOn, outputContract: node.outputContract, estimateUsd: node.estimateUsd,
        approvalClass: node.approvalClass, status: 'queued'
      });
    }
    repo.updateRun(db, run.id, { status: 'running' });
    repo.addEvent(db, { runId: run.id, projectId: id, type: 'run.started', actor: key.email, payload: { budget: run.budget_limit_usd } });
    send(res, 201, { run: repo.getRun(db, run.id) });
  });

  route('GET', /^\/api\/v1\/runs\/([^/]+)$/, async (req, res, key, [runId]) => {
    const run = repo.getRun(db, runId);
    if (!run || !scopedProject(key, run.project_id)) return send(res, 404, errorBody('RUN_NOT_FOUND', 'run not found'));
    const tasks = repo.listTasks(db, runId);
    send(res, 200, {
      run,
      progress: {
        completedTasks: tasks.filter((t) => t.status === 'succeeded').length,
        totalTasks: tasks.length,
        blockedTasks: tasks.filter((t) => t.status === 'needs_approval' || t.status === 'failed').length
      },
      budget: { spentUsd: run.spent_usd, reservedUsd: run.reserved_usd, limitUsd: run.budget_limit_usd }
    });
  });

  for (const action of ['pause', 'resume', 'cancel']) {
    route('POST', new RegExp(`^/api/v1/runs/([^/]+)/${action}$`), async (req, res, key, [runId]) => {
      const run = repo.getRun(db, runId);
      if (!run || !scopedProject(key, run.project_id)) return send(res, 404, errorBody('RUN_NOT_FOUND', 'run not found'));
      const status = action === 'pause' ? 'paused' : action === 'resume' ? 'running' : 'cancelled';
      if (action === 'cancel') {
        for (const task of repo.listTasks(db, runId)) {
          if (['queued', 'ready', 'retry_wait', 'needs_approval'].includes(task.status)) repo.setTaskStatus(db, task.id, 'cancelled');
        }
      }
      repo.updateRun(db, runId, { status });
      repo.addEvent(db, { runId, projectId: run.project_id, type: `run.${action}`, actor: key.email, payload: {} });
      send(res, 200, { run: repo.getRun(db, runId) });
    });
  }

  route('GET', /^\/api\/v1\/runs\/([^/]+)\/tasks$/, async (req, res, key, [runId]) => {
    const run = repo.getRun(db, runId);
    if (!run || !scopedProject(key, run.project_id)) return send(res, 404, errorBody('RUN_NOT_FOUND', 'run not found'));
    send(res, 200, { tasks: repo.listTasks(db, runId) });
  });

  route('GET', /^\/api\/v1\/projects\/([^/]+)\/artifacts$/, async (req, res, key, [id]) => {
    if (!scopedProject(key, id)) return send(res, 404, errorBody('PROJECT_NOT_FOUND', 'project not found in this organization'));
    send(res, 200, { artifacts: repo.listArtifacts(db, { projectId: id }) });
  });

  route('GET', /^\/api\/v1\/artifacts\/([^/]+)$/, async (req, res, key, [artifactId]) => {
    const artifact = repo.getArtifact(db, artifactId);
    if (!artifact || !scopedProject(key, artifact.project_id)) return send(res, 404, errorBody('ARTIFACT_NOT_FOUND', 'artifact not found'));
    const { storage_path: _hidden, ...meta } = artifact;
    send(res, 200, { artifact: meta, content: artifacts.readJson(artifact) });
  });

  route('GET', /^\/api\/v1\/projects\/([^/]+)\/quality$/, async (req, res, key, [id]) => {
    if (!scopedProject(key, id)) return send(res, 404, errorBody('PROJECT_NOT_FOUND', 'project not found in this organization'));
    const rows = repo.listArtifacts(db, { projectId: id, type: 'release.report.v1' });
    if (!rows.length) return send(res, 200, { quality: null, note: 'no quality gate recorded yet' });
    send(res, 200, { quality: artifacts.readJson(rows[rows.length - 1]) });
  });

  route('POST', /^\/api\/v1\/projects\/([^/]+)\/approvals$/, async (req, res, key, [id]) => {
    if (!scopedProject(key, id)) return send(res, 404, errorBody('PROJECT_NOT_FOUND', 'project not found in this organization'));
    const body = await readBody(req);
    if (!body.approvalId || !['approved', 'rejected'].includes(body.decision)) return send(res, 422, errorBody('APPROVAL_INVALID', 'approvalId and decision (approved|rejected) are required'));
    const approval = repo.decideApproval(db, body.approvalId, { status: body.decision, decidedBy: key.email });
    repo.addEvent(db, { projectId: id, type: 'approval.decided', actor: key.email, payload: { approvalId: approval.id, decision: body.decision } });
    send(res, 200, { approval });
  });

  route('GET', /^\/api\/v1\/projects\/([^/]+)\/deployments$/, async (req, res, key, [id]) => {
    if (!scopedProject(key, id)) return send(res, 404, errorBody('PROJECT_NOT_FOUND', 'project not found in this organization'));
    send(res, 200, { deployments: repo.listDeployments(db, id) });
  });

  route('GET', /^\/api\/v1\/usage$/, async (req, res, key) => send(res, 200, { usage: repo.listUsage(db, { orgId: key.org_id }) }));

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const match = routes.find((r) => r.method === req.method && r.pattern.test(url.pathname));
    if (!match) return send(res, 404, errorBody('NOT_FOUND', `no route for ${req.method} ${url.pathname}`));
    if (match.options.open) return match.handler(req, res);
    const key = auth(req);
    if (!key) return send(res, 401, errorBody('UNAUTHORIZED', 'missing or invalid bearer token'));
    if (key.rateLimited) return send(res, 429, errorBody('RATE_LIMITED', 'too many requests', { retryable: true }));
    const params = url.pathname.match(match.pattern).slice(1);
    try {
      await match.handler(req, res, key, params);
    } catch (err) {
      const status = err.code === 'INVALID_JSON' ? 400 : err.code === 'POLICY_VIOLATION' ? 403 : 500;
      send(res, status, errorBody(err.code || 'INTERNAL', String(err.message).slice(0, 300)));
    }
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => resolve({ server, port: server.address().port, workspaceDir }));
  });
}
