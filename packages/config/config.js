import { join, resolve } from 'node:path';

export function loadConfig(root = process.cwd()) {
  const base = resolve(root);
  const dir = join(base, '.factory');
  return {
    root: base,
    factoryDir: dir,
    dbPath: join(dir, 'factory.db'),
    artifactRoot: join(dir, 'artifacts'),
    workspaceDir: join(dir, 'workspace'),
    distDir: join(base, 'dist'),
    bootstrapPath: join(dir, 'bootstrap.json'),
    migrationsDir: join(base, 'infra', 'migrations')
  };
}
