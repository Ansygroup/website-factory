#!/usr/bin/env node
// Acquire real, licence-clean photographs for a generated site.
//
// Source: Wikimedia Commons, because it answers without an API key and states a licence and an
// author for every file. Each download is checked against the allow list, the provenance is written
// next to the files, and derivatives (srcset widths plus focal-point crops) are produced locally so
// the page never hotlinks an image it has not verified.
//
// Usage:
//   node services/photo-pipeline/acquire.js --query "coffee roastery" --out <dir> [--count 3]
import { mkdirSync, writeFileSync, createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { licenceVerdict, cropWindow, cropGeometry, WIDTHS, RATIOS, buildManifest } from './index.js';

const API = 'https://commons.wikimedia.org/w/api.php';
const UA = 'WebsiteFactoryBot/0.2 (+photo acquisition; licence-checked)';

function parseArgs(argv) {
  const out = { count: 3, ratios: ['hero', 'portrait'] };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    const value = argv[i + 1];
    if (key === 'count') out.count = Number(value);
    else if (key === 'ratios') out.ratios = value.split(',');
    else out[key] = value;
  }
  return out;
}

async function search(query, limit) {
  const url = `${API}?action=query&format=json&generator=search`
    + `&gsrsearch=${encodeURIComponent(`filetype:bitmap ${query}`)}&gsrlimit=${limit}&gsrnamespace=6`
    + '&prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=1600';
  const res = await fetch(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`Commons search failed: ${res.status}`);
  const data = await res.json();
  return Object.values(data?.query?.pages || {});
}

function pick(candidates, count) {
  const chosen = [];
  const rejected = [];
  for (const page of candidates) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const meta = info.extmetadata || {};
    const licence = meta.LicenseShortName?.value || '';
    const artist = (meta.Artist?.value || '').replace(/<[^>]+>/g, '').trim();
    const verdict = licenceVerdict(licence);
    if (!verdict.ok || !artist || info.width < 1200) {
      rejected.push({ title: page.title, licence, reason: verdict.ok ? (!artist ? 'no author recorded' : 'source too small') : verdict.reason });
      continue;
    }
    chosen.push({
      id: page.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase(),
      title: page.title.replace(/^File:/, ''),
      licence,
      author: artist,
      source: 'Wikimedia Commons',
      sourceUrl: info.descriptionurl,
      downloadUrl: info.thumburl || info.url,
      width: info.thumbwidth || info.width,
      height: info.thumbheight || info.height
    });
    if (chosen.length >= count) break;
  }
  return { chosen, rejected };
}

async function download(url, path) {
  const res = await fetch(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(path));
}

function derive(original, asset, outDir, ratios) {
  const files = [];
  for (const kind of ratios) {
    const ratio = RATIOS[kind];
    if (!ratio) continue;
    const window = cropWindow({ width: asset.width, height: asset.height }, ratio, asset.focal);
    for (const width of WIDTHS.filter((w) => w <= window.width)) {
      const rel = `images/${asset.id}-${kind}-${width}.jpg`;
      const target = join(outDir, rel);
      const res = spawnSync('magick', [
        original, '-crop', cropGeometry(window), '+repage',
        '-resize', `${width}x`, '-strip', '-quality', '82', '-interlace', 'Plane', target
      ], { encoding: 'utf8' });
      if (res.status !== 0) throw new Error(`magick failed for ${rel}: ${res.stderr?.slice(0, 200)}`);
      files.push({ kind, width, path: rel, ratio: `${ratio.w}:${ratio.h}` });
    }
  }
  return files;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.query || !args.out) {
    console.error('usage: acquire.js --query "coffee roastery" --out <dir> [--count 3] [--ratios hero,portrait]');
    process.exit(2);
  }
  mkdirSync(join(args.out, 'images'), { recursive: true });
  mkdirSync(join(args.out, 'originals'), { recursive: true });

  const candidates = await search(args.query, Math.max(args.count * 4, 12));
  const { chosen, rejected } = pick(candidates, args.count);
  const assets = [];

  for (const asset of chosen) {
    const original = join(args.out, 'originals', `${asset.id}.jpg`);
    await download(asset.downloadUrl, original);
    const files = derive(original, asset, args.out, args.ratios);
    assets.push({ ...asset, files, primary: 'hero' });
    console.log(`acquired ${asset.id} (${asset.licence}) → ${files.length} derivatives`);
  }

  const manifest = { ...buildManifest(assets), rejectedSources: rejected, query: args.query, acquiredAt: new Date().toISOString() };
  writeFileSync(join(args.out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`manifest: ${manifest.images.length} usable, ${manifest.rejected.length} rejected, ${rejected.length} sources refused`);
}

main().catch((err) => { console.error(err.message); process.exit(1); });
