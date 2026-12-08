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

## One link in, one site out

```
node apps/cli/factory.js fill --url https://client.example/ --slug clientslug --out preview
```

Seven seconds, no intervention. Publishing is a separate step: the command writes the page and
`design-decision.json` under `--out`, and nothing reaches the public site until the build is committed.

### Screenshots only, nothing published

For a bid, a public copy of someone's site is a liability. This path builds into `.factory/shots`
(git-ignored, never served), takes both screenshots and writes no preview index entry:

```
node apps/cli/factory.js shot --url https://client.example/ --slug clientslug
# -> screenshots/clientslug-k1440.png, screenshots/clientslug-k390.png, published: false
```

Same intake, same template, same 33 gates: only the output differs. A failed gate means no PNGs and
the failing gates printed instead, because a screenshot of a page that failed its gates is not one
worth sending.
 It reads the business's own site, picks the finished template for the
vertical, downloads the business's own photographs with a size rule for each slot, fills the template's
regions, and refuses to publish unless every gate is green:

- `template.selected` — a template matched the vertical, or the run stops with `no_template_for_vertical`
- `contact.destination`, `contact.email_matches` — a working tel or mailto route that matches the address it prints
- `content.filled`, `content.regions_complete` — hero headline, treatment cards and price rows all present
- `content.region_trace` — every visible sentence traces to the intake or to the template's own chrome
- `content.headline_clean`, `content.headings_owned` — no pasted page title in the hero, and every heading is the business's own words or a neutral label
- `content.price_spread` — a repeated price is a name and amount read off the page for a different treatment, not a parse failure
- `content.no_invented_claims`, `content.no_demo_left` — no availability claim invented, no demo content left

The rest judge the page as code, from the ai-design-vault kit (Unlicense), which states these rules for
its own projects:

- `motion.no_keyframes`, `motion.no_animation_declaration` — no keyframe block and no animation
  declaration ships, because this factory ships no client JavaScript to run one
- `motion.transform_opacity_only`, `motion.content_without_motion` — transitions only on
  transform/opacity or a token-timed paint change, and nothing that starts at opacity 0
- `style.literals_only_in_primitives`, `style.tokens_resolve` — every colour above the first token
  tier is a token, and every token resolves to one value (a generated primitive that means two things
  turns a dark button pale without a line of CSS changing)
- `markup.one_h1`, `markup.heading_order`, `markup.img_alt`, `markup.button_for_actions`,
  `hygiene.no_noise` — semantics and hygiene

The fill applies the motion and token rules before the gates read the page: keyframes, animation
declarations, opacity-0 starters and the transform that came with them come out of the downloaded
stylesheets and the page's own style blocks, colour literals move into a generated `:root` named for the role they play (`--raw-ink-cinematic-223598`, with a short hash of the value so two stylesheets can never mint one name for two colours), and only
token-timed transform, opacity or paint transitions survive. Every failing gate names the file, line,
selector and declaration that broke it, never a count.

A refused run writes nothing and says why: `no_template_for_vertical`, `contact_no_destination`, or the
gate that failed. The report prints what it read, what it filled, what it dropped and what it refused.
The page lands in `preview/<slug>/`; making it live is a commit and a push.

Output: https://website-factory.aiblogger.us.ci/preview/clientslug/ and the case at
https://website-factory.aiblogger.us.ci/preview/case/clientslug/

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

## Pending: redirects from the old Autovanta sample paths

The dealer sample previews previously linked from outreach emails lived at
`https://ansygroup.github.io/previews/autovanta/<slug>/` (repo `Ansygroup/previews`).
The Autovanta marketplace preview now lives at `/preview/autovanta/` in this repo.
Seven redirect stubs (meta refresh + `location.replace` + a fallback link) are prepared
but cannot be committed from here: this token only covers `Ansygroup/website-factory`.
Whoever has write access to `Ansygroup/previews` should drop one `index.html` per old
slug folder, each pointing at the new preview.
