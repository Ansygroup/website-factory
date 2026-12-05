import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function workspaceManager(ctx) {
  const root = join(ctx.workspace, 'workspaces', ctx.project.id, ctx.run.id);
  const site = join(root, 'site');
  mkdirSync(site, { recursive: true });
  const manifest = {
    workspaceId: `${ctx.project.id}:${ctx.run.id}`,
    root,
    siteDir: site,
    baseImage: 'node:22-alpine (logical workspace on host)',
    limits: { cpu: '1 core', memoryMb: 1024, diskMb: 512, ttlSeconds: 3600 },
    networkPolicy: 'build writes local files only; no project data leaves the host',
    mounts: ['artifact store (read)', 'workspace (write)'],
    isolation: {
      level: 'per-project, per-run directory + artifact scoping',
      container: false,
      note: 'عزل على مستوى المسار والصلاحيات في هذه المرحلة؛ عزل الحاوية/microVM مسجّل كعمل Phase 3.'
    },
    createdAt: ctx.now()
  };
  writeFileSync(join(root, 'workspace.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const artifact = ctx.emit({ type: 'workspace.manifest.v1', content: manifest, provenance: { agent: 'workspace_manager' } });
  ctx.log('workspace provisioned', { root });
  return { outputArtifactId: artifact.id, summary: 'workspace ready', usage: [{ kind: 'storage.write', units: 1, costUsd: 0 }] };
}
