import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export async function monitor(ctx) {
  const source = ctx.upstream('site.source.v1');
  const workspace = ctx.upstream('workspace.manifest.v1');
  const preview = ctx.upstream('preview.manifest.v1');
  const checks = [];

  const sitemapPath = join(workspace.siteDir, 'sitemap.xml');
  const sitemap = existsSync(sitemapPath) ? readFileSync(sitemapPath, 'utf8') : '';
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  checks.push({ id: 'monitor.sitemap', status: urls.length === source.pages.length ? 'pass' : 'fail', detail: `${urls.length} urls for ${source.pages.length} pages` });
  checks.push({ id: 'monitor.preview_available', status: existsSync(join(workspace.siteDir, 'index.html')) ? 'pass' : 'fail', detail: 'index.html present' });
  checks.push({ id: 'monitor.production_health', status: 'skip', detail: 'production URL is not published yet; health check runs after CI publish' });

  const report = {
    status: 'pending_external',
    plannedUrl: preview.production.url,
    checks,
    note: 'لا يمكن إعلان «منشور» قبل تأكيد المزوّد وفحص الصحة. هذه المرحلة تسلّم معاينة محلية جاهزة للنشر.',
    pages: source.pages,
    nextActions: ['تشغيل CI على GitHub لنشر الموقع', 'فحص الصحة على الرابط العام ثم تحديث حالة النشر'],
    ranAt: ctx.now()
  };
  const artifact = ctx.emit({ type: 'monitoring.report.v1', content: report, provenance: { agent: 'monitoring' } });
  return { outputArtifactId: artifact.id, summary: 'monitoring prepared; production health pending publish', usage: [{ kind: 'compute', units: 1, costUsd: 0 }] };
}
