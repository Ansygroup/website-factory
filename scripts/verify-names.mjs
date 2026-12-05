#!/usr/bin/env node
// Hold any page against the site it names: every firm name, person and town printed must match the
// source exactly. Used on pages the factory did not generate (the chain page, a landing page), which is
// where a hand-typed name would otherwise go out with nothing checking it.
import { readFileSync } from 'node:fs';
import { checkNames, namesInPack } from '../services/qa/name-check.js';
import { briefFromFacts } from '../services/site-intake/extract.js';
import { intakeUrl } from '../services/site-intake/fetch-site.js';

const [,, pagePath, sourceUrl] = process.argv;
if (!pagePath || !sourceUrl) {
  console.error('usage: node scripts/verify-names.mjs <page.html> <source-url>');
  process.exit(2);
}
const printed = readFileSync(pagePath, 'utf8');
const intake = await intakeUrl(sourceUrl);
const names = namesInPack(intake.brief);
const verdict = checkNames(printed, { sourceText: intake.html || '', names });
console.log(JSON.stringify({ page: pagePath, source: sourceUrl, names: names.length, ...verdict }, null, 2));
process.exit(verdict.ok ? 0 : 1);
