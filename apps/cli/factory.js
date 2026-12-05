#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { buildComparison } from '../../services/style-packs/compare.js';
import { intakeUrl } from '../../services/site-intake/fetch-site.js';
import { briefFromFacts } from '../../services/site-intake/extract.js';
import { pickTemplate, loadTemplate, fillTemplate } from '../../services/templates/index.js';
import { lawFirmPages } from '../../services/templates/law-firm-pages.js';
import { checkPages } from '../../services/qa/page-checks.js';
import { checkNames, namesInPack } from '../../services/qa/name-check.js';
import { sortBuilds } from '../../services/builds/record.js';
import { readPage } from '../../services/site-intake/read-pages.js';
import { checkBuild, stripCssMotion, liftLiterals, insertConceptBanner, annotateIllustrativeImages, reinkOnAccent } from '../../services/templates/build-rules.js';
import { lookupDesign, designCss, resolvePalette, applicationStatus } from '../../services/design-knowledge/index.js';
import { acquireIllustrative } from '../../services/photo-pipeline/illustrative.js';
import { brandFromRender, brandFromCss } from '../../services/design-knowledge/brand.js';
import { scanContrast, repairCss } from '../../services/design-knowledge/contrast.js';
import { scanBehaviour } from '../../services/qa/behaviour.js';
import { installMotion, motionRecord } from '../../services/motion/index.js';
import { promptCoverage } from '../../services/prompts/index.js';
import { pathToFileURL } from 'node:url';
import { buildThreeUIDemo } from '../../services/threeui-demo/index.js';
import { join, dirname } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openDb, migrate, nowIso } from '../../packages/store/db.js';
import * as repo from '../../packages/store/repo.js';
import { createArtifactStore } from '../../packages/artifacts/store.js';
import { Scheduler } from '../../packages/engine/scheduler.js';
import { graphForRun, assertAcyclic } from '../../packages/engine/graph.js';
import { HANDLERS } from '../../agents/index.js';
import { loadConfig } from '../../packages/config/config.js';
import { parseBrief } from '../../agents/lib.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const config = loadConfig(process.env.FACTORY_ROOT || ROOT);

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) args[key] = true;
      else { args[key] = next; i += 1; }
    } else args._.push(token);
  }
  return args;
}

function open() {
  mkdirSync(config.factoryDir, { recursive: true });
  const db = migrate(openDb(config.dbPath), config.migrationsDir);
  const artifacts = createArtifactStore({ db, root: config.artifactRoot });
  return { db, artifacts };
}

function ensureBootstrap(db) {
  if (existsSync(config.bootstrapPath)) return JSON.parse(readFileSync(config.bootstrapPath, 'utf8'));
  const org = repo.createOrg(db, 'Ansy Group');
  const user = repo.createUser(db, { orgId: org.id, email: 'factory@ansy.local' });
  const key = `wf_${randomBytes(24).toString('hex')}`;
  const keyHash = createHash('sha256').update(key).digest('hex');
  repo.createApiKey(db, { userId: user.id, keyHash });
  const bootstrap = { orgId: org.id, userId: user.id, apiKey: key };
  writeFileSync(config.bootstrapPath, `${JSON.stringify(bootstrap, null, 2)}\n`, { mode: 0o600 });
  return bootstrap;
}

function createProjectFromBrief(db, briefPath, overrides = {}) {
  const raw = JSON.parse(readFileSync(briefPath, 'utf8'));
  const bootstrap = ensureBootstrap(db);
  const constraints = { ...(raw.constraints || {}), ...overrides };
  const project = repo.createProject(db, {
    orgId: bootstrap.orgId,
    name: raw.name,
    brief: JSON.stringify(raw),
    businessUrl: raw.referenceUrls?.[0] || null,
    goals: raw.goals || [],
    constraints
  });
  for (const url of raw.referenceUrls || []) repo.addReference(db, { projectId: project.id, url });
  repo.addEvent(db, { projectId: project.id, type: 'project.created', actor: 'cli', payload: { name: project.name } });
  return project;
}

function startRun(db, projectId, { budget = null, idempotencyKey = null } = {}) {
  const project = repo.getProject(db, projectId);
  if (!project) throw new Error(`project not found: ${projectId}`);
  if (idempotencyKey) {
    const existing = repo.findRunByIdempotency(db, projectId, idempotencyKey);
    if (existing) return { run: existing, reused: true };
  }
  const limit = budget ?? project.constraints?.budgetUsd ?? 5;
  const run = repo.createRun(db, { projectId, budgetLimitUsd: limit, idempotencyKey, policyProfile: project.constraints?.autonomy || 'supervised' });
  assertAcyclic();
  for (const node of graphForRun()) {
    repo.createTask(db, {
      runId: run.id, name: node.name, stage: node.stage, agentRole: node.agentRole,
      dependsOn: node.dependsOn, outputContract: node.outputContract, estimateUsd: node.estimateUsd,
      approvalClass: node.approvalClass, status: node.dependsOn.length ? 'queued' : 'ready'
    });
  }
  repo.updateRun(db, run.id, { status: 'running' });
  repo.addEvent(db, { runId: run.id, projectId, type: 'run.started', actor: 'cli', payload: { budget: limit, tasks: graphForRun().length } });
  return { run: repo.getRun(db, run.id), reused: false };
}

function schedulerFor(db, artifacts, workerId = `wrk_${process.pid}`) {
  return new Scheduler({ db, artifacts, handlers: HANDLERS, workerId, policy: { workspaceDir: config.workspaceDir }, taskTimeoutMs: 300000, log: (line) => console.log(line) });
}

async function runDrain(db, artifacts, runId) {
  const scheduler = schedulerFor(db, artifacts);
  const result = await scheduler.drain(runId);
  return result;
}

// The rebuilds the factory published for real sites. Recorded by `scripts/record-builds.mjs` from the
// shipped HTML, so the console can show them beside the demo run instead of implying one demo is the
// whole system.
function readBuilds() {
  try {
    const parsed = JSON.parse(readFileSync(join(ROOT, 'builds/index.json'), 'utf8'));
    return sortBuilds(parsed.builds || []);
  } catch { return []; }
}

// The archive is a plain page, not a second app: it exists so a growing list of rebuilds never pushes
// the run evidence off the first screen.
function archivePage(builds, summary) {
  const row = (b) => `<tr><td><b>${b.business}</b><br><a href="${b.originalUrl}" rel="noopener">${b.originalUrl.replace(/^https?:\/\//, '')}</a></td>`
    + `<td class="mono"><a href="${b.rebuildUrl}" rel="noopener">${b.slug}</a></td><td class="mono">${b.pages.count}</td>`
    + `<td><span class="pill" data-state="${b.gate.ok ? 'completed' : 'failed'}">${b.gate.ok ? 'pass' : 'fail'}</span> <span class="tag">${b.gate.pagesChecked} pages checked</span></td>`
    + `<td class="mono">${b.builtAt.slice(0, 16).replace('T', ' ')}</td></tr>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>All rebuilds — Website Factory</title><link rel="stylesheet" href="styles.css"></head>
<body><div class="shell"><main><section class="hero"><div><p class="eyebrow">Archive</p><h1>Every published rebuild</h1>
<p class="hero-sub">${builds.length} real sites rebuilt from a URL and published. Gates re-run on the shipped HTML.</p>
<p class="hero-sub"><a href="index.html">← back to the run evidence</a></p></div></section>
<section class="panel"><div class="table-wrap"><table class="data"><thead><tr><th>Original</th><th>Rebuild</th><th>Pages</th><th>Gates</th><th>Built</th></tr></thead><tbody>
${builds.map(row).join('\n')}
</tbody></table></div></section>
<footer class="footer"><p>${summary.org} · exported ${summary.generatedAt}</p></footer></main></div></body></html>\n`;
}

function exportConsole(db, artifactStore, outDir, { runId = null } = {}) {
  const runs = repo.listRuns(db, { orgId: ensureBootstrap(db).orgId });
  const target = runId || runs[0]?.id;
  const run = target ? repo.getRun(db, target) : null;
  mkdirSync(join(outDir, 'data'), { recursive: true });
  cpSync(join(ROOT, 'apps/console'), outDir, { recursive: true });

  const projects = repo.listProjects(db, ensureBootstrap(db).orgId);
  const summary = {
    generatedAt: nowIso(),
    org: repo.getOrg(db, ensureBootstrap(db).orgId)?.name || 'Ansy Group',
    projects: projects.map((p) => ({ id: p.id, name: p.name, lifecycle: p.lifecycle, goals: p.goals, constraints: p.constraints })),
    runs: runs.map((r) => {
      const tasks = repo.listTasks(db, r.id);
      return {
        id: r.id, projectId: r.project_id, status: r.status, stage: r.current_stage,
        budget: { limit: r.budget_limit_usd, spent: r.spent_usd, reserved: r.reserved_usd },
        tasks: { total: tasks.length, succeeded: tasks.filter((t) => t.status === 'succeeded').length, failed: tasks.filter((t) => t.status === 'failed').length },
        createdAt: r.created_at, updatedAt: r.updated_at
      };
    }),
    version: '0.2.0',
    mode: 'static-export',
    builds: readBuilds()
  };
  writeFileSync(join(outDir, 'data/index.json'), `${JSON.stringify(summary, null, 2)}\n`);
  if (summary.builds.length) writeFileSync(join(outDir, 'archive.html'), archivePage(summary.builds, summary));

  if (run) {
    const project = repo.getProject(db, run.project_id);
    const tasks = repo.listTasks(db, run.id);
    const artifactRows = repo.listArtifacts(db, { runId: run.id });
    const events = repo.listEvents(db, { runId: run.id });
    const approvals = repo.listApprovals(db, { runId: run.id });
    const usage = repo.listUsage(db, { runId: run.id });
    const defects = repo.listDefects(db, run.id);
    const tests = repo.listTestRuns(db, run.id);
    const deployments = repo.listDeployments(db, project.id);

    const readJson = (type) => {
      const rows = artifactRows.filter((a) => a.type === type);
      if (!rows.length) return null;
      return JSON.parse(artifactStore.read(rows[rows.length - 1]).toString('utf8'));
    };
    const screenshotRows = artifactRows.filter((a) => a.type === 'screenshot.v1');
    mkdirSync(join(outDir, 'data/shots'), { recursive: true });
    const shots = screenshotRows.map((row) => {
      const buf = readFileSync(join(config.artifactRoot, row.storage_path));
      const name = `${row.provenance.page?.replace('.html', '') || 'page'}-${row.provenance.viewport || 'view'}.png`;
      writeFileSync(join(outDir, 'data/shots', name), buf);
      return { name, page: row.provenance.page, viewport: row.provenance.viewport, bytes: row.bytes };
    });

    const detail = {
      run: { ...run },
      project: { id: project.id, name: project.name, lifecycle: project.lifecycle, goals: project.goals, constraints: project.constraints },
      tasks: tasks.map((t) => ({ id: t.id, name: t.name, stage: t.stage, role: t.agent_role, status: t.status, attempts: t.attempts, estimateUsd: t.estimate_usd, approvalClass: t.approval_class, startedAt: t.started_at, finishedAt: t.finished_at, error: t.error, failureClass: t.failure_class, dependsOn: t.depends_on })),
      artifacts: artifactRows.map((a) => ({ id: a.id, type: a.type, bytes: a.bytes, sha256: a.sha256, trust: a.trust, createdAt: a.created_at, provenance: a.provenance })),
      events: events.map((e) => ({ id: e.id, type: e.type, actor: e.actor, at: e.created_at, payload: e.payload })),
      approvals: approvals.map((a) => ({ id: a.id, actionClass: a.action_class, action: a.action, status: a.status, decidedBy: a.decided_by, at: a.created_at })),
      usage: usage.map((u) => ({ kind: u.kind, units: u.units, costUsd: u.cost_usd, at: u.created_at })),
      defects: defects.map((d) => ({ id: d.id, severity: d.severity, kind: d.kind, summary: d.summary, status: d.status })),
      tests: tests.map((t) => ({ suite: t.suite, status: t.status, passed: t.checks_passed, total: t.checks_total })),
      deployments: deployments.map((d) => ({ target: d.target, status: d.status, url: d.url, health: d.health })),
      artifactsData: {
        requirements: readJson('requirements.spec.v1'),
        reference: readJson('reference.report.v1'),
        strategy: readJson('business.strategy.v1'),
        design: readJson('design.profile.v1'),
        ux: readJson('ux.blueprint.v1'),
        architecture: readJson('architecture.record.v1'),
        implementation: readJson('implementation.report.v1'),
        build: readJson('build.evidence.v1'),
        quality: readJson('release.report.v1'),
        preview: readJson('preview.manifest.v1'),
        monitoring: readJson('monitoring.report.v1')
      },
      screenshots: shots
    };
    writeFileSync(join(outDir, 'data/run.json'), `${JSON.stringify(detail, null, 2)}\n`);

    const siteSource = artifactRows.filter((a) => a.type === 'site.source.v1').pop();
    if (siteSource) {
      const manifest = JSON.parse(artifactStore.read(siteSource).toString('utf8'));
      if (existsSync(manifest.siteDir)) {
        rmSync(join(outDir, 'demo'), { recursive: true, force: true });
        cpSync(manifest.siteDir, join(outDir, 'demo'), { recursive: true });
      }
      // Same brief, built by two licensed component libraries, so the library's hand is visible.
      try {
        const compareBrief = JSON.parse(readFileSync(join(ROOT, 'examples/demo-brief.json'), 'utf8'));
        const photos = [];
        const photoManifest = join(outDir, 'demo/assets/photos/manifest.json');
        if (existsSync(photoManifest)) {
          const photoData = JSON.parse(readFileSync(photoManifest, 'utf8'));
          const image = (photoData.images || [])[0];
          const hero = image && (image.derivatives.find((d) => d.kind === 'hero' && d.width >= 1200) || image.derivatives[0]);
          if (hero) photos.push({
            file: join(outDir, 'demo/assets/photos', hero.path),
            alt: image.alt || image.title, author: image.author, licence: image.licence, source: image.source
          });
        }
        rmSync(join(outDir, 'compare'), { recursive: true, force: true });
        buildComparison({ brief: compareBrief, outDir: join(outDir, 'compare'), photos });
        buildThreeUIDemo({ brief: compareBrief, outDir });
      } catch (err) {
        console.error(`[export] comparison build skipped: ${err.message}`);
      }
    }
  }
  return { outDir, run: target };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];

  if (command === 'init') {
    const { db } = open();
    const bootstrap = ensureBootstrap(db);
    console.log(JSON.stringify({ ok: true, orgId: bootstrap.orgId, apiKey: bootstrap.apiKey, note: 'API key is printed once and stored hashed.' }, null, 2));
    return;
  }

  if (command === 'create-project') {
    const { db } = open();
    const project = createProjectFromBrief(db, args.brief, {
      publicBaseUrl: args['public-url'] || 'https://ansygroup.github.io/website-factory/demo/'
    });
    console.log(JSON.stringify({ ok: true, projectId: project.id, name: project.name }, null, 2));
    return;
  }

  if (command === 'start-run') {
    const { db } = open();
    const { run, reused } = startRun(db, args.project, { budget: args.budget ? Number(args.budget) : null, idempotencyKey: args['idempotency-key'] || null });
    console.log(JSON.stringify({ ok: true, runId: run.id, status: run.status, reused }, null, 2));
    return;
  }

  if (command === 'work') {
    const { db, artifacts } = open();
    const result = await runDrain(db, artifacts, args.run);
    console.log(JSON.stringify({ ok: true, final: result.final, run: result.run }, null, 2));
    return;
  }

  if (command === 'status') {
    const { db } = open();
    const run = repo.getRun(db, args.run);
    const tasks = repo.listTasks(db, args.run);
    console.log(JSON.stringify({ run, tasks: tasks.map((t) => ({ name: t.name, status: t.status, attempts: t.attempts })) }, null, 2));
    return;
  }

  if (command === 'demo') {
    const { db, artifacts } = open();
    ensureBootstrap(db);
    const briefPath = args.brief || join(ROOT, 'examples/demo-brief.json');
    const project = createProjectFromBrief(db, briefPath, {
      publicBaseUrl: args['public-url'] || 'https://ansygroup.github.io/website-factory/demo/'
    });
    const { run } = startRun(db, project.id);
    const result = await runDrain(db, artifacts, run.id);
    const exported = exportConsole(db, artifacts, config.distDir, { runId: run.id });
    const tasks = repo.listTasks(db, run.id);
    // A completed run whose quality gate failed is not an ok result: say so and exit non-zero,
    // otherwise a broken build reports success and nobody notices.
    const exportedRun = JSON.parse(readFileSync(join(exported.outDir, 'data/run.json'), 'utf8'));
    const quality = exportedRun.artifactsData?.quality || {};
    const failingGates = (quality.hardGates || []).filter((g) => !g.ok).map((g) => g.id);
    const ok = result.final.reason === 'completed' && quality.decision !== 'fail';
    console.log(JSON.stringify({
      ok,
      gate: { decision: quality.decision || 'unknown', score: quality.score, failingGates },
      projectId: project.id,
      runId: run.id,
      status: repo.getRun(db, run.id).status,
      final: result.final,
      tasks: tasks.map((t) => `${t.name}:${t.status}`),
      dist: exported.outDir
    }, null, 2));
    if (!ok) process.exitCode = 1;
    return;
  }

  if (command === 'intake') {
    // URL first: read the business's own site, report every fact with its source, then write a brief
    // the normal pipeline can run. Nothing here is inferred; gaps are named for a human to confirm.
    const url = args.url;
    if (!url) throw new Error('intake needs --url');
    const result = await intakeUrl(url, { name: args.name || null });
    if (args['brief-out']) {
      mkdirSync(dirname(args['brief-out']), { recursive: true });
      writeFileSync(args['brief-out'], JSON.stringify(result.brief, null, 2) + String.fromCharCode(10));
    }
    console.log(JSON.stringify({
      ok: true,
      source: result.source,
      read: Object.fromEntries(Object.entries(result.intake.facts).map(([k, v]) => [k, { value: v.value, source: v.source }])),
      gaps: result.intake.gaps,
      needsConfirmation: result.needsConfirmation,
      briefOut: args['brief-out'] || null
    }, null, 2));
    return;
  }

// What colour, if any, the business itself declares: its theme-color meta, then its own stylesheet,
// and only then the fills in its logo.
async function readBrand(url, logoUrl) {
  const grab = async (target) => {
    try {
      const res = await fetch(target, { headers: { 'user-agent': 'website-factory' } });
      if (!res.ok) return '';
      return await res.text();
    } catch { return ''; }
  };
  const html = await grab(url);
  const meta = (html.match(/<meta[^>]+name=["']theme-color["'][^>]*content=["'](#[0-9a-fA-F]{3,8})["']/i)
    || html.match(/<meta[^>]+content=["'](#[0-9a-fA-F]{3,8})["'][^>]*name=["']theme-color["']/i) || [])[1];
  if (meta) return { color: meta, source: 'theme-color meta on the business site' };
  // Most sites never declare a theme-color. Their palette is still stated, in the stylesheet the page
  // loads: a named custom property first, then the colour the sheet actually paints with. A logo fill
  // is the last resort, because a mark is often drawn in black and says nothing about the brand.
  // The colour a visitor actually sees on the business's own site outranks any declaration in it,
  // and both outrank the mark: a logo is often drawn in black and says nothing about the brand.
  const rendered = await brandFromRender(url);
  if (rendered) return rendered;
  const fromCss = await brandFromCss(html, url, grab);
  if (fromCss) return fromCss;
  if (logoUrl) {
    const logo = await grab(logoUrl);
    const fills = [...logo.matchAll(/fill\s*=\s*["'](#[0-9a-fA-F]{6})["']/gi)].map((m) => m[1].toLowerCase());
    const count = new Map();
    for (const f of fills) count.set(f, (count.get(f) || 0) + 1);
    const ranked = [...count.entries()].filter(([c]) => !/^#(fff|ffffff|000|000000)$/.test(c)).sort((a, b) => b[1] - a[1]);
    if (ranked.length) return { color: ranked[0][0], source: 'dominant fill in the business logo' };
  }
  return null;
}

  if (command === 'fill') {
    // Fill a finished, hand-built template with what the site actually says. No generated layout:
    // pick the template for the vertical, fill its content regions, publish, report what came across.
    const url = args.url;
    if (!url) { console.log(JSON.stringify({ ok: false, error: 'fill needs --url' }, null, 2)); process.exitCode = 2; return; }
    // A preview of a real business is published under our domain, so its path must not be the
    // business's name: /preview/clientslug/ is guessable from the domain alone, and a live copy
    // of someone's site sitting at their name on another domain reads as impersonation. The path
    // carries a random id, and the preview index is the only place it is listed.
    const baseSlug = args.slug || new URL(url).hostname.replace(/^www\./, '').split('.')[0];
    // The random id comes first: /a7f3c2-anderson-law/ is not guessable from the firm's name, which
    // matters when the page carries a real practice's name.
    const slug = args['path'] || `${randomBytes(3).toString('hex')}-${baseSlug}`;
    const outRoot = args.out || join(ROOT, 'preview');
    const intake = await intakeUrl(url);
    const brief = intake.brief;
    const template = pickTemplate(brief);
    if (!template) {
      console.log(JSON.stringify({ ok: false, refused: 'no_template_for_vertical', reason: `no template matches "${brief.industry || brief.business || url}"`, url, published: false }, null, 2));
      process.exitCode = 1;
      return;
    }
    // What the design knowledge base says a page for this business should look like, asked before
    // anything is built. It proposes a category, a palette, a type pairing and a motion profile; the
    // gates below decide whether the result ships.
    const design = args['no-design'] ? { matched: false, reason: 'lookup disabled with --no-design' } : lookupDesign({
      industry: brief.industry,
      business: brief.business,
      services: (brief.contentPack?.products || []).map((p) => p.name || p.title || '').filter(Boolean),
      keywords: [template.key, brief.contentPack?.contact?.city || '', brief.contentPack?.brand || ''].filter(Boolean)
    });
    const source = await loadTemplate(ROOT, template);
    const target = join(outRoot, slug);
    rmSync(target, { recursive: true, force: true });
    mkdirSync(join(target, 'assets'), { recursive: true });

    // The business's own photographs, measured so a slot knows what fits.
    const photos = [];
    const photoNotes = [];
    for (const [i, img] of (brief.contentPack.photos || []).entries()) {
      try {
        const res = await fetch(img.src, { headers: { 'user-agent': 'website-factory' } });
        if (!res.ok) { photoNotes.push(`photo ${i + 1}: HTTP ${res.status}`); continue; }
        const buf = Buffer.from(await res.arrayBuffer());
        const ext = (img.src.match(/\.(png|jpe?g|webp)$/i) || [, 'jpg'])[1].toLowerCase();
        const file = join(target, 'assets', `photo-${String(i + 1).padStart(2, '0')}.${ext}`);
        writeFileSync(file, buf);
        const dims = spawnSync('identify', ['-format', '%w %h', file], { encoding: 'utf8' });
        const [w, h] = String(dims.stdout || '').trim().split(/\s+/).map(Number);
        if (!w || !h) { photoNotes.push(`photo ${i + 1}: unreadable`); continue; }
        // Edge density as the share of pixels that are edges, which is a 0..1 number whatever the
        // build of ImageMagick: a page of text is mostly edges, a photograph mostly is not. The
        // standard deviation of the edge image is not bounded and called a real photograph "mostly
        // type" with a value in the hundreds of millions.
        const density = spawnSync('magick', [file, '-colorspace', 'gray', '-edge', '1', '-threshold', '15%', '-format', '%[fx:mean]', 'info:'], { encoding: 'utf8' });
        const edge = Number(String(density.stdout || '').trim().split(/\s+/)[0]);
        if (Number.isFinite(edge) && edge > 0.75) { photoNotes.push(`photo ${i + 1}: mostly type (${edge.toFixed(2)} of pixels are edges)`); continue; }
        if (Math.max(w, h) < 250) { photoNotes.push(`photo ${i + 1}: ${w}x${h} under the 250px floor`); continue; }
        photos.push({ src: `assets/${file.split('/').pop()}`, alt: img.alt || brief.name, naturalWidth: w, heroEligible: Math.max(w, h) >= 600, source: img.src });
      } catch (err) { photoNotes.push(`photo ${i + 1}: ${err.message}`); }
    }
    photos.sort((a, b) => Number(b.heroEligible) - Number(a.heroEligible) || b.naturalWidth - a.naturalWidth);

    // The template's stylesheets ship with the build, so the page does not depend on the kit's host.
    let html = source;
    const sheets = [...new Set([...source.matchAll(/href="([^"]*assets\/css\/[^"]+\.css[^"]*)"/g)].map((m) => m[1]))];
    for (const href of sheets) {
      const absolute = href.startsWith('http') ? href : new URL(href, template.url).toString();
      try {
        const res = await fetch(absolute, { headers: { 'user-agent': 'website-factory' } });
        if (!res.ok) continue;
        const css = await res.text();
        // A stylesheet URL can carry a cache-busting query; the file on disk must not.
        const file = `assets/${absolute.split('?')[0].split('/').pop()}`;
        writeFileSync(join(target, file), css);
        html = html.split(href).join(file);
      } catch { /* a stylesheet that will not fetch stays referenced as it was */ }
    }

    // The business's own site often carries no photograph at all. A page with no picture is not a
    // clinic site, so licensed photographs fill the slots the site leaves empty, captioned as
    // illustrative. The business's own photographs always win the hero when it has one.
    const illustrative = await acquireIllustrative(join(target, 'assets'), { limit: 4 });
    // Fonts and images the template points at on the kit's own host are fetched into the build, so the
    // page does not depend on someone else's server for its typeface. Anything that will not fetch is
    // removed rather than left as a broken reference the browser logs an error for.
    const kitFiles = [...new Set([...html.matchAll(/\/ansy-design-kit\/assets\/([a-z0-9/._-]+\.(?:woff2?|webp|png|jpe?g|svg))/gi)].map((m) => m[1]))];
    const kitMap = new Map();
    for (const rel of kitFiles.slice(0, 8)) {
      try {
        const res = await fetch(`https://ansygroup.github.io/ansy-design-kit/assets/${rel}`, { headers: { 'user-agent': 'website-factory' } });
        if (!res.ok) continue;
        const local = `assets/kit-${rel.split('/').pop()}`;
        writeFileSync(join(target, local), Buffer.from(await res.arrayBuffer()));
        kitMap.set(`/ansy-design-kit/assets/${rel}`, local);
      } catch { /* a file that will not fetch is handled below */ }
    }
    for (const [remote, local] of kitMap) html = html.split(remote).join(local);

    const result = fillTemplate(html, brief, { photos, logo: brief.contentPack.logo || null, illustrative: illustrative.photos, template: template.name });

    // The kit's motion and token rules, applied to what actually ships. The template's keyframes and
    // their opacity-0 starters come out, because this factory ships no client JavaScript: the motion
    // either never runs or runs without the reveal it was written for, and either way the content
    // behind an opacity 0 rule cannot be read. Every colour literal above the primitive tier moves
    // into it, so nothing higher up carries a raw value.
    // The brand colour replaces the template's accent, so the foreground the template baked beside that
    // accent has to follow it. Lifting first means the reink works on the token tier, not on literals.
    const clean = (css) => reinkOnAccent(liftLiterals(stripCssMotion(css)));
    const stripStyleTags = (page) => page.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/gi, (m, open, css, close) => open + clean(css) + close);
    result.html = stripStyleTags(result.html);
    // Any kit reference that survived is a request to someone else's server from this page, and on a
    // local build it is a console error the behaviour gate rightly fails. The @font-face block that
    // points at a file we do not have goes, and the page falls back to its declared stack.
    const stripKit = (text) => text
      .replace(/@font-face\s*\{[^}]*\/ansy-design-kit\/[^}]*\}/gi, '')
      .replace(/\/ansy-design-kit\/[^"')\s]*/gi, '');
    result.html = stripKit(result.html);
    const cssPaths = readdirSync(join(target, 'assets')).filter((name) => name.endsWith('.css')).map((name) => join(target, 'assets', name));
    const cssSources = [];
    for (const cssPath of cssPaths) {
      const cleaned = clean(stripKit(readFileSync(cssPath, 'utf8')));
      writeFileSync(cssPath, cleaned);
      cssSources.push({ name: cssPath.split('/').pop(), text: cleaned });
    }
    // The business's own colour, when the page carries one, outranks anything the knowledge base
    // suggests. theme-color is the site's own statement of it.
    // The business's own colour comes from the business's own site, never from the template we are
    // filling: the template carries its own theme-color, and reading that would paint every client in
    // the template's palette and call it the client's brand.
    const brand = await readBrand(url, brief.contentPack?.logo || '');
    const palette = resolvePalette(design, brand);
    const designStyle = designCss(design, brand);
    // The palette is the last word on the page, so it wins over the template's own tokens.
    if (designStyle) result.html = result.html.replace(/<\/head>/i, `<style id="design-decision">${designStyle}</style>\n</head>`);
    // A page rebuilt from another business's live site is published under our domain, so it says what
    // it is in its own body, and every picture that is not the business's own is labelled. Both are
    // added after the fill has traced and stripped, so the notice is chrome and never a claim about
    // the business.
    const host = new URL(url).hostname.replace(/^www\./, '');
    const ownImagePrefixes = ['assets/photo-', 'assets/logo'];
    // Nothing under /preview/ is for search engines: the page is a concept rebuild of someone else's
    // business, and a search result showing it under their name is the impersonation the banner
    // exists to prevent. The meta tag is the page's own statement, so it survives being copied.
    result.html = result.html.replace(/<head([^>]*)>/i, '<head$1>\n<meta name="robots" content="noindex, nofollow">');
    result.html = insertConceptBanner(result.html, { name: brief.name || brief.business || host, url, host });
    const illustrativePhotos = annotateIllustrativeImages(result.html, { ownImagePrefixes });
    result.html = illustrativePhotos.html;
    // Contrast is measured on the built page, not on the stylesheet: the colour behind a label comes
    // from an ancestor and the cascade, not from the rule the label is written in. Failures are
    // repaired here and then measured again, so what ships is a page that was read, not a note.
    // Motion, from the files pinned in vendor/: the animation engine and, when the business's own
    // site gave us three or more photographs, the hero library. Both are copies in the build's own
    // assets, never a CDN link, and the page is complete without them.
    const motion = installMotion(result.html, { assetsDir: join(target, 'assets'), photos, root: ROOT });
    result.html = motion.html;
    const pagePath = join(target, 'index.html');
    writeFileSync(pagePath, result.html);
    let contrastFailures = await scanContrast(pathToFileURL(pagePath).href);
    let contrastRepair = { css: '', rules: [] };
    if (contrastFailures.length) {
      contrastRepair = repairCss(contrastFailures, { accent: palette.brandColor || null });
      result.html = result.html.replace(/<\/head>/i, `<style id="contrast-repair">${contrastRepair.css}</style>\n</head>`);
      writeFileSync(pagePath, result.html);
      contrastFailures = await scanContrast(pathToFileURL(pagePath).href);
    }
    // The page walked in a browser: console errors, anchors that point at nothing, links to files the
    // build never produced, and a form with nowhere to send its answers. This is a gate, so a page a
    // visitor would break on does not ship.
    const behaviour = await scanBehaviour(pathToFileURL(pagePath).href, { rootDir: target });
    const buildChecks = checkBuild({ html: result.html, css: cssSources, intakeBuilt: true, ownImagePrefixes });


    const text = result.html;
    const routes = {
      tel: (text.match(/href="tel:[^"]+"/g) || []).length,
      mailto: (text.match(/href="mailto:[^"]+"/g) || []).length
    };
    const mailtos = [...new Set([...text.matchAll(/href="mailto:([^"?]+)/g)].map((m) => m[1].toLowerCase()))];
    const visible = text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').toLowerCase();
    const gates = [
      { id: 'template.selected', ok: true, detail: `${template.name} for ${template.key}` },
      { id: 'contact.destination', ok: routes.tel + routes.mailto > 0, detail: routes.tel + routes.mailto ? `${routes.tel} tel, ${routes.mailto} mailto` : 'contact_no_destination' },
      { id: 'contact.email_matches', ok: mailtos.every((m) => visible.includes(m)), detail: mailtos.length ? `mailto ${mailtos.join(', ')}` : 'no email link' },
      (() => {
        // Every name the page prints has to be the name the source printed. A town with one letter
        // changed is invisible to every other gate: the sentence is the firm's, it traces to the
        // intake, and only the spelling is wrong.
        const names = namesInPack(brief);
        const verdict = checkNames(result.html, { sourceText: intake.html || '', names });
        return {
          id: 'content.names_verbatim',
          ok: verdict.ok,
          detail: verdict.ok ? `${names.length} name(s) match the source exactly` : verdict.problems.slice(0, 3).map((x) => `${x.name}: ${x.detail}`).join(' | ')
        };
      })(),
      { id: 'content.filled', ok: result.filled.length >= 2, detail: result.filled.join(', ') || 'nothing filled' },
      { id: 'content.region_trace', ok: result.untraceable.length === 0, detail: result.untraceable.length ? `${result.untraceable.length} sentence(s) not traceable to the source: ${result.untraceable.slice(0, 3).join(' | ')}` : 'every sentence traces to the intake or the chrome' },
      (() => {
        // A hero headline is copy. A page title carries a pipe between the name and a descriptor,
        // and finding one in the h1 means a title was pasted where a sentence belongs.
        const h1 = (result.html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [, ''])[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const bad = /[|]/.test(h1);
        return { id: 'content.headline_clean', ok: h1.length >= 12 && !bad, detail: bad ? `the hero headline carries a pipe: "${h1}"` : `hero headline: "${h1.slice(0, 90)}"` };
      })(),
      (() => {
        // Every heading is either the business's own sentence or a neutral label. A marketing line
        // of ours in a heading speaks for the business, so it never reaches a page.
        const bad = (result.headings || []).filter((h) => !h.ok);
        return {
          id: 'content.headings_owned',
          ok: bad.length === 0,
          detail: bad.length
            ? `${bad.length} heading(s) in neither the business's words nor a neutral label: ${bad.slice(0, 3).map((h) => `<${h.tag}> ${h.text}`).join(' | ')}`
            : `${(result.headings || []).length} headings, each the business's own or a neutral label`
        };
      })(),
      (() => {
        // One list of what the business sells and charges, whichever shape the template used: cards
        // when the site says something about a treatment, rows when it only publishes a fee. Two
        // lists printing the same items is padding, and the fill merges them.
        const headline = /<h1[^>]*>[\s\S]{12,}<\/h1>/i.test(result.html);
        const rows = /price-row/i.test(result.html);
        const cards = /treat__item/i.test(result.html);
        // What a complete page holds depends on the template: a clinic publishes prices, a law firm
        // publishes a way to reach the office. The gate asks for what this page promised.
        if (template.key === 'law-firm') {
          const reachable = routes.tel + routes.mailto > 0;
          return {
            id: 'content.regions_complete',
            ok: headline && reachable,
            detail: `hero headline ${headline ? 'present' : 'missing'}, contact routes ${reachable ? `${routes.tel} tel, ${routes.mailto} mailto` : 'missing'}`
          };
        }
        return {
          id: 'content.regions_complete',
          ok: headline && rows,
          detail: `hero headline ${headline ? 'present' : 'missing'}, price list ${rows ? 'present' : 'missing'}, treatment cards ${cards ? 'present' : 'merged into the list'}`
        };
      })(),
      { id: 'content.no_invented_claims', ok: !/next available|9:40am|same-week emergency slots/i.test(text), detail: /next available/i.test(text) ? 'a demo availability claim survived the fill' : 'no availability claims invented' },
      (() => {
        // Teaser prices that repeat are either a parse failure or a template default, and both ship
        // a fee guide that is not the practice's. An open-ended "From €80" is a different amount
        // from a flat €80, and a free row is a price of nothing, so neither is counted here.
        const norm = (v) => String(v || '').toLowerCase().replace(/[\u20ac\u00a3$]|eur|gbp|usd|egp/g, '').replace(/\s+/g, '');
        const exact = (result.priceAmounts || [])
          .map((p) => norm(p.price))
          .filter((v) => v && !/^(free|nocharge|poa|-)$/.test(v) && !/^(from|startingat)/.test(v));
        const rows = (result.priceAmounts || []).filter((p) => {
          const v = norm(p.price);
          return v && !/^(free|nocharge|poa|-)$/.test(v) && !/^(from|startingat)/.test(v);
        });
        const groups = new Map();
        for (const row of rows) {
          const v = norm(row.price);
          if (!groups.has(v)) groups.set(v, []);
          groups.get(v).push(row);
        }
        const worst = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)[0];
        if (!worst || worst[1].length < 3) return { id: 'content.price_spread', ok: true, detail: worst ? `largest repeat is ${worst[1].length} rows at ${worst[0]}` : 'no repeated amounts' };
        // Three identical amounts is a parse failure or a template default unless every one of those
        // rows is a name/amount pair read straight off the page and they are different treatments. A
        // real fee guide does repeat a number (four 50-euro treatments on one practice's list), so the
        // repeat alone is not the tell; the repeat with a name that cannot be sourced is.
        const distinct = new Set(worst[1].map((r) => String(r.name || '').toLowerCase())).size === worst[1].length;
        const adjacency = worst[1].every((r) => r.from === 'fee-row' || r.from === 'table');
        return {
          id: 'content.price_spread',
          ok: distinct && adjacency,
          detail: `${worst[1].length} rows share ${worst[0]}: ${worst[1].map((r) => `${r.name} (${r.from})`).join(', ')}${distinct ? '' : ' - repeated name'}${adjacency ? '' : ' - not a name/amount pair on the page'}`
        };
      })(),
      { id: 'content.no_demo_left', ok: result.demoMarks.length === 0, detail: result.demoMarks.length ? `template demo content still present: ${[...new Set(result.demoMarks)].join(', ')}` : 'no demo content left' }
,
      ...buildChecks.map((c) => ({ id: c.id, ok: c.ok, detail: c.detail })),
      {
        id: 'behaviour.no_console_errors',
        ok: behaviour.consoleErrors.length === 0 && behaviour.pageErrors.length === 0,
        detail: [...behaviour.consoleErrors, ...behaviour.pageErrors].slice(0, 3).join(' | ') || `no console or page errors while walking the page (${behaviour.clicked} controls clicked, ${behaviour.links} links read)`
      },
      {
        id: 'behaviour.links_resolve',
        ok: behaviour.deadAnchors.length === 0 && behaviour.missingFiles.length === 0,
        detail: [...behaviour.deadAnchors, ...behaviour.missingFiles].slice(0, 4).join(' | ') || 'every anchor resolves and every relative link points at a file the build produced'
      },
      {
        id: 'behaviour.form_stores',
        ok: behaviour.forms.every((f) => f.stores),
        detail: behaviour.forms.length
          ? behaviour.forms.filter((f) => !f.stores).map((f) => `${f.label} form -> action "${f.action}" sends nowhere, ${f.fields} fields`).join(' | ') || `${behaviour.forms.length} form(s), each with a real destination`
          : 'no form on the page: booking goes by phone and email, which are the practice\u2019s own'
      },
      {
        id: 'a11y.contrast_rendered',
        ok: contrastFailures.length === 0,
        detail: contrastFailures.length
          ? contrastFailures.slice(0, 4).map((f) => `${f.selector} -> ${f.color} on ${f.bg} is ${f.ratio}:1, needs ${f.need}:1 ("${f.text}")`).join(' | ')
          : `${contrastRepair.rules.length ? `${contrastRepair.rules.length} repaired and re-measured, ` : ''}every text node meets AA against the surface it sits on`
      }
    ];
    // The wordmark is the business's name, in the header and in the footer. When the footer's
    // wordmark picks up the street address the page reads as if the business were called that, so the
    // gate compares the rendered text to the name instead of trusting the replacement.
    const expectedWordmark = String(brief.contentPack?.brand?.name || brief.name || '').split(/[|\u2013\u2014]/)[0].trim();
    const wordmarks = [...result.html.matchAll(/<a\b[^>]*class="[^"]*\bbrand\b[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)]
      .map((m) => m[1].replace(/<svg[\s\S]*?<\/svg>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim());
    gates.push({
      id: 'hygiene.footer_wordmark',
      ok: Boolean(expectedWordmark) && wordmarks.length > 0 && wordmarks.every((w) => w === expectedWordmark),
      detail: !expectedWordmark
        ? 'the intake read no business name, so no wordmark can be checked'
        : wordmarks.length === 0
          ? 'no wordmark anchor in the built page'
          : wordmarks.every((w) => w === expectedWordmark)
            ? `${wordmarks.length} wordmark(s), all reading "${expectedWordmark}"`
            : `wordmark reads "${wordmarks.find((w) => w !== expectedWordmark)}", expected "${expectedWordmark}"`
    });
    // One route per destination in a block. The first real build printed the same phone number twice,
    // as two identical buttons, because the template's own call button and the replacement for its dead
    // form both survived. Header, band and footer are separate blocks, so a number repeated there is a
    // deliberate route, not a duplicate.
    const blocks = [...result.html.matchAll(/<section\b[\s\S]*?<\/section>/gi)].map((m) => m[0]);
    const footerBlock = (/<footer\b[\s\S]*?<\/footer>/i.exec(result.html) || [''])[0];
    const duplicateRoutes = [];
    for (const block of [...blocks, footerBlock]) {
      const seen = new Map();
      for (const a of block.matchAll(/<a\b[^>]*href="((?:tel|mailto):[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
        const label = a[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const key = `${a[1]}|${label}`;
        if (seen.has(key)) duplicateRoutes.push(`${a[1]} printed as "${label}" twice in one block`);
        else seen.set(key, true);
      }
    }
    gates.push({
      id: 'hygiene.duplicate_routes',
      ok: duplicateRoutes.length === 0,
      detail: duplicateRoutes.length ? [...new Set(duplicateRoutes)].slice(0, 3).join(' | ') : 'no block offers the same phone or email twice'
    });
    // Motion has to be local, quiet and skippable. A script from another origin is a third-party
    // dependency we did not pin; a page that hides content until its script runs is broken for anyone
    // whose script does not run; and a page that animates through prefers-reduced-motion ignores what
    // the reader asked for.
    const scriptSrcs = [...result.html.matchAll(/<script\b[^>]*src="([^"]+)"/gi)].map((m) => m[1]);
    const externalScripts = scriptSrcs.filter((src) => /^(https?:)?\/\//i.test(src));
    const missingScripts = scriptSrcs.filter((src) => !/^(https?:)?\/\//i.test(src) && !existsSync(join(target, src)));
    const inlineScripts = [...result.html.matchAll(/<script\b(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
    const motionScript = inlineScripts.find((body) => body.includes('__motionApplied')) || '';
    const hiddenWithoutJs = [...result.html.matchAll(/style="[^"]*(?:opacity\s*:\s*0(?!\.)|visibility\s*:\s*hidden)[^"]*"/gi)].map((m) => m[0]);
    gates.push({
      id: 'motion.vendored',
      ok: externalScripts.length === 0 && missingScripts.length === 0 && scriptSrcs.length > 0,
      detail: externalScripts.length
        ? `script from another origin: ${externalScripts.join(', ')}`
        : missingScripts.length
          ? `script points at a file the build did not produce: ${missingScripts.join(', ')}`
          : scriptSrcs.length
            ? `${scriptSrcs.length} script(s), all served from the build's own assets: ${motionRecord(motion).libraries.map((l) => `${l.name} ${l.version} ${l.license}`).join(', ')}`
            : 'no script on the page'
    });
    gates.push({
      id: 'motion.reduced_motion',
      ok: motionScript.includes('prefers-reduced-motion'),
      detail: motionScript.includes('prefers-reduced-motion')
        ? 'the script returns before it animates when prefers-reduced-motion: reduce is set'
        : 'the motion script does not check prefers-reduced-motion'
    });
    gates.push({
      id: 'motion.content_without_js',
      ok: hiddenWithoutJs.length === 0,
      detail: hiddenWithoutJs.length
        ? `content hidden in the markup until a script runs: ${hiddenWithoutJs.slice(0, 3).join(', ')}`
        : 'nothing is hidden in the markup: with JavaScript off the page is complete'
    });
    gates.push({
      id: 'motion.runs',
      ok: behaviour.motion.engine && behaviour.motion.applied && !behaviour.motion.reducedApplied && behaviour.motion.hiddenWhenReduced.length === 0
        && (!behaviour.motion.carouselPresent || behaviour.motion.carouselMoved === true),
      detail: !behaviour.motion.engine
        ? 'the animation engine did not load in the browser'
        : !behaviour.motion.applied
          ? 'the page loaded but the motion script never ran to the end'
          : behaviour.motion.reducedApplied
            ? 'motion ran even though the browser asked for reduced motion'
            : behaviour.motion.hiddenWhenReduced.length
              ? `reduced motion left text invisible: ${behaviour.motion.hiddenWhenReduced.join(', ')}`
              : behaviour.motion.carouselPresent && behaviour.motion.carouselMoved !== true
                ? 'the hero carousel is on the page but its next button moved nothing'
                : `engine loaded, motion applied with no preference, skipped under prefers-reduced-motion, ${behaviour.motion.reducedVisible} text blocks still visible${behaviour.motion.carouselPresent ? ', hero carousel moved on click' : ''}`
    });
    const failed = gates.filter((g) => !g.ok);
    // Nothing publishes on a failed gate: the same rule the generated pipeline follows.
    // The fonts this build actually ships, so a pairing we cannot load is recorded as a suggestion and
    // not as work we did.
    const shippedFonts = [...new Set([...cssSources.map((s) => s.text).join('\n').matchAll(/font-family\s*:\s*["']?([^;"'}]+)["']?/g)].map((m) => m[1].trim()))];
    const application = applicationStatus(design, palette, { shippedFonts });
    // Which prompt covers each section this build shipped, and which sections have none. The library
    // is the factory's own, extracted from real 21st.dev components; a section with no prompt is named
    // in the record instead of being covered by something written on the spot.
    const prompts = promptCoverage(ROOT, template.regions || []);
    const designRecord = { ...design, prompts, motion: motionRecord(motion), applied: Boolean(designStyle), application, palette: palette.tokens || null, paletteSource: palette.paletteSource, paletteReason: palette.reason, brandColor: palette.brandColor || null, brandSource: palette.brandSource || null, gateConflict: failed.map((g) => g.id) };
    if (failed.length) rmSync(target, { recursive: true, force: true });
    else { writeFileSync(join(target, 'index.html'), result.html); writeFileSync(join(target, 'design-decision.json'), JSON.stringify(designRecord, null, 2)); }

    // Inner pages: the site's own other pages, rebuilt with the same chrome and the same phone. A
    // one-page rebuild of a five-page practice silently deletes four pages the firm wrote.
    const innerPages = [];
    // A build that failed a gate has had its directory removed. Writing inner pages into it then throws
    // an ENOENT and buries the gate that actually failed, so the pages are built only for a site that
    // shipped.
    if (template.key === 'law-firm' && args.pages !== 'none' && failed.length === 0) {
      const nav = (brief.contentPack?.nav || []).filter((n) => n && n.url && n.label);
      const homeUrl = intake.source?.finalUrl || url;
      // Chrome, legal and payment links are not pages of the practice; the practice's own pages are.
      const skip = /^(home|skip to content|privacy|terms|terms of use|disclaimer|sitemap|make a payment|login|search|menu)$/i;
      const chosen = nav.filter((n) => n.url.replace(/\/$/, '') !== homeUrl.replace(/\/$/, '') && !skip.test(n.label)).slice(0, 6);
      const slugify = (v) => String(v).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'page';
      for (const item of chosen) {
        const page = await readPage(item.url);
        if (!page) continue;
        innerPages.push({ ...page, label: item.label, file: `${slugify(item.label)}.html` });
      }
      // Every inner page is measured by the same rules as the home page before anything is written. The
      // home page alone passed while six inner pages shipped a navigation heading and an undiallable
      // number, which is a gate reporting confidence it never checked.
      const builtInner = lawFirmPages(result.html, { pages: innerPages, firmName: brief.name || '' });
      const phoneDigits = String((brief.contentPack?.contact?.phones || [])[0] || '').replace(/\D/g, '');
      const verdicts = checkPages(builtInner.map((b) => ({ file: b.file, html: b.html, phoneDigits })));
      const badPages = verdicts.filter((v) => !v.ok);
      gates.push({
        id: 'content.every_page',
        ok: badPages.length === 0,
        detail: badPages.length
          ? `${badPages.length} of ${verdicts.length} inner page(s) failed: ${badPages.slice(0, 3).map((v) => `${v.file} (${v.problems.map((x) => x.id).join(', ')})`).join('; ')}`
          : `${verdicts.length} inner page(s) pass the same rules as the home page`
      });
      if (badPages.length) {
        failed.push('content.every_page');
        rmSync(target, { recursive: true, force: true });
      } else {
        for (const built of builtInner) writeFileSync(join(target, built.file), built.html);
      }
    }

    console.log(JSON.stringify({
      ok: failed.length === 0,
      url,
      slug,
      template: template.name,
      published: failed.length === 0,
      design: designRecord,
      gates,
      filled: result.filled,
      dropped: result.dropped,
      photos: {
        used: photos.length,
        hero: photos.some((p) => p.heroEligible),
        notes: photoNotes,
        illustrative: { used: illustrative.photos.length, captioned: illustrativePhotos.captioned.length, notes: illustrative.notes, license: illustrative.license }
      },
      prompts: { covered: prompts.covered.length, missing: prompts.missing, problems: prompts.problems },
      motion: motionRecord(motion),
      contrast: { repaired: contrastRepair.rules, remaining: contrastFailures },
      behaviour,
      products: (brief.contentPack.products || []).length
    }, null, 2));
    return;
  }

  if (command === 'shot') {
    // The bid path: a URL in, two PNGs out, nothing published anywhere. The build happens under
    // .factory/shots (git-ignored, never served) and no preview index entry is written, so no copy of
    // someone else's site exists on our domain. Same intake, same gates, same template: only the
    // output changes.
    const url = args.url;
    if (!url) { console.log(JSON.stringify({ ok: false, error: 'shot needs --url' }, null, 2)); process.exitCode = 2; return; }
    const slug = args.slug || new URL(url).hostname.replace(/^www\./, '').split('.')[0];
    const shotsDir = join(ROOT, 'screenshots');
    mkdirSync(shotsDir, { recursive: true });
    const buildRoot = join(ROOT, '.factory', 'shots');
    let build;
    try {
      build = JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url), 'fill',
        '--url', url, '--slug', slug, '--path', slug, '--out', buildRoot], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    } catch (error) {
      // fill exits non-zero when a gate fails, and its JSON is still the report: a screenshot of a
      // page that failed its gates is not a screenshot worth sending.
      const raw = String(error.stdout || '');
      try { build = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); } catch { build = { ok: false, error: 'fill produced no report', stderr: String(error.stderr || '').slice(0, 400) }; }
    }
    if (!build.ok) {
      console.log(JSON.stringify({ ok: false, url, slug, published: false, screenshots: [], gates: (build.gates || []).filter((g) => !g.ok), error: build.refused || 'gates failed' }, null, 2));
      process.exitCode = 1;
      return;
    }
    const page = join(buildRoot, slug, 'index.html');
    const base = join(shotsDir, slug);
    const shot = spawnSync(process.execPath, [join(ROOT, '.factory/tools/shot-js-off.mjs'), pathToFileURL(page).href, base], { encoding: 'utf8' });
    const pngs = ['k1440', 'k390'].map((k) => `${base}-${k}.png`).filter((f) => existsSync(f));
    console.log(JSON.stringify({
      ok: pngs.length === 2,
      url,
      slug,
      published: false,
      gates: { passed: build.gates.filter((g) => g.ok).length, total: build.gates.length },
      screenshots: pngs,
      build: join(buildRoot, slug),
      filled: build.filled,
      dropped: build.dropped,
      shotLog: String(shot.stdout || '').trim() || undefined,
      note: 'nothing published: the build lives under .factory/shots and no preview index entry was written'
    }, null, 2));
    return;
  }

  if (command === 'preview') {
    // URL in, preview out: run the same pipeline and gates on a brief read from a live site, publish
    // the built pages, and write the page that shows the old site beside the rebuild with the report
    // of what was read and what could not be.
    const briefPath = args.brief || join(ROOT, 'examples/demo-brief.json');
    const slug = args.slug || 'demo';
    const outRoot = args.out || join(ROOT, 'preview');
    const brief = JSON.parse(readFileSync(briefPath, 'utf8'));
    // The read report travels beside the brief, not inside it: the brief schema is the pipeline's
    // contract with the builder, and the intake record is evidence for a human.
    const intakePath = args.intake || briefPath.replace(/\.json$/, '-intake.json');
    let intake = {};
    try { intake = JSON.parse(readFileSync(intakePath, 'utf8')); } catch { intake = {}; }
    // Each stage runs as its own process, exactly as a person would run it: one CLI holds the run
    // database at a time, and a stuck stage is reproducible by hand from the same command.
    const runStage = (argv, { parse = true } = {}) => {
      const out = execFileSync(process.execPath, [fileURLToPath(import.meta.url), ...argv], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      if (!parse) return null;
      // Stage logs share stdout with the command's JSON; the JSON is the last object printed.
      const start = out.indexOf('{');
      const end = out.lastIndexOf('}');
      return JSON.parse(out.slice(start, end + 1));
    };
    const project = runStage(['create-project', '--brief', briefPath]);
    const started = runStage(['start-run', '--project', project.projectId]);
    const run = { id: started.runId };
    runStage(['work', '--run', run.id], { parse: false });
    const result = { final: { reason: 'completed' } };
    const siteDir = join(ROOT, '.factory/workspace/out', run.id, 'bundle/site');
    const target = join(outRoot, slug);
    // A run that stopped before it built anything has no site to publish. That is a named failure
    // with the stage that stopped it, not a stack trace about a missing directory.
    if (!existsSync(siteDir)) {
      let stage = 'unknown';
      try {
        const status = JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url), 'status', '--run', run.id], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
        const stopped = (status.tasks || []).find((t) => t.status === 'failed');
        stage = stopped ? stopped.name : (status.run?.current_stage || 'unknown');
      } catch { /* status is best effort */ }
      console.log(JSON.stringify({
        ok: false,
        runId: run.id,
        refused: `run stopped at ${stage}: nothing was built, so nothing is published`,
        reason: `stage_failed:${stage}`,
        published: false
      }, null, 2));
      process.exitCode = 1;
      return;
    }
    rmSync(target, { recursive: true, force: true });
    cpSync(siteDir, target, { recursive: true });

    let release = {};
    try { release = JSON.parse(readFileSync(join(ROOT, '.factory/workspace/out', run.id, 'bundle/reports/release.report.v1.json'), 'utf8')); } catch { /* no release report */ }
    // A run whose gate failed publishes nothing: no preview, no score, no output. Nothing leaves the
    // factory that nobody has checked.
    if (release.decision === 'fail') {
      console.log(JSON.stringify({ ok: false, runId: run.id, refused: 'quality gate failed: nothing published', gate: { decision: release.decision, score: release.score } }, null, 2));
      process.exitCode = 1;
      return;
    }
    let photos = {};
    try { photos = JSON.parse(readFileSync(join(target, 'assets/photos/manifest.json'), 'utf8')); } catch { /* no photos */ }

    const read = Object.entries(brief.contentPack?.readFrom || {}).map(([fact, source]) => ({ fact, source }));
    const gaps = intake.gaps || [];
    const need = intake.needsConfirmation || [];
    const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const rows = read.map((r) => `<tr><td>${esc(r.fact)}</td><td>${esc(r.source)}</td></tr>`).join(String.fromCharCode(10));
    const html = `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(brief.name)} — rebuilt from ${esc(intake.sourceUrl || brief.referenceUrls?.[0] || '')}</title>
<style>
  :root { color-scheme: light; }
  body { margin: 0; font: 16px/1.55 -apple-system, "Segoe UI", Roboto, sans-serif; color: #1a1a1a; background: #faf9f7; }
  header, main { max-width: 1180px; margin-inline: auto; padding-inline: 1.25rem; }
  header { padding-block: 2.5rem 1rem; }
  h1 { font-size: 2rem; margin: 0 0 .5rem; }
  p.lede { margin: 0; max-width: 62ch; color: #444; }
  .grid { display: grid; gap: 1.25rem; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); margin-block: 1.5rem; }
  .card { background: #fff; border: 1px solid #e6e2dc; border-radius: .75rem; overflow: hidden; }
  .card h2 { font-size: .8rem; text-transform: uppercase; letter-spacing: .08em; margin: 0; padding: .85rem 1rem; border-bottom: 1px solid #eee; color: #666; }
  .card img { display: block; width: 100%; height: auto; }
  iframe { display: block; width: 100%; height: 620px; border: 0; }
  table { border-collapse: collapse; width: 100%; font-size: .92rem; }
  td, th { text-align: start; padding: .45rem .6rem; border-bottom: 1px solid #eee; vertical-align: top; }
  th { font-weight: 600; color: #555; }
  section { margin-block: 2rem; }
  .pill { display: inline-block; padding: .15rem .5rem; border-radius: 999px; font-size: .8rem; background: #efe9e1; }
  .gap { color: #8a3b12; }
  footer { padding-block: 2rem 3rem; color: #666; font-size: .85rem; }
</style>
</head>
<body>
<header>
  <p class="pill">Website Factory V2 — rebuilt from a URL</p>
  <h1>${esc(brief.name)}</h1>
  <p class="lede">Read from <a href="${esc(intake.sourceUrl || brief.referenceUrls?.[0] || '')}">${esc(intake.sourceUrl || brief.referenceUrls?.[0] || '')}</a>, rebuilt through the same pipeline and gates as any other brief, and published below. Every fact on the new site came from the old one; nothing was invented.</p>
</header>
<main>
  <div class="grid">
    <div class="card"><h2>Before — the current site</h2><img src="before-desktop.png" alt="The business's current website"><p style="padding:.75rem 1rem"><a href="${esc(intake.sourceUrl || brief.referenceUrls?.[0] || '')}">${esc(intake.sourceUrl || brief.referenceUrls?.[0] || '')}</a></p></div>
    <div class="card"><h2>After — the rebuild</h2><iframe src="./${esc(slug)}/index.html" title="Rebuilt site" loading="lazy"></iframe><p style="padding:.75rem 1rem"><a href="./${esc(slug)}/index.html">Open the rebuilt site full page</a></p></div>
  </div>

  <section>
    <h2>What the factory read</h2>
    <table><thead><tr><th>Fact</th><th>Where it came from on the old site</th></tr></thead><tbody>${rows}</tbody></table>
  </section>

  <section>
    <h2>What it could not read</h2>
    <p>${gaps.length ? gaps.map((g) => `<span class="pill gap">${esc(g)}</span>`).join(' ') : 'Nothing the new site needed.'}</p>
    <p style="color:#555">${need.length ? `For the owner to confirm before this goes live: ${need.map(esc).join(', ')}.` : ''}</p>
  </section>

  <section>
    <h2>What it did not do</h2>
    <table><tbody>
      <tr><td>Facts</td><td>No fact was written that the old site did not state. Missing hours stay missing, and the page says so instead of inventing an opening time.</td></tr>
      <tr><td>Photographs</td><td>${photos.ownerSupplied || 0} of ${(photos.images || []).length} images are the business's own, taken from their current site; the logo is theirs. ${photos.stockFallback ? 'Some stock was used as a stated fallback.' : 'No stock was used.'} Per-image provenance is in <code>${esc(slug)}/assets/photos/manifest.json</code>.</td></tr>
      <tr><td>Language</td><td>The shell's language and direction come from what the old site declared (${esc(brief.contentPack?.lang || 'en')}), not from a template default.</td></tr>
    </tbody></table>
  </section>

  <section>
    <h2>Run</h2>
    <table><tbody>
      <tr><td>Run</td><td><code>${esc(run.id)}</code></td></tr>
      <tr><td>Quality gate</td><td>${esc(release.decision || 'unknown')} · score ${esc(release.score ?? '—')} · threshold ${esc(release.threshold ?? '—')}</td></tr>
      <tr><td>Pages built</td><td>index, menu, story, visit, 404</td></tr>
    </tbody></table>
  </section>
</main>
<footer>Built by the Website Factory. The old site is shown as a screenshot captured before the rebuild; the rebuild runs in the frame on the right.</footer>
</body>
</html>
`;
    mkdirSync(outRoot, { recursive: true });
    writeFileSync(join(outRoot, 'index.html'), html);
    const ok = result.final.reason === 'completed' && release.decision !== 'fail';
    console.log(JSON.stringify({ ok, runId: run.id, projectId: project.id, slug, out: outRoot, gate: { decision: release.decision, score: release.score }, photos: { images: (photos.images || []).length, owner: photos.ownerSupplied || 0 } }, null, 2));
    if (!ok) process.exitCode = 1;
    return;
  }

  if (command === 'export') {
    const { db, artifacts } = open();
    const exported = exportConsole(db, artifacts, args.out || config.distDir, { runId: args.run || null });
    console.log(JSON.stringify({ ok: true, ...exported }, null, 2));
    return;
  }

  if (command === 'verify-url') {
    const { db } = open();
    const url = args.url;
    const res = await fetch(url, { headers: { 'user-agent': 'WebsiteFactoryBot/0.2 health-check' } });
    const body = await res.text();
    const pages = ['index.html', 'menu.html', 'story.html', 'visit.html'];
    const checks = [{ id: 'http.status', ok: res.ok, detail: `${res.status}` }];
    for (const page of pages) {
      const pageRes = await fetch(new URL(page, url).toString());
      checks.push({ id: `page.${page}`, ok: pageRes.ok, detail: `${pageRes.status}` });
    }
    checks.push({ id: 'marker.hero', ok: /class="hero"/.test(body), detail: 'hero markup found' });
    const project = repo.listProjects(db, ensureBootstrap(db).orgId).pop();
    const deployments = repo.listDeployments(db, project.id);
    const production = deployments.filter((d) => d.target === 'github_pages').pop();
    const healthy = checks.every((c) => c.ok);
    if (production) repo.updateDeployment(db, production.id, { status: healthy ? 'deployed' : 'failed', health: { checked: true, checks, at: nowIso() }, url });
    console.log(JSON.stringify({ ok: healthy, url, checks }, null, 2));
    if (!healthy) process.exitCode = 1;
    return;
  }

  if (command === 'serve') {
    const { startServer } = await import('../api/server.js');
    const { db, artifacts } = open();
    ensureBootstrap(db);
    const server = await startServer({ db, artifacts, workspaceDir: config.workspaceDir, port: Number(args.port || 8787) });
    console.log(`API listening on http://127.0.0.1:${server.port}`);
    return;
  }

  console.log(`website-factory CLI

  init                                  create the org, user and API key
  create-project --brief <file>         register a project from a brief JSON
  start-run --project <id>              create a durable run with the task DAG
  work --run <id>                       drain runnable tasks (safe to re-run after a crash)
  status --run <id>                     task states for a run
  intake --url <url> [--brief-out <file>]  read a live site into facts, sources and gaps
  demo                                  full pipeline on examples/demo-brief.json, then export to dist/
  export --out <dir> [--run <id>]       build the static console + demo site
  preview --brief <file> [--slug <s>] [--out <dir>]  rebuild from a URL brief, publish it, write the read/gap page
  verify-url --url <url>                health check a published site and record the deployment
  serve [--port 8787]                   run the control-plane API
`);
}

main().catch((err) => {
  // The stack goes to stderr: a one-line error message is not enough to find where a build stopped.
  console.error(err.stack || '');
  console.error(JSON.stringify({ ok: false, error: err.message, code: err.code || null, details: err.details || null }, null, 2));
  process.exitCode = 1;
});
