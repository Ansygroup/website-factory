const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const bytes = (n) => {
  if (!n && n !== 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / 1024 / 1024).toFixed(2)} MiB`;
};

const shortTime = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
const set = (sel, value) => { const el = $(sel); if (el) el.textContent = value; };
const shortDate = (iso) => (iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

async function boot() {
  const page = document.body.dataset.page || 'home';
  let index;
  try {
    index = await (await fetch('data/index.json')).json();
  } catch (err) {
    set('[data-project-name]', 'No exported run found');
    set('[data-hero-sub]', 'Run `npm run demo` (or `factory export`) to produce data/index.json and data/run.json.');
    return;
  }
  // Two pages, one ledger: the front page is what the factory has published, the run page is the
  // evidence for one run. The front page never waits on run.json, so a rebuild list stays readable
  // even when a run export is missing.
  if (page === 'run') {
    let run;
    try {
      run = await (await fetch('data/run.json')).json();
    } catch (err) {
      set('[data-project-name]', 'No exported run found');
      set('[data-hero-sub]', 'Run `npm run demo` (or `factory export`) to produce data/run.json.');
      return;
    }
    render(index, run);
    return;
  }
  renderHome(index);
}

// The front page: what the factory published, newest first, before any single run's detail.
function renderHome(index) {
  const builds = index.builds || [];
  set('[data-version]', index.version || '0.2.0');
  set('[data-generated]', `exported ${shortDate(index.generatedAt)}`);
  set('[data-build-count]', String(builds.length));
  set('[data-build-total]', String(builds.length));
  set('[data-build-gates]', builds.length && builds.every((b) => b.gate.ok) ? 'all gates pass' : 'see the gates');
  const pages = builds.reduce((n, b) => n + (b.pages?.count || 0), 0);
  set('[data-build-pages]', `${pages} pages published across ${builds.length} site${builds.length === 1 ? '' : 's'}`);
  set('[data-foot-summary]', `${builds.length} rebuilds · ${pages} pages · ${index.org || ''}`);
  set('[data-build-status]', builds.length ? 'live' : 'none');

  renderBuilds(builds, 3);

  const latest = (index.runs || [])[0];
  const link = $('[data-run-link]');
  if (link && latest) link.textContent = `Open the run evidence (${latest.id.slice(0, 12)}, ${latest.status}) →`;
  set('[data-steps]', '');
  const steps = $('[data-steps]');
  if (steps) {
    steps.innerHTML = ['intake: read the live site into facts, sources and gaps',
      'strategy and design: pick the direction the business needs, not the one the template has',
      'build: fill the template with the site\'s own words, photographs and contact details',
      'gates: headings, diallable numbers, every page, names verbatim, noindex',
      'publish: a private path, a concept banner, and a record measured on the HTML that shipped']
      .map((t) => `<li class="step"><span class="step-top"><span class="dot" data-s="succeeded"></span><span class="step-name">${esc(t.split(':')[0])}</span></span><span class="step-meta">${esc(t.slice(t.indexOf(':') + 1).trim())}</span></li>`).join('');
  }
}

// One table for both pages: the rebuilds, newest first, with nothing hidden behind a horizontal scroll.
function renderBuilds(builds, limit = 3) {
  const panel = $('[data-builds-panel]');
  const table = $('[data-builds]');
  if (!panel || !table) return;
  if (!builds.length) { panel.hidden = true; return; }
  panel.hidden = false;
  const row = (b) => `<tr>
      <td><b>${esc(b.business)}</b><br><a href="${esc(b.originalUrl)}" target="_blank" rel="noopener">${esc(String(b.originalUrl).replace(/^https?:\/\//, ''))}</a></td>
      <td class="mono"><a href="${esc(b.rebuildUrl)}" target="_blank" rel="noopener">${esc(b.slug)}</a></td>
      <td class="mono">${b.pages.count}</td>
      <td><span class="pill" data-state="${b.gate.ok ? 'completed' : 'failed'}">${b.gate.ok ? 'pass' : 'fail'}</span>
        <span class="tag">${b.gate.pagesChecked} pages checked</span>${b.gate.ok ? '' : `<br><span class="tag">${esc(b.gate.failed.map((f) => `${f.file}: ${f.ids.join(', ')}`).join(' · '))}</span>`}</td>
      <td class="mono">${esc(shortDate(b.builtAt))}</td>
    </tr>`;
  const head = '<thead><tr><th>Original</th><th>Rebuild</th><th>Pages</th><th>Gates</th><th>Built</th></tr></thead>';
  table.innerHTML = head + `<tbody>${builds.slice(0, limit).map(row).join('')}</tbody>`;
  set('[data-builds-more]', builds.length > limit
    ? `Showing the ${limit} newest of ${builds.length}.`
    : `${builds.length} rebuild${builds.length === 1 ? '' : 's'}, all shown.`);
  const more = $('[data-builds-more]');
  if (more && builds.length > limit) more.innerHTML += ` <a href="archive.html">All ${builds.length} rebuilds →</a>`;
  else if (more) more.innerHTML += ' <a href="archive.html">Archive page →</a>';
}

function render(index, detail) {
  const { run, project, tasks, artifacts, events, approvals, usage, defects, deployments, artifactsData: data, screenshots } = detail;
  const quality = data.quality || {};
  const design = data.design || {};
  const implementation = data.implementation || {};

  $('[data-version]').textContent = index.version || '0.2.0';
  $('[data-run-id]').textContent = run.id.slice(0, 14);
  const pill = $('[data-run-status]');
  pill.textContent = run.status;
  pill.dataset.state = run.status;
  $('[data-foot-run]').textContent = `${run.id} · ${index.org}`;
  $('[data-generated]').textContent = `exported ${shortDate(index.generatedAt)}`;

  $('[data-project-name]').textContent = project.name;
  $('[data-hero-sub]').textContent = `${data.requirements?.pages?.length || 0} pages · design «${design.selectedId || '—'}» · lifecycle ${project.lifecycle} · every claim below comes from a stored artifact.`;

  $('[data-score]').textContent = quality.score != null ? `${quality.score}` : '—';
  $('[data-decision]').textContent = (quality.decision || 'pending').replace(/_/g, ' ');
  $('[data-decision]').style.color = quality.decision === 'pass' ? 'var(--good)' : quality.decision === 'fail' ? 'var(--bad)' : 'var(--warn)';
  $('[data-score-note]').textContent = quality.decision === 'pass_with_warnings'
    ? `${(quality.knownIssues || []).length} known issue(s) disclosed`
    : quality.decision === 'pass' ? 'all hard gates passed' : 'see hard gates';

  const succeeded = tasks.filter((t) => t.status === 'succeeded').length;
  const duration = run.created_at && run.updated_at ? (new Date(run.updated_at) - new Date(run.created_at)) / 1000 : null;
  $('[data-kpis]').innerHTML = [
    ['tasks', `${succeeded}/${tasks.length}`, 'durable nodes succeeded'],
    ['artifacts', `${artifacts.length}`, `${artifacts.filter((a) => a.trust === 'untrusted').length} quarantined as untrusted`],
    ['browser runs', `${(usage.filter((u) => u.kind === 'browser.page').reduce((s, u) => s + u.units, 0))}`, `${screenshots.length} screenshots stored`],
    ['budget', `$${(run.spent_usd ?? 0).toFixed(2)}`, `limit $${(run.budget_limit_usd ?? 0).toFixed(2)} · deterministic provider`],
    ['defects', `${defects.length}`, defects.length ? 'open findings' : 'no open findings'],
    ['wall clock', duration != null ? `${duration.toFixed(1)}s` : '—', 'start to final state']
  ].map(([k, v, d]) => `<div class="kpi"><p class="k">${esc(k)}</p><p class="v">${esc(v)}</p><p class="d">${esc(d)}</p></div>`).join('');

  // One line for how the score is made, so the number is never a black box.
  const weights = Object.entries(quality.breakdown || {}).map(([k, v]) => `${k} ${v.weight}`).join(' · ');
  set('[data-score-formula]', quality.score != null && weights
    ? `Σ suite pass-ratio × weight: ${weights}`
    : '');

  $('[data-pipeline]').innerHTML = tasks.map((task) => `
    <li class="step">
      <span class="step-top"><span class="dot" data-s="${esc(task.status)}"></span><span class="step-name">${esc(task.name)}</span></span>
      <span class="step-meta">${esc(task.role)} · ${esc(task.status)}${task.attempts ? ` · ${task.attempts} attempt${task.attempts > 1 ? 's' : ''}` : ''}</span>
      <span class="step-meta">${esc(task.outputArtifactId ? 'artifact stored' : task.error ? String(task.error).slice(0, 60) : '')}</span>
    </li>`).join('');

  const dna = design.dna || {};
  const palette = dna.palette || {};
  const type = dna.type || {};
  const motion = dna.motion || {};
  $('[data-dna-sub]').textContent = design.rationale ? design.rationale.slice(0, 160) : '';
  $('[data-dna]').innerHTML = `
    <div class="swatches">${Object.entries(palette).map(([name, value]) => `<div class="swatch" style="background:${esc(value)}" title="${esc(name)} ${esc(value)}"><span>${esc(value)}</span></div>`).join('')}</div>
    <div class="dna-rows">
      <div class="dna-row"><span>direction</span><b>${esc(design.selectedId || '—')} ${design.autoSelected ? '(auto-selected)' : ''}</b></div>
      <div class="dna-row"><span>display</span><b>${esc(type.display || '—')}</b></div>
      <div class="dna-row"><span>body</span><b>${esc(type.body || '—')}</b></div>
      <div class="dna-row"><span>type scale</span><b>${esc((type.scale || []).join(' · '))}</b></div>
      <div class="dna-row"><span>space</span><b>unit ${esc(dna.space?.unit ?? '—')} · ${esc((dna.space?.rhythm || []).join('/'))}</b></div>
      <div class="dna-row"><span>motion</span><b>${esc(motion.style || '—')} · ${esc(motion.durationMs ?? '—')}ms · ${esc(motion.easing || '')}</b></div>
      <div class="dna-row"><span>texture</span><b>${esc(dna.texture || '—')}</b></div>
    </div>
    <div class="dna-rows">${(design.scores || []).map((s) => `<div class="dna-row"><span>${esc(s.id)}</span><b>${esc(s.score)} — ${esc(s.notes)}</b></div>`).join('')}</div>`;

  $('[data-gates]').innerHTML = (quality.hardGates || []).map((gate) => `
    <li class="gate" data-ok="${gate.ok}"><i>${gate.ok ? '✓' : '✕'}</i><div>${esc(gate.id)}<small>${esc(gate.detail)}</small></div></li>`).join('') || '<li class="empty">No gate record.</li>';

  $('[data-weights]').innerHTML = Object.entries(quality.breakdown || {}).map(([key, value]) => `
    <div class="weight"><span>${esc(key)}</span><span class="bar"><span style="width:${Math.round((value.ratio || 0) * 100)}%"></span></span><span>${Math.round((value.ratio || 0) * 100)}%</span></div>`).join('');

  const viewports = [...new Set(screenshots.map((s) => s.viewport))];
  if (!screenshots.length) {
    $('[data-shot-tabs]').innerHTML = '';
    $('[data-shots]').innerHTML = '<p class="empty">No screenshots recorded for this run.</p>';
  } else {
    const active = viewports.includes('desktop') ? 'desktop' : viewports[0];
    $('[data-shot-tabs]').innerHTML = viewports.map((vp) => `<button class="tab" role="tab" aria-selected="${vp === active}" data-vp="${esc(vp)}">${esc(vp)}</button>`).join('');
    const paint = (vp) => {
      $('[data-shots]').innerHTML = screenshots.filter((s) => s.viewport === vp).map((shot) => `
        <figure class="shot"><img src="data/shots/${esc(shot.name)}" alt="${esc(shot.page)} at ${esc(shot.viewport)}" loading="lazy"><figcaption>${esc(shot.page)} · ${esc(shot.viewport)} · ${bytes(shot.bytes)}</figcaption></figure>`).join('');
    };
    paint(active);
    $$('.tab').forEach((tab) => tab.addEventListener('click', () => {
      $$('.tab').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      paint(tab.dataset.vp);
    }));
  }

  $('[data-artifacts]').innerHTML = `<thead><tr><th>type</th><th>bytes</th><th>sha256</th><th>trust</th></tr></thead><tbody>${artifacts.map((a) => `
    <tr><td>${esc(a.type)}</td><td class="mono">${bytes(a.bytes)}</td><td class="mono">${esc(a.sha256.slice(0, 10))}…</td><td><span class="tag" data-trust="${esc(a.trust)}">${esc(a.trust)}</span></td></tr>`).join('')}</tbody>`;

  $('[data-usage]').innerHTML = `<thead><tr><th>kind</th><th>units</th><th>cost</th></tr></thead><tbody>${usage.map((u) => `
    <tr><td>${esc(u.kind)}</td><td class="mono">${esc(u.units)}</td><td class="mono">$${Number(u.costUsd || 0).toFixed(4)}</td></tr>`).join('')}</tbody>`;
  const spent = run.spent_usd ?? 0;
  const limit = run.budget_limit_usd ?? 0;
  $('[data-budget]').innerHTML = `
    <span class="bar" style="height:6px"><span style="width:${limit ? Math.min(100, (spent / limit) * 100) : 0}%"></span></span>
    <span>reserved before dispatch, settled on completion · spent $${spent.toFixed(2)} of $${limit.toFixed(2)} · deterministic provider keeps model cost at $0.00</span>`;

  $('[data-approvals]').innerHTML = (approvals || []).map((a) => `
    <li><b>class ${esc(a.actionClass)}</b><span>${esc(a.action)} · ${esc(a.status)} · ${esc(a.decidedBy || 'pending')}</span></li>`).join('') || '<li class="empty">No approval records.</li>';
  $('[data-deployments]').innerHTML = (deployments || []).map((d) => `
    <li><b>${esc(d.target)}</b><span>${esc(d.status)}${d.url ? ` · ${esc(d.url)}` : ''}</span></li>`).join('') || '<li class="empty">No deployments.</li>';

  $('[data-defects]').innerHTML = (defects || []).map((d) => `
    <li><b>${esc(d.severity)}</b><span>${esc(d.kind)} — ${esc(d.summary)}</span></li>`).join('') || '<li class="empty">No defects recorded.</li>';
  const gaps = [...(implementation.gaps || []), ...(data.reference?.gaps || [])];
  $('[data-gaps]').innerHTML = gaps.map((gap) => `<li><b>gap</b><span>${esc(gap)}</span></li>`).join('') || '<li class="empty">No gaps disclosed.</li>';

  $('[data-events]').innerHTML = events.slice(-60).reverse().map((event) => `
    <li class="event"><time>${esc(shortTime(event.at))}</time><span class="type">${esc(event.type)}</span><span class="payload">${esc(JSON.stringify(event.payload).slice(0, 220))}</span></li>`).join('');
}

boot();
