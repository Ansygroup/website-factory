import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from './lib.js';

export async function buildRuntime(ctx) {
  const source = ctx.upstream('site.source.v1');
  const workspace = ctx.upstream('workspace.manifest.v1');
  const checks = [];
  const add = (id, ok, detail, severity = 'major') => checks.push({ id, status: ok ? 'pass' : 'fail', detail, severity });

  let missing = 0;
  let hashMismatch = 0;
  for (const file of source.files) {
    const abs = join(workspace.siteDir, file.path);
    if (!existsSync(abs)) { missing += 1; continue; }
    if (sha256(readFileSync(abs)) !== file.sha256) hashMismatch += 1;
  }
  add('build.files_present', missing === 0, `${source.files.length} files, ${missing} missing`, 'critical');
  add('build.hashes_match', hashMismatch === 0, `${hashMismatch} hash mismatches`, 'critical');

  const html = source.files.filter((f) => f.path.endsWith('.html'));
  add('build.pages_rendered', html.length >= 3, `${html.length} html pages`);

  const css = readFileSync(join(workspace.siteDir, 'assets/styles.css'), 'utf8');
  const openBraces = (css.match(/{/g) || []).length;
  const closeBraces = (css.match(/}/g) || []).length;
  add('build.css_balanced', openBraces === closeBraces, `{ ${openBraces} } ${closeBraces}`, 'critical');

  const js = readFileSync(join(workspace.siteDir, 'assets/site.js'), 'utf8');
  let jsSyntax = true;
  try { new Function(js); } catch { jsSyntax = false; }
  add('build.js_parses', jsSyntax, 'assets/site.js parses as classic script', 'critical');

  const markers = html.filter((page) => /TODO|FIXME|Lorem ipsum/i.test(readFileSync(join(workspace.siteDir, page.path), 'utf8')));
  add('build.no_placeholders', markers.length === 0, markers.map((m) => m.path).join(', ') || 'no placeholders');

  const insecure = html.filter((page) => /(?:src|href)="http:\/\//i.test(readFileSync(join(workspace.siteDir, page.path), 'utf8')));
  add('build.no_insecure_assets', insecure.length === 0, insecure.map((m) => m.path).join(', ') || 'https only');

  const totalBytes = source.files.reduce((sum, f) => sum + f.bytes, 0);
  // A site with real photography carries its images: the budget is page weight, not image weight.
  // CSS weight has its own gate in the quality gate, and every image is a licensed derivative.
  add('build.size_budget', totalBytes < 5000000, `${totalBytes} bytes total (budget 5000000)`);

  const evidence = {
    status: checks.every((c) => c.status === 'pass') ? 'pass' : 'fail',
    checks,
    totals: { files: source.files.length, pages: html.length, bytes: totalBytes },
    ranAt: ctx.now()
  };
  const artifact = ctx.emit({ type: 'build.evidence.v1', content: evidence, provenance: { agent: 'build_runtime' } });
  ctx.log('build verified', { status: evidence.status, checks: checks.length });
  return {
    outputArtifactId: artifact.id,
    summary: `build ${evidence.status}: ${checks.filter((c) => c.status === 'pass').length}/${checks.length} checks`,
    usage: [{ kind: 'compute', units: 1, costUsd: 0 }]
  };
}
