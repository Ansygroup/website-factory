// Evidence gate for client data files.
//
// The rule: a number on a client page is only allowed if the data file carries the URL
// where that business states it. Anything numeric without a link on the business's own
// domain is removed before the page is rendered, and the build prints what it removed.
// A number about a real company that the company never published is the fastest way to
// lose the client, so this is a gate, not a lint.

const NUMERIC = /\d/;

const normHost = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
};

export function createEvidenceGate(client) {
  const ownerHost = normHost(client.website || `https://${client.source || ''}`);
  const dropped = [];

  // A source counts only when it is a URL on the business's own site.
  const okSource = (url) => {
    const h = normHost(url);
    return Boolean(h && ownerHost && h === ownerHost);
  };

  // Split prose into sentences so one unsourced number does not take out the whole
  // paragraph, but never leaves a dangling half sentence behind.
  const sentences = (text) => String(text).match(/[^.!?]+[.!?]+["')\]]?|[^.!?]+$/g) || [text];

  const cleanProse = (text, item, where) => {
    if (!text || !NUMERIC.test(text)) return text;
    if (okSource(item.source)) return text;
    const kept = sentences(text).filter((s) => !NUMERIC.test(s));
    const removed = sentences(text).length - kept.length;
    dropped.push(`${where}: ${removed} sentence(s) with a number and no source link`);
    return kept.join(' ').trim();
  };

  const cleanItem = (item, where, bodyKeys = ['body']) => {
    if (!item) return item;
    const out = { ...item };
    for (const key of bodyKeys) {
      if (typeof out[key] === 'string') out[key] = cleanProse(out[key], item, `${where}.${key}`);
    }
    if (typeof out.title === 'string' && NUMERIC.test(out.title) && !okSource(item.source)) {
      out.title = out.title.replace(/\s*\b\d[\d,.]*(\+|%|★)?\b\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
      dropped.push(`${where}.title: number without a source link removed`);
    }
    return out;
  };

  // Stat rows and the hero badge are numbers by nature: keep them whole or drop them.
  const cleanStat = (stat, where) => {
    const numeric = NUMERIC.test(`${stat.value} ${stat.label}`);
    if (numeric && !okSource(stat.source)) {
      dropped.push(`${where}: "${stat.value} ${stat.label}" dropped, no source link`);
      return null;
    }
    return stat;
  };

  const out = { ...client };
  out.stats = (client.stats || []).map((s, i) => cleanStat(s, `stats[${i}]`)).filter(Boolean);
  if (client.hero?.badge) {
    const badge = cleanStat(client.hero.badge, 'hero.badge');
    out.hero = { ...client.hero, badge: badge || null };
  }
  out.services = (client.services || []).map((s, i) => cleanItem(s, `services[${i}]`));
  out.reasons = (client.reasons || []).map((r, i) => cleanItem(r, `reasons[${i}]`));
  out.process = (client.process || []).map((p, i) => cleanItem(p, `process[${i}]`));
  out.work = (client.work || []).map((w, i) => cleanItem(w, `work[${i}]`, ['caption']));

  for (const key of ['intro', 'contactNote', 'servicesNote', 'workNote', 'processNote']) {
    if (typeof client[key] === 'string') {
      out[key] = cleanProse(client[key], { source: client[`${key}Source`] }, key);
    }
  }
  for (const key of ['servicesHeading', 'workHeading', 'whyHeading', 'processHeading', 'contactHeading']) {
    if (typeof client[key] !== 'string' || !NUMERIC.test(client[key])) continue;
    if (okSource(client[`${key}Source`])) continue;
    out[key] = client[key].replace(/\s*\b\d[\d,.]*(\+|%|★)?\b\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
    dropped.push(`${key}: number without a source link removed`);
  }
  if (typeof client.headline === 'string' && NUMERIC.test(client.headline) && !okSource(client.headlineSource)) {
    out.headline = client.headline.replace(/\s*\b\d[\d,.]*(\+|%|★)?\b\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
    dropped.push('headline: number without a source link removed');
  }

  return { client: out, dropped, ownerHost };
}
