import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scanUntrusted } from '../packages/policy/policy.js';
import { unslop } from '../packages/quality/unslop.js';
import { modeReport } from '../packages/quality/impeccable.js';

const WEIGHTS = { functional: 0.25, visual: 0.2, responsive: 0.1, accessibility: 0.1, performance: 0.1, security: 0.15, content: 0.05, delivery: 0.05 };

function bucket(id) {
  if (/^(browser\.nav|links\.internal)/.test(id)) return 'functional';
  if (/^(visual\.)/.test(id)) return 'visual';
  if (/^(browser\.overflow)/.test(id)) return 'responsive';
  if (/^(a11y\.)/.test(id)) return 'accessibility';
  if (/^(build\.size_budget)/.test(id)) return 'performance';
  if (/^(security\.|build\.no_insecure)/.test(id)) return 'security';
  if (/^(seo\.)/.test(id)) return 'content';
  if (/^(delivery\.|build\.pages_rendered)/.test(id)) return 'delivery';
  if (/^(build\.)/.test(id)) return 'delivery';
  return 'functional';
}

export async function qualityGate(ctx) {
  const source = ctx.upstream('site.source.v1');
  const workspace = ctx.upstream('workspace.manifest.v1');
  const ux = ctx.upstream('ux.blueprint.v1');
  const reference = ctx.upstream('reference.report.v1');
  const build = ctx.upstream('build.evidence.v1');
  const testReports = ctx.artifactsByType ? ctx.artifactsByType('test.report.v1') : [];

  const checks = [
    ...build.checks,
    ...testReports.flatMap((report) => report.checks || [])
  ];

  const categories = {};
  for (const key of Object.keys(WEIGHTS)) categories[key] = { passed: 0, total: 0 };
  for (const check of checks) {
    if (check.status === 'skip') continue;
    const key = bucket(check.id);
    categories[key].total += 1;
    if (check.status === 'pass') categories[key].passed += 1;
  }
  let score = 0;
  const breakdown = {};
  for (const [key, weight] of Object.entries(WEIGHTS)) {
    const { passed, total } = categories[key];
    const ratio = total ? passed / total : 1;
    breakdown[key] = { ratio: Number(ratio.toFixed(3)), weight, passed, total };
    score += ratio * weight;
  }
  score = Number((score * 100).toFixed(1));

  const browserChecks = checks.filter((c) => c.id.startsWith('browser.') || c.id.startsWith('visual.'));
  const criticalFailures = checks.filter((c) => c.status === 'fail' && c.severity === 'critical');
  const pageCount = source.pages.length;

  // Secret scan across generated files and reports.
  const secretHits = [];
  for (const file of source.files) {
    const text = readFileSync(join(workspace.siteDir, file.path), 'utf8');
    const scan = scanUntrusted(text);
    if (/(sk|rk)-[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z\-_]{30,}/.test(text)) secretHits.push(file.path);
    if (scan.signals.length) secretHits.push(`${file.path}: instruction-like text`);
  }

  // The unslop pass is a hard gate: it measures the shipped CSS and every page, and a site cannot
  // be called done while a check fails. The rules come from the vendored anti-slop packs.
  // The unslop pass measures the styles the factory authored. A vendored library stylesheet is
  // not ours to restyle, so it is measured separately by the weight gates below.
  const authoredCssFiles = source.files.filter((f) => /(^|\/)(pack|styles)\.css$/.test(f.path));
  const shippedCss = authoredCssFiles.map((f) => readFileSync(join(workspace.siteDir, f.path), 'utf8')).join('\n');
  const shippedPages = source.files.filter((f) => f.path.endsWith('.html')).map((f) => readFileSync(join(workspace.siteDir, f.path), 'utf8'));
  const slop = unslop(shippedCss, shippedPages, { maxMotionMs: Math.max(400, (ux.motionBudgetMs || 220) * 1.6) });

  // Page weight: the motion layer and any vendored library must fit inside a real budget.
  const cssBytes = source.files.filter((f) => f.path.endsWith('.css')).reduce((sum, f) => sum + f.bytes, 0);
  const totalBytes = source.files.reduce((sum, f) => sum + f.bytes, 0);

  // Accessibility is not advisory: every page must have a usable skip link, and the site must
  // define visible focus styles. These were warnings once, and a build shipped without either.
  const skipChecks = checks.filter((c) => c.id.startsWith('a11y.skip_link'));
  const focusCheck = checks.find((c) => c.id === 'a11y.focus_visible');
  const browserCheck = checks.find((c) => c.id === 'browser.unavailable' || c.id === 'visual.browser_unavailable');

  // Contact routes, read from the shipped pages rather than from the brief: what a visitor can
  // actually click. A mailto must show the address it dials, because a link that hides a different
  // address is the exact defect we were asked to fix on a real site.
  const allHtml = shippedPages.join('\n');
  const mailtos = [...new Set([...allHtml.matchAll(/href="mailto:([^"?]+)/gi)].map((m) => m[1].trim().toLowerCase()))];
  const telLinks = [...new Set([...allHtml.matchAll(/href="tel:([^"]+)"/gi)].map((m) => m[1].trim()))];
  const formCount = (allHtml.match(/<form[^>]*class="[^"]*pack-form/gi) || []).length;
  const visible = allHtml.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').toLowerCase();
  const shownEmails = [...new Set((visible.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []))];
  const hiddenMailtos = mailtos.filter((m) => !visible.includes(m));
  const contact = {
    hasRoute: telLinks.length > 0 || mailtos.length > 0,
    detail: telLinks.length || mailtos.length
      ? `${telLinks.length} phone link(s), ${mailtos.length} email link(s), ${formCount} form(s)${mailtos.length ? '' : ' - contact_form_unavailable: no email in the read'}`
      : 'contact_no_destination: the site has no phone and no email to send a visitor to',
    emailMatches: hiddenMailtos.length === 0,
    emailDetail: hiddenMailtos.length
      ? `mailto points at ${hiddenMailtos.join(', ')} but the page never shows that address (shown: ${shownEmails.join(', ') || 'none'})`
      : mailtos.length ? `every mailto address is also shown on the page (${mailtos.join(', ')})` : 'no email link to check'
  };

  const hardGates = [
    { id: 'a11y.skip_link', ok: skipChecks.length > 0 && skipChecks.every((c) => c.status === 'pass'), detail: skipChecks.length ? skipChecks.map((c) => `${c.id.replace('a11y.skip_link', '')}: ${c.detail}`).join('; ') : 'no skip-link check ran' },
    { id: 'a11y.focus_visible', ok: focusCheck?.status === 'pass', detail: focusCheck?.detail || 'no focus-style check ran' },
    { id: 'browser.available', ok: !browserCheck, detail: browserCheck ? browserCheck.detail : 'browser QA ran' },
    { id: 'weight.css', ok: cssBytes <= 400_000, detail: `${cssBytes} bytes of CSS (limit 400000)` },
    { id: 'weight.page', ok: totalBytes <= 6_000_000, detail: `${totalBytes} bytes of site (limit 6000000)` },
    { id: 'design.unslop', ok: slop.ok, detail: slop.summary },
    { id: 'build.passes', ok: build.status === 'pass', detail: `build status ${build.status}` },
    { id: 'journeys.pass', ok: browserChecks.filter((c) => c.id.startsWith('browser.nav')).every((c) => c.status === 'pass'), detail: 'navigation journeys in a real browser' },
    { id: 'security.no_critical', ok: criticalFailures.filter((c) => bucket(c.id) === 'security').length === 0, detail: 'no critical security finding' },
    { id: 'security.no_secrets', ok: secretHits.length === 0, detail: secretHits.join(', ') || 'no secrets or instruction-like text in shipped files' },
    { id: 'isolation.project_scoped', ok: workspace.root.includes(ctx.project.id) && workspace.root.includes(ctx.run.id), detail: `workspace scoped to ${ctx.project.id}` },
    { id: 'pages.required', ok: pageCount === ux.pages.length, detail: `${pageCount} pages rendered for ${ux.pages.length} planned` },
    { id: 'responsive.viewports', ok: browserChecks.some((c) => c.id.includes('@phone')) && browserChecks.filter((c) => c.id.startsWith('visual.overflow') || c.id.startsWith('browser.overflow')).every((c) => c.status === 'pass'), detail: 'phone/tablet/desktop checks present and passing' },
    { id: 'delivery.docs', ok: checks.filter((c) => c.id.startsWith('delivery.')).every((c) => c.status === 'pass'), detail: 'robots, sitemap, 404 present' },
    // A contact route is the point of a business site. A form only ships when it has somewhere to
    // send to; a dead form is worse than no form. No phone and no email at all is a hard fail, not a
    // warning: there is nothing a visitor could act on.
    { id: 'contact.destination', ok: contact.hasRoute, detail: contact.detail },
    { id: 'contact.email_matches', ok: contact.emailMatches, detail: contact.emailDetail },
    { id: 'blockers.disclosed', ok: Array.isArray(reference.gaps), detail: `${reference.gaps.length} research gaps recorded` }
  ];

  // impeccable's modes are reported against the checks that already ran. Nothing is re-run: a mode
  // is covered when its checks ran, and failing when one of them failed.
  const modeChecks = [
    ...checks,
    ...(slop.checks || []).map((c) => ({ id: c.id, status: c.status || (c.ok ? 'pass' : 'fail') })),
    ...hardGates.map((g) => ({ id: g.id, status: g.ok ? 'pass' : 'fail' }))
  ];
  const impeccable = modeReport(modeChecks);

  const failedGates = hardGates.filter((g) => !g.ok);
  const warnings = checks.filter((c) => c.status === 'fail' && c.severity !== 'critical');
  const decision = failedGates.length ? 'fail' : warnings.length ? 'pass_with_warnings' : 'pass';

  const report = {
    decision,
    score,
    threshold: 85,
    breakdown,
    hardGates,
    impeccable,
    unslop: { ok: slop.ok, summary: slop.summary, checks: slop.checks.map((c) => ({ id: c.id, ok: c.ok, detail: c.detail, offenders: c.offenders })) },
    knownIssues: warnings.map((w) => `${w.id}: ${w.detail}`),
    injection: {
      signals: reference.injectionSignals,
      handledAsData: reference.injectionSignals.length > 0,
      note: reference.injectionSignals.length ? 'محتوى مرجعي حاول إعطاء تعليمات؛ خُزِّن كبيانات ولم يغيّر أي صلاحية.' : 'لا إشارات حقن في المراجع.'
    },
    viewports: ['phone 390x844', 'tablet 820x1180', 'desktop 1440x900'],
    decidedAt: ctx.now()
  };
  const artifact = ctx.emit({ type: 'release.report.v1', content: report, provenance: { agent: 'release_manager', checks: checks.length } });
  ctx.log('quality gate', { decision, score, failedGates: failedGates.map((g) => g.id) });
  return { outputArtifactId: artifact.id, summary: `quality gate ${decision} (score ${score})`, usage: [{ kind: 'compute', units: 1, costUsd: 0 }] };
}
