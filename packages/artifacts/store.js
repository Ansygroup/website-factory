import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createArtifactRow, getArtifact, listArtifacts } from '../store/repo.js';

// Content-addressed, immutable artifact store (blueprint 10). The same bytes always land on the
// same path; every metadata row keeps its own provenance so a run can be audited later.
export function createArtifactStore({ db, root }) {
  function save({ projectId, runId = null, type, version = 'v1', content, mediaType = 'application/json', provenance = {}, trust = 'trusted', visibility = 'project' }) {
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
    const sha256 = createHash('sha256').update(buf).digest('hex');
    const rel = join(sha256.slice(0, 2), sha256);
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, buf);
    }
    return createArtifactRow(db, { projectId, runId, type, version, sha256, bytes: buf.length, mediaType, storagePath: rel, provenance, trust, visibility });
  }

  function read(artifact) {
    return readFileSync(join(root, artifact.storage_path));
  }

  function readJson(artifact) {
    return JSON.parse(read(artifact).toString('utf8'));
  }

  return {
    save,
    read,
    readJson,
    get: (id) => getArtifact(db, id),
    list: (filter) => listArtifacts(db, filter)
  };
}
