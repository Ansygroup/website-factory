#!/usr/bin/env node
// Record the published rebuilds for the console: each one measured on the HTML it ships.
//
//   node scripts/record-builds.mjs preview/99e7f0-ctattorney preview/265a89-brennanrogers ...
//
// Writes builds/index.json, which the console export reads. The file is committed because the console
// is published from the repository by CI, and a record that only exists on one machine cannot be the
// evidence a visitor sees.
import { writeFileSync, mkdirSync } from 'node:fs';
import { buildRecord, sortBuilds } from '../services/builds/record.js';

const dirs = process.argv.slice(2);
if (!dirs.length) {
  console.error('usage: node scripts/record-builds.mjs <build-dir> [build-dir...]');
  process.exit(2);
}
const builds = sortBuilds(dirs.map((dir) => buildRecord(dir)));
mkdirSync('builds', { recursive: true });
writeFileSync('builds/index.json', `${JSON.stringify({ builds }, null, 2)}\n`);
console.log(JSON.stringify({ written: 'builds/index.json', builds: builds.map((b) => ({ slug: b.slug, pages: b.pages.count, gate: b.gate.ok })) }, null, 2));
