# Architecture (Phase 0 + 1)

## Control plane vs execution plane

| Plane | What runs there | Trust |
|---|---|---|
| Control plane | `apps/api`, `apps/cli`, `packages/store`, `packages/policy`, `packages/engine` | trusted; owns policy decisions and state transitions |
| Execution plane | agent handlers in `agents/`, generated site under `.factory/workspace/<project>/<run>/site` | scoped: writes only inside its run workspace and the artifact store |

Agents never write lifecycle state. They return artifacts; the scheduler validates contracts and
performs every transition through `packages/domain/lifecycle.js`.

## Entities (SQLite, `infra/migrations/001_init.sql`)

`orgs → users → api_keys`, `clients`, `projects → reference_sites`, `runs → tasks`,
`artifacts`, `events`, `approvals`, `usage_ledger`, `test_runs`, `defects`, `deployments`.

Artifacts are content-addressed on disk (`.factory/artifacts/<sha[0:2]>/<sha>`) with a metadata row
per emission: type, version, sha256, bytes, media type, provenance, trust (`trusted|untrusted`).

## State machines

- Project: `draft → intake_ready → researching → design_proposal → design_approved_or_auto_selected
  → architecture_planned → building → validating → repairing → quality_gate → packaged →
  deployment_pending → deployed → monitoring → completed`, plus exceptional states
  (`blocked`, `cancelled`, `failed`, `paused_budget`, `needs_review`) reachable from anywhere.
- Task: `queued → ready → running → (succeeded | retry_wait | failed | needs_approval)`.
- Illegal transitions throw `INVALID_TRANSITION`; the API returns them in the error envelope.

## Execution model

1. `start-run` creates the 16-node DAG (`packages/engine/graph.js`) inside one transaction.
2. `Scheduler.step()` atomically claims one runnable task: dependencies satisfied, and either
   `queued`, `ready`, `retry_wait` past its backoff, or `running` with an expired lease (reclaim).
3. Before dispatch: approval class check (class ≥ 2 needs a recorded approval; class 2 is
   auto-approved by policy and recorded; class 3 stops the run in `needs_review`) and budget
   reservation (`spent + reserved + estimate > limit` → `paused_budget`, task released).
4. Handler runs with a timeout, emits artifacts, returns usage. The scheduler settles the reservation
   against actual cost and records `task.succeeded` / `task.failed` with a classified failure.
5. When nothing is claimable: all succeeded → run `completed`; any failed → `failed`; approvals
   pending → `needs_review`; retries pending → wait and continue.

Failure classes: `transient_infrastructure` (retry), `output_schema` (retry with same budget),
`security_policy_block` (no retry), `missing_dependency`, `nonrecoverable`.

## Model routing

`packages/model-router/router.js` exposes a provider table. Phase 1 ships `deterministic` only: the
agents are structural code, so model cost is exactly `$0.00` and no client data is sent anywhere.
External providers can be added behind the same interface; they are disabled by default and require an
explicit operator decision (see SECURITY.md).

## Deviations from the blueprint's recommended stack

The blueprint suggests Next.js + Fastify + PostgreSQL + Temporal. For a free, single-host Phase 1:

- Node 22 with zero runtime dependencies (`node:sqlite`, `node:http`, `node:test`) instead of
  Fastify/PostgreSQL — same contracts, no infrastructure cost, trivially reproducible.
- A static console reading an exported ledger instead of a Next.js server app.
- GitHub Actions as the durable CI/publish runner instead of Temporal workers.

Each substitution is behind a seam (repository functions, adapter interfaces) so a Postgres or
Temporal swap does not touch agent code.
