import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openMigrated } from '../packages/store/db.js';
import * as repo from '../packages/store/repo.js';
import { createArtifactStore } from '../packages/artifacts/store.js';
import { startServer } from '../apps/api/server.js';

async function bootstrap() {
  const db = openMigrated(':memory:');
  const artifacts = createArtifactStore({ db, root: mkdtempSync(join(tmpdir(), 'wf-api-')) });
  const orgA = repo.createOrg(db, 'Org A');
  const userA = repo.createUser(db, { orgId: orgA.id, email: 'a@example.test' });
  const keyA = 'wf_test_key_a';
  repo.createApiKey(db, { userId: userA.id, keyHash: createHash('sha256').update(keyA).digest('hex') });
  const orgB = repo.createOrg(db, 'Org B');
  const userB = repo.createUser(db, { orgId: orgB.id, email: 'b@example.test' });
  const keyB = 'wf_test_key_b';
  repo.createApiKey(db, { userId: userB.id, keyHash: createHash('sha256').update(keyB).digest('hex') });
  const server = await startServer({ db, artifacts, workspaceDir: tmpdir(), port: 0 });
  return { db, server, base: `http://127.0.0.1:${server.port}`, keyA, keyB, orgA, orgB };
}

const brief = {
  name: 'API Fixture',
  business: 'A small business used to exercise the control plane end to end.',
  audience: 'local customers',
  goals: ['leads'],
  pages: ['index']
};

test('unauthenticated requests are refused', async () => {
  const ctx = await bootstrap();
  const res = await fetch(`${ctx.base}/api/v1/projects`);
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.error.code, 'UNAUTHORIZED');
  ctx.server.server.closeAllConnections();
  ctx.server.server.close();
});

test('projects are scoped to the caller organization', async () => {
  const ctx = await bootstrap();
  const created = await fetch(`${ctx.base}/api/v1/projects`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ctx.keyA}`, 'content-type': 'application/json' },
    body: JSON.stringify({ brief })
  });
  assert.equal(created.status, 201);
  const { project } = await created.json();
  const foreign = await fetch(`${ctx.base}/api/v1/projects/${project.id}`, { headers: { authorization: `Bearer ${ctx.keyB}` } });
  assert.equal(foreign.status, 404);
  const own = await fetch(`${ctx.base}/api/v1/projects/${project.id}`, { headers: { authorization: `Bearer ${ctx.keyA}` } });
  assert.equal(own.status, 200);
  ctx.server.server.closeAllConnections();
  ctx.server.server.close();
});

test('invalid briefs are rejected with a validation envelope', async () => {
  const ctx = await bootstrap();
  const res = await fetch(`${ctx.base}/api/v1/projects`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ctx.keyA}`, 'content-type': 'application/json' },
    body: JSON.stringify({ brief: { name: 'x' } })
  });
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.equal(body.error.code, 'BRIEF_INVALID');
  assert.ok(body.error.details.length > 0);
  ctx.server.server.closeAllConnections();
  ctx.server.server.close();
});

test('run creation is idempotent on the idempotency key', async () => {
  const ctx = await bootstrap();
  const created = await fetch(`${ctx.base}/api/v1/projects`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ctx.keyA}`, 'content-type': 'application/json' },
    body: JSON.stringify({ brief })
  });
  const { project } = await created.json();
  const first = await fetch(`${ctx.base}/api/v1/projects/${project.id}/runs`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ctx.keyA}`, 'content-type': 'application/json', 'idempotency-key': 'abc-123' },
    body: JSON.stringify({})
  });
  const second = await fetch(`${ctx.base}/api/v1/projects/${project.id}/runs`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ctx.keyA}`, 'content-type': 'application/json', 'idempotency-key': 'abc-123' },
    body: JSON.stringify({})
  });
  const a = await first.json();
  const b = await second.json();
  assert.equal(a.run.id, b.run.id);
  assert.equal(b.reused, true);
  ctx.server.server.closeAllConnections();
  ctx.server.server.close();
});
