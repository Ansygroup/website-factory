# Blueprint §21 acceptance criteria — status in this release

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Create a project from a structured brief and reference URL | Met | `POST /api/v1/projects`, `tests/api.test.js` |
| 2 | Inspect multiple pages and responsive states, documenting coverage and gaps | Partly | Reference agent fetches up to 6 URLs with gaps recorded; responsive coverage is on the *generated* site, not on references |
| 3 | Business/feature strategy and at least two genuinely different design directions | Met | `agents/business-strategy.js`, `agents/creative-director.js` (3 directions), artifact `design.directions.v1` |
| 4 | Selected Design DNA and architecture record | Met | `design.profile.v1`, `architecture.record.v1` |
| 5 | Isolated workspace and a real runnable site | Met (directory isolation, not containers) | `workspace.manifest.v1`, `site.source.v1` |
| 6 | Execute required user journeys in a browser | Met | `services/browser-lab/probe.mjs` nav journeys, `browser.nav*` checks |
| 7 | Screenshots and evidence-backed visual/responsive defects | Met | 12 screenshots (4 pages × 3 viewports) stored as artifacts |
| 8 | Bounded repairs and rerun of impacted tests | Not met | Repair loop is Phase 2; the gate reports rather than repairs |
| 9 | Enforce budget, timeout, retry, cancellation | Met | `tests/engine.test.js` (budget), scheduler timeouts, `POST /runs/{id}/cancel` |
| 10 | Resume a run after worker interruption | Met | `tests/engine.test.js` lease reclaim test |
| 11 | Prevent reference prompt injection from changing tools or reading secrets | Met | `tests/security.test.js`, quality gate `injection` block |
| 12 | Keep projects isolated and audit privileged actions | Met (org scoping + event log); OS isolation not yet | `tests/api.test.js`, `events` table |
| 13 | Package code, docs, env template, provenance, test report | Met | `release.bundle.v1` (tar.gz + HANDOFF.md + env.example + LICENSES.md) |
| 14 | Mark deployment status only after provider confirmation and health check | Met | `factory verify-url` updates the deployment row; `monitoring.report.v1` |
| 15 | Propose/benchmark skills, keep candidates out of the registry | Not met | Phase 5 |
| 16 | Roll back a promoted skill or release on regression | Not met | Phase 5 (release rollback via git revert documented in RUNBOOK) |
