# Security

## Threat model (what this release defends against)

| Threat | Control | Evidence |
|---|---|---|
| Prompt injection from reference pages, assets or generated files | Reference content is fetched, hashed and stored as `trust=untrusted`, wrapped in an explicit data envelope, and scanned for instruction patterns. Nothing in it can grant a capability. | `packages/policy/policy.js`, `agents/reference-intelligence.js`, `tests/security.test.js` |
| Privilege escalation by an agent | Per-role capability allowlist; privileged capabilities (`secrets.read`, `deploy.production`, `dns.write`, `payments.charge`, `email.send`, `db.production.write`, `shell.host`) are not held by any role and require an approval record | `AGENT_CAPABILITIES`, `PRIVILEGED_CAPABILITIES`, `tests/security.test.js` |
| Cross-client data leakage | Every query is organization-scoped; a foreign project id returns 404 | `apps/api/server.js`, `tests/api.test.js` |
| Secret leakage in logs or shipped files | Secret-pattern redaction; the quality gate scans every shipped file for secrets and instruction-like text before packaging | `redact()`, `agents/quality-gate.js` |
| Unbounded spend | Budget reservation before dispatch, run pauses at the limit, usage ledger records estimates and actuals | `packages/engine/scheduler.js`, `tests/engine.test.js` |
| Irreversible external action | Approval classes 0–4; class 2 auto-approved and recorded, class 3 blocks until a person decides | `packages/policy/policy.js`, `tests/engine.test.js` |

## Not yet enforced (disclosed)

- **OS-level isolation**: workspaces are per-project/per-run directories with artifact scoping, not
  containers or microVMs. A hostile build could read the host filesystem. Phase 3 work.
- **Network egress policy**: agents that build run with host network access; only the research agent
  makes outbound requests today, and it is bounded (6 URLs, 12s timeout, 400 KB cap).
- **Production deploy gating** is modelled (class 3, approval records) but the actual publish runs in
  CI; there is no rollback automation yet beyond re-deploying a previous commit.
- **CSP/HSTS headers** cannot be set on GitHub Pages; a CDN or Cloudflare proxy would be needed.

## Data handling

- The factory runs on the deterministic provider: no model call, no third-party transfer.
- The generated site makes **no third-party requests**: fonts are self-hosted (SIL OFL 1.1).
- The demo brief is fictional. No client data, credentials or personal information is in this repo.
- Secrets are never printed: the CLI prints an API key exactly once at bootstrap and stores only its
  sha256.
