# Website Factory

Autonomous website intelligence and self-evolving website factory — implemented, not described.
This repository is the **Phase 0 + Phase 1 core** of the V2 blueprint: a durable workflow engine with
specialist agents, typed artifacts, an enforced policy gate, a real site builder, browser-based QA and
a delivery bundle, plus a read-only control console that shows the evidence of a real run.

Live: https://ansygroup.github.io/website-factory/ (console) · `/demo/` (site the factory generated)

## What actually runs

```
brief JSON ──▶ intake ──▶ reference research ──▶ strategy ──▶ 3 design directions ──▶ selection
      └─▶ architecture ──▶ task plan ──▶ workspace ──▶ site build ──▶ build verification
          └─▶ functional QA (Chromium) ──▶ visual QA (3 viewports) ──▶ quality gate
              └─▶ package (tar.gz + handoff) ──▶ preview ──▶ monitoring
```

- **Durable orchestrator** (`packages/engine`): SQLite-backed task DAG, leases, retries with backoff,
  budget reservation, pause/resume/cancel, crash recovery. A worker that dies mid-task is reclaimed
  when its lease expires and the run continues from durable state.
- **Typed artifacts** (`packages/contracts`, `packages/artifacts`): every agent output is validated
  against a schema and stored content-addressed (sha256) with provenance.
- **Policy gate** (`packages/policy`): per-role capability allowlists, approval classes 0–4,
  untrusted-content quarantine, secret redaction. Reference pages are stored as data and can never
  change tools or permissions.
- **Agents** (`agents/`): intake, reference intelligence, business strategy, creative director,
  design selector, technical architect, workspace manager, frontend engineer, build runtime,
  functional QA, visual QA, release manager, delivery, monitoring. Phase 1 runs them on the
  deterministic provider: no project data leaves the machine.
- **Control plane API** (`apps/api`): versioned REST endpoints, bearer auth, organization scoping,
  idempotent run creation, structured error envelope, audit events.
- **Console** (`apps/console`): static, reads an exported run ledger; shows the pipeline, design DNA,
  hard gates, screenshots, artifacts, usage, approvals, deployments, findings and the event log.

## Run it

```bash
npm ci
npm test                 # 21 tests: lifecycle, engine, crash-resume, budget, policy, API, renderer
npm run demo             # full pipeline on examples/demo-brief.json → dist/
node apps/cli/factory.js serve --port 8787   # control-plane API
node apps/cli/factory.js verify-url --url https://ansygroup.github.io/website-factory/demo/  # health check
```

`npm run demo` takes ~30s (it drives a real Chromium for QA), writes artifacts under `.factory/`,
and exports the console + generated site to `dist/`.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — control plane vs execution plane, entities, state machines
- [docs/SECURITY.md](docs/SECURITY.md) — threat model, capability matrix, approval classes, what is not yet enforced
- [docs/RUNBOOK.md](docs/RUNBOOK.md) — operate a run, resume after a crash, publish, roll back
- [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md) — blueprint §21 acceptance criteria mapped to evidence
- [docs/PHASE-0-1-REPORT.md](docs/PHASE-0-1-REPORT.md) — what this release does, what it does not, next phase

## Status

Phase 0 and Phase 1 exit criteria are met. Phase 2 (multi-direction visual comparison, repair loop),
Phase 3 (full-stack preset), Phase 4 (provider routing and cost control at scale), Phase 5 (skill
registry and evolution) and Phase 6 (scale) are not implemented; the seams for them are documented in
the architecture notes. No paid service is used anywhere.
