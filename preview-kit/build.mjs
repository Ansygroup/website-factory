// Build every client preview: preview-kit/clients/*.json -> preview/<slug>/index.html + img/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from './render.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientsDir = path.join(here, 'clients');
const outRoot = path.join(here, '..', 'preview');

let built = 0;
for (const file of fs.readdirSync(clientsDir).filter((f) => f.endsWith('.json')).sort()) {
  const client = JSON.parse(fs.readFileSync(path.join(clientsDir, file), 'utf8'));
  const outDir = path.join(outRoot, client.slug);
  fs.mkdirSync(path.join(outDir, 'img'), { recursive: true });

  const assetRoot = path.join(clientsDir, client.assets || client.slug);
  // Client images live in <client>/img/. Only top-level image files are copied as a fallback.
  const assetDir = fs.existsSync(path.join(assetRoot, 'img')) ? path.join(assetRoot, 'img') : assetRoot;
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
console.log(`${built} preview(s) written to ${path.relative(process.cwd(), outRoot) || outRoot}`);
