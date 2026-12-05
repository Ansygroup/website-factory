# Runbook

## Create and run a project

```bash
node apps/cli/factory.js init                       # org, user, API key (printed once)
node apps/cli/factory.js create-project --brief examples/demo-brief.json
node apps/cli/factory.js start-run --project prj_…  # creates the DAG, status=running
node apps/cli/factory.js work --run run_…           # drains runnable tasks
node apps/cli/factory.js status --run run_…
```

`work` is idempotent: re-running it after a crash resumes from the durable state. A task whose worker
died keeps status `running` until its lease expires, then the next `work` reclaims it (event
`task.lease_reclaimed`).

## Inspect a run

```bash
sqlite3 .factory/factory.db "select name,status,attempts,error from tasks where run_id='run_…'"
sqlite3 .factory/factory.db "select type,payload from events where run_id='run_…' order by id"
```

## Publish

1. `npm run demo` regenerates `dist/` (console + `dist/demo/` site).
2. CI (`.github/workflows/pages.yml`) runs the tests, rebuilds the demo and publishes `dist/` to
   GitHub Pages on every push to `main`.
3. After the workflow succeeds, verify and record the deployment:

```bash
node apps/cli/factory.js verify-url --url https://ansygroup.github.io/website-factory/demo/
```

The deployment row only becomes `deployed` after that health check passes. A site is never reported
as deployed on the strength of a workflow exit code alone.

## Roll back

Revert the commit that changed the site and push; Pages republishes. The previous `dist/` is
recoverable from any earlier commit, and every run's artifacts are content-addressed, so a run can be
re-exported from its bundle.

## Budget

Set `constraints.budgetUsd` in the brief. When `spent + reserved + estimate` exceeds the limit the run
pauses with status `paused_budget` and the task is released; raise the limit and resume with
`factory work --run …`.
