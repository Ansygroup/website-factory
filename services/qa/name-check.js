// A name printed on a page has to be the name the source printed, character for character. A city with
// a letter changed is the worst thing a firm's own site can show, and nothing else in the build catches
// it: the words are the firm's, the sentence traces to the intake, and only the spelling is wrong. So
// every name the pack carries is looked up on the page, and a near miss is a failure.

const clean = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

function distance(a, b) {
  if (a === b) return 0;
  const m = a.length; const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i += 1) {
    const row = [i];
    for (let j = 1; j <= n; j += 1) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[n];
}

/** Every name the pack carries, checked against the source text and against what the page prints. */
export function checkNames(printed, { sourceText = '', names = [] } = {}) {
  const source = clean(sourceText);
  const page = clean(printed);
  const words = [...new Set(page.split(/[^A-Za-z'’.-]+/).filter((w) => w.length >= 4))];
  const problems = [];
  // Only names of things that are proper nouns: a firm, a person, a town. A practice area can be a
  // menu label ("About", "Team"), and checking those produced a page of noise instead of a finding.
  const GENERIC = /^(?:about|firm|team|staff|areas?|attorney|attorneys|contact|home|services?|practice|law|offices?|people|resources|menu|blog|news|privacy|disclaimer|review|more|read|learn)$/i;
  for (const entry of names) {
    if (entry?.kind && !['firm', 'person', 'office'].includes(entry.kind)) continue;
    const name = String(entry?.name || '').replace(/[\s,.;:]+$/, '').trim();
    if (name.length < 4 || GENERIC.test(name)) continue;
    // A one-word name (a town) is matched against single words on the page; a person's full name is
    // matched whole, then word by word, so "Smilie G. Rogers" is not lost to the initial.
    const parts = name.split(/\s+/).map((w) => w.replace(/[^A-Za-z'’.-]/g, '')).filter((w) => w.length >= 5 && !GENERIC.test(w));
    // A person's full name is printed as one name: if the page carries the surname and drops the rest,
    // the reader is looking at a different person's name.
    if (name.split(/\s+/).length > 1 && !page.includes(name)) {
      const allWords = name.split(/\s+/).map((w) => w.replace(/[^A-Za-z'’.-]/g, '')).filter((w) => w.length >= 3);
      const found = allWords.filter((w) => page.includes(w));
      if (found.length >= 2) {
        problems.push({ name, kind: entry.kind || 'name', detail: `the page prints "${found.join(' ')}", the source says "${name}"` });
        continue;
      }
    }
    const targets = name.split(/\s+/).length === 1 ? [name] : [name, ...parts];
    for (const target of targets) {
      if (page.includes(target)) continue;
      const near = words.find((w) => w.length >= 4 && distance(w.toLowerCase(), target.toLowerCase()) <= 2
        && w[0].toLowerCase() === target[0].toLowerCase());
      if (near) {
        problems.push({ name: target, kind: entry.kind || 'name', detail: `the page prints "${near}", the source says "${target}"` });
      } else if (!source.includes(target) && name.split(/\s+/).length === 1) {
        problems.push({ name: target, kind: entry.kind || 'name', detail: 'printed on the page, not in the source' });
      }
    }
  }
  const seen = new Set();
  return {
    ok: problems.length === 0,
    problems: problems.filter((p) => {
      const key = `${p.name}|${p.detail}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
  };
}

/** The names a law-firm build prints, gathered from the pack it was built from. */
export function namesInPack(brief) {
  const pack = brief?.contentPack || {};
  const names = [];
  const add = (name, kind) => {
    const v = String(name || '').trim();
    if (v.length >= 3 && !names.some((n) => n.name === v)) names.push({ name: v, kind });
  };
  add(pack.brand?.name || brief?.name, 'firm');
  for (const person of pack.people || []) add(person?.name, 'person');
  for (const office of pack.contact?.offices || []) add(office?.label, 'office');
  for (const item of pack.products || []) add(item?.name, 'practice area');
  for (const item of pack.highlights?.items || []) add(item?.title, 'practice area');
  return names;
}
