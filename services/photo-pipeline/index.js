// Photography pipeline. Finds real, licence-clean photographs, records where each came from and
// under which licence, and produces the derivatives a page needs: several widths for srcset, an
// aspect-ratio box, and focal-point crops so the subject survives every crop. Nothing is hotlinked:
// every file the site references is stored beside the site with its provenance in a manifest.

/** Licences we accept, and the ones we refuse even when a source offers them. */
export const LICENCE_RULES = {
  allowed: [/^cc0/i, /public domain/i, /^pd/i, /^cc[- ]by[- ]?sa[- ]?[234]\.0/i, /^cc[- ]by[- ]?[234]\.0$/i, /^cc[- ]by[- ]?[234]\.0[- ]/i],
  refused: [/\bnc\b/i, /non[- ]?commercial/i, /\bnd\b/i, /no[- ]?deriv/i, /fair use/i, /all rights reserved/i]
};

export function licenceVerdict(licence) {
  const text = String(licence || '').trim();
  if (!text) return { ok: false, reason: 'no licence stated' };
  if (LICENCE_RULES.refused.some((re) => re.test(text))) return { ok: false, reason: `licence refuses reuse: ${text}` };
  if (LICENCE_RULES.allowed.some((re) => re.test(text))) return { ok: true, reason: text };
  return { ok: false, reason: `licence not on the allow list: ${text}` };
}

/** Widths a page needs, from phone to desktop. Kept in one place so srcset and files agree. */
export const WIDTHS = [480, 768, 1200, 1600];

/** Aspect boxes the renderer can ask for. */
export const RATIOS = {
  hero: { w: 16, h: 9 },
  portrait: { w: 4, h: 5 },
  square: { w: 1, h: 1 },
  band: { w: 21, h: 9 }
};

/**
 * The crop window for a ratio around a focal point, expressed as fractions of the source.
 * focal = { x: 0..1, y: 0..1 }; default is the visual centre.
 */
export function cropWindow(source, ratio, focal = { x: 0.5, y: 0.5 }) {
  const targetRatio = ratio.w / ratio.h;
  const sourceRatio = source.width / source.height;
  let width = source.width;
  let height = source.height;
  if (sourceRatio > targetRatio) width = Math.round(source.height * targetRatio);
  else height = Math.round(source.width / targetRatio);
  const maxX = source.width - width;
  const maxY = source.height - height;
  const x = Math.max(0, Math.min(maxX, Math.round(maxX * focal.x)));
  const y = Math.max(0, Math.min(maxY, Math.round(maxY * focal.y)));
  return { x, y, width, height, ratio };
}

/** ImageMagick geometry for a crop window. */
export function cropGeometry(window) {
  return `${window.width}x${window.height}+${window.x}+${window.y}`;
}

/** srcset string for one rendered image, from the widths that were actually produced. */
export function srcset(entry, prefix = '') {
  return (entry.derivatives || [])
    .filter((d) => d.kind === entry.primary)
    .map((d) => `${prefix}${d.path} ${d.width}w`)
    .join(', ');
}

/** Alt text that says something, rather than repeating the filename. */
export function altFor(entry, fallback = '') {
  return entry.alt || entry.title || fallback;
}

/** Validate a manifest entry: a page may not reference a photo we cannot prove the rights for. */
export function assertUsable(entry) {
  const verdict = licenceVerdict(entry.licence);
  const problems = [];
  if (!verdict.ok) problems.push(verdict.reason);
  if (!entry.source) problems.push('no source recorded');
  if (!entry.author) problems.push('no author recorded');
  if (!entry.derivatives?.length) problems.push('no derivatives produced');
  return { ok: problems.length === 0, problems };
}

/**
 * Build the manifest the renderer reads from whatever the acquisition step stored.
 * `assets` is a list of { id, title, alt, licence, author, source, sourceUrl, width, height,
 * focal, files: [{ kind, width, path }] }.
 */
export function buildManifest(assets) {
  const usable = [];
  const rejected = [];
  for (const asset of assets) {
    const entry = {
      id: asset.id,
      title: asset.title,
      alt: asset.alt || asset.title,
      licence: asset.licence,
      licenceUrl: asset.licenceUrl || '',
      author: asset.author,
      source: asset.source,
      sourceUrl: asset.sourceUrl,
      width: asset.width,
      height: asset.height,
      focal: asset.focal || { x: 0.5, y: 0.5 },
      derivatives: asset.files || asset.derivatives || [],
      primary: asset.primary || 'hero',
      origin: asset.origin || 'stock'
    };
    // The owner's own pictures are not licensed stock: they belong to the business, and the manifest
    // records where they were taken from instead of a licence verdict.
    const check = entry.origin === 'owner' ? { ok: true } : assertUsable(entry);
    if (check.ok) usable.push(entry);
    else rejected.push({ id: entry.id, problems: check.problems });
  }
  return { images: usable, rejected, widths: WIDTHS };
}
