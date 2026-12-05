// The factory's prompt library, one file per section type, each extracted from real components on
// 21st.dev rather than written from memory. Every file names the components it learned from, when the
// prompt applies, and what it prevents: a prompt without a "when" is a prompt somebody will use in the
// wrong place, and one without a "prevents" is a prompt nobody can argue with.
//
// The library is read, not copied into the page: the build records which prompts cover the sections it
// shipped, so a missing prompt is visible in the build's own record.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const LIST = (value) => (Array.isArray(value) ? value : String(value || '').split('\n')).map((l) => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean);

function parseFrontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!match) return null;
  const fields = {};
  let key = null;
  for (const line of match[1].split('\n')) {
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && key) { (fields[key] = fields[key] || []).push(item[1].trim()); continue; }
    const pair = /^([a-z_-]+):\s*(.*)$/i.exec(line);
    if (pair) { key = pair[1]; fields[key] = pair[2].trim(); }
  }
  return { fields, body: match[2].trim() };
}

/** Every prompt in the library, parsed. A malformed file is reported, never skipped silently. */
export function loadPrompts(root) {
  const dir = join(root, 'knowledge/prompts');
  if (!existsSync(dir)) return { prompts: [], problems: [`no prompt library at ${dir}`] };
  const prompts = [];
  const problems = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const parsed = parseFrontmatter(readFileSync(join(dir, file), 'utf8'));
    if (!parsed) { problems.push(`${file}: no frontmatter`); continue; }
    const { fields, body } = parsed;
    const entry = {
      file,
      section: fields.section || '',
      title: fields.title || '',
      sources: LIST(fields.sources),
      components: LIST(fields.components),
      when: fields.when || '',
      prevents: fields.prevents || '',
      body
    };
    for (const [name, value] of Object.entries({ section: entry.section, when: entry.when, prevents: entry.prevents })) {
      if (!value) problems.push(`${file}: ${name} is empty`);
    }
    if (!entry.sources.some((s) => /21st\.dev/.test(s))) problems.push(`${file}: no 21st.dev source`);
    prompts.push(entry);
  }
  return { prompts, problems };
}

/** The prompt for a section, or null. */
export function promptFor(root, section) {
  return loadPrompts(root).prompts.find((p) => p.section === section) || null;
}

/** The prompt text with the facts filled in. A placeholder with no value is left visible, not blanked. */
export function renderPrompt(prompt, facts = {}) {
  if (!prompt) return '';
  return prompt.body.replace(/\{\{(\w+)\}\}/g, (whole, key) => (facts[key] === undefined || facts[key] === '' ? whole : String(facts[key])));
}

/** Which prompts cover the sections a build shipped, for design-decision.json. */
export function promptCoverage(root, sections = []) {
  const { prompts, problems } = loadPrompts(root);
  const bySection = new Map(prompts.map((p) => [p.section, p]));
  const covered = sections.filter((s) => bySection.has(s)).map((s) => {
    const p = bySection.get(s);
    return { section: s, file: p.file, sources: p.sources, when: p.when, prevents: p.prevents };
  });
  return {
    covered,
    missing: sections.filter((s) => !bySection.has(s)),
    problems,
    total: prompts.length
  };
}
