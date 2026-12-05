import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const PROBE = new URL('../services/browser-lab/probe.mjs', import.meta.url).pathname;

export async function visualQa(ctx) {
  const source = ctx.upstream('site.source.v1');
  const workspace = ctx.upstream('workspace.manifest.v1');
  const checks = [];
  const screenshots = [];
  const add = (id, ok, detail, severity = 'major') => checks.push({ id, status: ok ? 'pass' : 'fail', detail, severity });

  const pages = source.files.filter((f) => f.path.endsWith('.html') && f.path !== '404.html').map((f) => f.path);
  const outDir = join(ctx.workspace, 'screenshots', ctx.run.id);
  const jobPath = join(ctx.workspace, `probe-${ctx.run.id}-shots.json`);
  writeFileSync(jobPath, JSON.stringify({
    mode: 'shots',
    siteDir: workspace.siteDir,
    outDir,
    pages,
    viewports: [
      { name: 'phone', width: 390, height: 844 },
      { name: 'tablet', width: 820, height: 1180 },
      { name: 'desktop', width: 1440, height: 900 }
    ]
  }, null, 2));

  let probe;
  try {
    const out = execFileSync(process.execPath, [PROBE, jobPath], { cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8', timeout: 300000, stdio: ['ignore', 'pipe', 'pipe'] });
    probe = { ok: true, result: JSON.parse(out) };
  } catch (err) {
    probe = { ok: false, error: String(err.stderr || err.message).slice(0, 600) };
  }

  if (!probe.ok) {
    const missing = /Executable doesn't exist|playwright install|browserType\.launch/i.test(String(probe.error));
    checks.push({
      id: 'visual.browser_unavailable',
      status: 'fail',
      severity: 'critical',
      detail: missing
        ? 'Playwright Chromium is not installed in this image: run npx playwright install --with-deps chromium. No screenshots were captured.'
        : `browser probe failed: ${String(probe.error).slice(0, 300)}`
    });
    const report = { suite: 'visual', status: 'failed', checks, screenshots: [], ranAt: ctx.now(), note: 'لا لقطات: المتصفح غير متاح في هذه الصورة.' };
    const artifact = ctx.emit({ type: 'visual.report.v1', content: report, provenance: { agent: 'visual_qa' } });
    ctx.emit({ type: 'test.report.v1', content: { suite: 'visual', status: 'failed', checks, ranAt: ctx.now() }, provenance: { agent: 'visual_qa' } });
    return { outputArtifactId: artifact.id, summary: 'visual QA failed: no browser available', usage: [{ kind: 'compute', units: 1, costUsd: 0 }] };
  }

  for (const shot of probe.result.screenshots) {
    if (!existsSync(shot.file)) {
      add(`visual.file[${shot.page}@${shot.viewport}]`, false, 'screenshot file missing', 'critical');
      continue;
    }
    const buffer = readFileSync(shot.file);
    const artifact = ctx.emit({
      type: 'screenshot.v1',
      content: buffer,
      mediaType: 'image/png',
      provenance: { agent: 'visual_qa', page: shot.page, viewport: shot.viewport, width: shot.width, height: shot.height }
    });
    screenshots.push({ page: shot.page, viewport: shot.viewport, width: shot.width, height: shot.height, artifactId: artifact.id, bytes: buffer.length });
    add(`visual.captured[${shot.page}@${shot.viewport}]`, buffer.length > 12000, `${buffer.length} bytes captured`);
  }

  for (const result of probe.result.results) {
    const pageName = result.page.split('/').pop();
    add(`visual.overflow[${pageName}@${result.viewport}]`, result.metrics.overflowPx <= 1, `overflow ${result.metrics.overflowPx}px`, result.viewport === 'phone' ? 'critical' : 'major');
    add(`visual.console[${pageName}@${result.viewport}]`, result.consoleErrors.length === 0, result.consoleErrors.join(' | ') || 'no console errors', 'critical');
    add(`visual.content[${pageName}@${result.viewport}]`, result.metrics.bodyTextLength > 400, `${result.metrics.bodyTextLength} visible chars`);
  }

  const failed = checks.filter((c) => c.status === 'fail');
  const report = {
    suite: 'visual',
    status: failed.length ? 'fail' : 'pass',
    checks,
    screenshots,
    viewports: ['phone 390x844', 'tablet 820x1180', 'desktop 1440x900'],
    ranAt: ctx.now()
  };
  const artifact = ctx.emit({ type: 'visual.report.v1', content: report, provenance: { agent: 'visual_qa', screenshots: screenshots.length } });
  ctx.emit({ type: 'test.report.v1', content: { suite: 'visual', status: report.status, checks, ranAt: ctx.now() }, provenance: { agent: 'visual_qa' } });
  ctx.log('visual qa finished', { screenshots: screenshots.length, failed: failed.length });
  return {
    outputArtifactId: artifact.id,
    summary: `${screenshots.length} screenshots at 3 viewports, ${failed.length} failures`,
    usage: [
      { kind: 'compute', units: 1, costUsd: 0 },
      { kind: 'browser.page', units: probe.result.results.length, costUsd: 0 },
      { kind: 'storage.write', units: screenshots.length, costUsd: 0 }
    ]
  };
}
