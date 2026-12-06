// Build every client preview: preview-kit/clients/*.json -> preview/<slug>/index.html + img/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from './render.mjs';
import { createEvidenceGate } from './evidence.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientsDir = path.join(here, 'clients');
const outRoot = path.join(here, '..', 'preview');

let built = 0;
let rejected = 0;
for (const file of fs.readdirSync(clientsDir).filter((f) => f.endsWith('.json')).sort()) {
  const sourcesFile = path.join(clientsDir, file.replace(/\.json$/, '.sources.md'));
  if (!fs.existsSync(sourcesFile)) {
    console.log(`REJECTED ${file}: no ${path.basename(sourcesFile)} beside it. Every client file ships with the table of where each claim came from.`);
    rejected++;
    continue;
  }
  const raw = JSON.parse(fs.readFileSync(path.join(clientsDir, file), 'utf8'));
  // Numbers must be backed by a link on the business's own site, or they do not ship.
  const { client, dropped } = createEvidenceGate(raw);
  if (dropped.length) {
    console.log(`  evidence gate removed ${dropped.length} claim(s) from ${file}:`);
    for (const d of dropped) console.log(`    - ${d}`);
  }
  const outDir = path.join(outRoot, client.slug);
  fs.mkdirSync(path.join(outDir, 'img'), { recursive: true });

  // Client images can live in clients/<name>/img/ or in the shared assets/<name>/ folder,
  // so a client handed over as a data file plus a photo folder drops in without moving anything.
  const assetName = client.assets || client.slug;
  const assetRoot = path.join(clientsDir, assetName);
  const sharedAssets = path.join(here, 'assets', assetName);
  const assetDir = fs.existsSync(path.join(assetRoot, 'img'))
    ? path.join(assetRoot, 'img')
    : fs.existsSync(sharedAssets)
      ? sharedAssets
      : assetRoot;
  let images = 0;
  if (fs.existsSync(assetDir)) {
    for (const img of fs.readdirSync(assetDir)) {
      if (!/\.(jpe?g|png|webp|avif)$/i.test(img)) continue;
      fs.copyFileSync(path.join(assetDir, img), path.join(outDir, 'img', img));
      images++;
    }
  }

  const html = render(client);
  fs.writeFileSync(path.join(outDir, 'index.html'), html);
  console.log(`built ${client.slug.padEnd(24)} ${String(html.length).padStart(7)} bytes html, ${images} images`);
  built++;
}
console.log(`${built} preview(s) written to ${path.relative(process.cwd(), outRoot) || outRoot}${rejected ? `, ${rejected} rejected for a missing sources file` : ''}`);
