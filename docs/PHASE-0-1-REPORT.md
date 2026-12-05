# Phase 0 + 1 report

## Delivered

- Monorepo with contracts, domain state machines, artifact store, policy core, durable scheduler,
  model router, deployment adapter surface, API, CLI, console, agents, browser lab and tests.
- 16-node durable run graph producing 20+ typed artifacts per run.
- Real generated site: 4 pages, RTL Arabic, self-hosted fonts, responsive, accessible, no third-party
  requests, with sitemap, robots, 404 and JSON-LD.
- Browser QA in Chromium at 390 / 820 / 1440 widths with screenshots stored as artifacts.
- Quality gate with weighted score and hard gates; decision, known issues and injection report are
  artifacts, not prose.
- CI: tests on every push; Pages publish on `main` after tests and a fresh demo build.

## Honest gaps

- No repair loop (Phase 2): the gate fails a run rather than patching it.
- No container isolation (Phase 3): workspaces are directories, disclosed in SECURITY.md.
- One stack preset (`static_story_v1`); no backend, database or CMS preset.
- Reference inspection extracts structure only (title, headings, palette, fonts, nav); it does not
  capture reference screenshots or responsive states.
- Deterministic agents only; no model routing to external providers yet, by design.
- The demo site uses client-supplied copy and has no photography (no licensed assets supplied); the
  visit page deliberately carries no fake phone number.
