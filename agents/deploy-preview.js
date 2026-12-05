import { createDeployment } from '../packages/store/repo.js';
import { parseBrief } from './lib.js';

export async function deployPreview(ctx) {
  const source = ctx.upstream('site.source.v1');
  const gate = ctx.upstream('release.report.v1');
  const brief = parseBrief(ctx.project);
  const plannedUrl = (ctx.project.constraints?.publicBaseUrl || '').replace(/\/$/, '');

  const previewDeployment = createDeployment(ctx.db, {
    projectId: ctx.project.id,
    runId: ctx.run.id,
    target: 'local_preview',
    status: gate.decision === 'fail' ? 'blocked' : 'ready',
    url: `file://${source.siteDir}/index.html`,
    health: { checked: false, note: 'preview directory prepared; production publish happens through CI' },
    providerRef: source.siteDir
  });

  const productionDeployment = createDeployment(ctx.db, {
    projectId: ctx.project.id,
    runId: ctx.run.id,
    target: 'github_pages',
    status: gate.decision === 'fail' ? 'blocked' : 'pending',
    url: plannedUrl || null,
    health: { checked: false, note: 'awaiting CI publish and health check' },
    providerRef: 'github-actions:pages'
  });

  const manifest = {
    preview: { path: source.siteDir, pages: source.pages, deploymentId: previewDeployment.id },
    production: {
      target: 'github_pages',
      url: plannedUrl || null,
      deploymentId: productionDeployment.id,
      status: productionDeployment.status,
      requires: 'CI workflow publish + health check; never marked deployed before provider confirmation'
    },
    releasePolicy: 'preview deploy autonomous under class 2; production publish gated and verified',
    brand: brief.name
  };
  const artifact = ctx.emit({ type: 'preview.manifest.v1', content: manifest, provenance: { agent: 'delivery' } });
  ctx.log('preview prepared', { pages: source.pages.length, plannedUrl });
  return { outputArtifactId: artifact.id, summary: `preview ready, production ${productionDeployment.status}`, usage: [{ kind: 'deploy.preview', units: 1, costUsd: 0 }] };
}
