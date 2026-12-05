// Photo curation: gives a generated site real photography instead of an empty grey box.
//
// It asks Wikimedia Commons for images that match the brief's business and industry, keeps only
// those whose licence allows reuse, downloads them once, and writes the derivatives and the
// provenance manifest into the site workspace so the renderer can reference them locally.
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parseBrief } from './lib.js';
import { licenceVerdict, cropWindow, cropGeometry, WIDTHS, RATIOS, buildManifest } from '../services/photo-pipeline/index.js';

const ROOT = new URL('..', import.meta.url).pathname;
const API = 'https://commons.wikimedia.org/w/api.php';
const UA = 'WebsiteFactoryBot/0.2 (+site photography; licence-checked)';
const TIMEOUT_MS = 15_000;

/** Queries derived from the brief, most specific first. */
export function photoQueries(brief) {
  const industry = String(brief?.industry || '').toLowerCase();
  const business = String(brief?.business || '');
  const queries = [];
  const add = (q) => { if (q && !queries.includes(q)) queries.push(q); };
  if (/coffee|roastery|قهوة/.test(industry + business)) { add('coffee roastery'); add('coffee beans roasting'); add('espresso machine'); add('coffee shop interior'); }
  if (/bakery|مخبز/.test(industry + business)) add('bakery bread');
  if (/restaurant|مطعم/.test(industry + business)) add('restaurant interior');
  if (/dental|clinic|أسنان|عيادة/.test(industry + business)) add('dental clinic');
  if (/law|legal|محام/.test(industry + business)) add('law office interior');
  if (/car|automotive|سيارات/.test(industry + business)) add('car dealership showroom');
  if (/real estate|property|عقار/.test(industry + business)) add('apartment interior');
  add(industry.split(/[ ,/]+/).slice(0, 2).join(' '));
  return queries.filter(Boolean).slice(0, 5);
}

async function withTimeout(promise, ms) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

async function search(query, limit) {
  const url = `${API}?action=query&format=json&generator=search`
    + `&gsrsearch=${encodeURIComponent(`filetype:bitmap ${query}`)}&gsrlimit=${limit}&gsrnamespace=6`
    + '&prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=1600';
  const res = await withTimeout(fetch(url, { headers: { 'user-agent': UA } }), TIMEOUT_MS);
  if (!res.ok) throw new Error(`Commons search ${res.status}`);
  const data = await res.json();
  return Object.values(data?.query?.pages || {});
}

// Commons metadata often carries boilerplate instead of a name. A credit line is only useful, and
// only satisfies the licence, when it names someone: keep the name, drop the rest.
export function cleanAuthor(raw) {
  const text = String(raw || '')
    .replace(/No machine-readable author provided\.?/gi, '')
    .replace(/assumed \(based on copyright claims\)\.?/gi, '')
    .replace(/~commonswiki/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:]+|[\s.,;:]+$/g, '');
  if (!text || /^(unknown|anonymous|n\/a)$/i.test(text)) return '';
  return text;
}

function evaluate(pages, want) {
  const chosen = [];
  const refused = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const meta = info.extmetadata || {};
    const licence = meta.LicenseShortName?.value || '';
    const author = cleanAuthor((meta.Artist?.value || '').replace(/<[^>]+>/g, ''));
    // Commons still hands out http:// deed links for the older licences; the deeds are served over
    // https, and a page that links plain http fails the build's own mixed-content check.
    const licenceUrl = String(meta.LicenseUrl?.value || '').replace(/^http:\/\//, 'https://');
    const verdict = licenceVerdict(licence);
    if (!verdict.ok || !author || info.width < 1200) {
      refused.push({ title: page.title, licence, reason: verdict.ok ? (!author ? 'no author recorded' : 'source too small') : verdict.reason });
      continue;
    }
    chosen.push({
      id: page.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase(),
      title: page.title.replace(/^File:/, ''),
      licence,
      licenceUrl,
      author,
      source: 'Wikimedia Commons',
      sourceUrl: info.descriptionurl,
      downloadUrl: info.thumburl || info.url,
      width: info.thumbwidth || info.width,
      height: info.thumbheight || info.height
    });
    if (chosen.length >= want) break;
  }
  return { chosen, refused };
}

function identify(path) {
  const bin = magickBinary();
  if (!bin) return null;
  const res = spawnSync(bin, ['identify', '-format', '%w %h', path], { encoding: 'utf8' });
  const [width, height] = String(res.stdout || '').trim().split(/\s+/).map(Number);
  return width > 0 && height > 0 ? { width, height } : null;
}

/**
 * How much a picture actually varies. A flat colour block (a placeholder, a colour swatch, a spacer)
 * has almost no variation, and shipping it as a photograph is how a rebuild ends up with orange
 * squares in a gallery.
 */
function colourSpread(path) {
  const bin = magickBinary();
  if (!bin) return null;
  const res = spawnSync(bin, [path, '-colorspace', 'gray', '-format', '%[fx:standard_deviation]', 'info:'], { encoding: 'utf8' });
  const value = Number(String(res.stdout || '').trim());
  return Number.isFinite(value) ? value : null;
}

/**
 * How much hard edge detail a picture carries. A photograph of a room or a person sits low; a
 * magazine cover, a press clipping or a screenshot of a review is mostly type, and type is all edge.
 * Measured from the pixels, because alt text is written by whoever built the old site.
 */
function edgeDensity(path) {
  const bin = magickBinary();
  if (!bin) return null;
  const res = spawnSync(bin, [path, '-colorspace', 'gray', '-edge', '1', '-format', '%[fx:standard_deviation]', 'info:'], { encoding: 'utf8' });
  const value = Number(String(res.stdout || '').trim());
  return Number.isFinite(value) ? value : null;
}

async function download(url, path) {
  const res = await withTimeout(fetch(url, { headers: { 'user-agent': UA } }), TIMEOUT_MS);
  if (!res.ok) throw new Error(`download ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(path));
}

// ImageMagick 7 installs `magick`, 6 installs `convert`; CI and laptops differ, so probe once.
let cachedMagick;
function magickBinary() {
  if (cachedMagick !== undefined) return cachedMagick;
  cachedMagick = ['magick', 'convert'].find((bin) => spawnSync(bin, ['-version'], { encoding: 'utf8' }).status === 0) || null;
  return cachedMagick;
}

function derive(original, asset, outDir) {
  const bin = magickBinary();
  if (!bin) return { files: [], problem: 'no image tooling (magick/convert) on this host' };
  const files = [];
  for (const kind of ['hero', 'portrait']) {
    const ratio = RATIOS[kind];
    const window = cropWindow({ width: asset.width, height: asset.height }, ratio, { x: 0.5, y: 0.5 });
    // A small owner photograph has no rung on the ladder. Ship one copy at the size it actually is
    // rather than upscaling a real picture into a blurry one.
    const widths = WIDTHS.filter((w) => w <= window.width);
    if (!widths.length && window.width >= 120) widths.push(Math.round(window.width));
    for (const width of widths) {
      const rel = `images/${asset.id}-${kind}-${width}.jpg`;
      const res = spawnSync(bin, [original, '-crop', cropGeometry(window), '+repage', '-resize', `${width}x`, '-strip', '-quality', '82', '-interlace', 'Plane', join(outDir, rel)], { encoding: 'utf8' });
      if (res.status !== 0) continue;
      files.push({ kind, width, path: rel, ratio: `${ratio.w}:${ratio.h}` });
    }
  }
  return { files, problem: files.length ? null : 'derivative step produced no files' };
}

export async function photoCurator(ctx) {
  const brief = parseBrief(ctx.project);
  const workspace = ctx.upstream('workspace.manifest.v1');
  const outDir = join(workspace.siteDir, 'assets', 'photos');
  const queries = [];
  const wanted = 6;
  const assets = [];
  const refused = [];
  const notes = [];
  // The owner's own photographs come first: they show the real place, and the business already owns
  // them. Stock is the fallback, and the fallback is stated in the manifest rather than implied.
  const ownerPhotos = (brief?.contentPack?.photos || []).filter((p) => p && p.src).slice(0, wanted);
  const ownerLogoUrl = brief?.contentPack?.logo || brief?.contentPack?.brand?.logo || null;
  let logo = null;

  try {
    mkdirSync(join(outDir, 'images'), { recursive: true });
    mkdirSync(join(outDir, 'originals'), { recursive: true });

    for (const [i, photo] of ownerPhotos.entries()) {
      const id = `owner-${String(i + 1).padStart(2, '0')}`;
      const original = join(outDir, 'originals', `${id}.jpg`);
      try {
        // A brief may point at the owner's files that are already beside the brief (a re-run, or a
        // site whose images we archived). Those are copied, not fetched.
        if (/^https?:/i.test(String(photo.src))) await download(photo.src, original);
        else cpSync(join(ROOT, String(photo.src)), original);
      } catch (err) {
        notes.push(`owner photo ${i + 1} could not be read: ${err.message}`);
        continue;
      }
      // A small picture the business actually published beats a large one we invented. The floor is
      // low enough to keep a real 250px photograph and high enough to drop icons and spacers, and a
      // small image is marked so the build shows it at its own size instead of upscaling it.
      const dims = identify(original);
      const small = Boolean(dims) && Math.max(dims.width, dims.height) < 900;
      if (!dims || Math.max(dims.width, dims.height) < 150) {
        notes.push(`owner photo ${i + 1} unusable (${dims ? `${dims.width}x${dims.height}` : 'unreadable'})`);
        continue;
      }
      if (small) notes.push(`owner photo ${i + 1} is small (${dims.width}x${dims.height}): shipped at its own size, not upscaled`);
      // A candidate has to be a photograph of the business, at a size worth showing. Taking the
      // largest image on the page is how a barber's hero became a bridal magazine collage, so the
      // decision is measured from the pixels and the dimensions, not from alt text alone.
      // Slot-aware, not one global floor: a hero or a full-width band needs 600px, a gallery or a
      // card can carry the owner's own 250px photograph as long as it is never shown larger than
      // 1.5x its natural width. A real small photograph of the shop beats a sharp stock one.
      const longEdge = Math.max(dims.width, dims.height);
      if (longEdge < 250) {
        notes.push(`owner photo ${i + 1} too small to use (${dims.width}x${dims.height}, floor 250px): left out`);
        continue;
      }
      const density = edgeDensity(original);
      if (density !== null && density > 0.75) {
        notes.push(`owner photo ${i + 1} is mostly type, not a photograph (edge density ${density.toFixed(2)}): left out`);
        continue;
      }
      const spread = colourSpread(original);
      if (spread !== null && spread < 0.03) {
        notes.push(`owner photo ${i + 1} is a flat colour block, not a photograph (spread ${spread.toFixed(3)}): left out`);
        continue;
      }
      const asset = {
        id,
        title: photo.alt || `Owner photo ${i + 1}`,
        alt: photo.alt || '',
        licence: "Owner's own image, published on the business site",
        licenceUrl: photo.src,
        author: 'The business',
        source: 'The business site',
        sourceUrl: photo.src,
        width: dims.width,
        height: dims.height,
        origin: 'owner',
        small
      };
      const { files, problem } = derive(original, asset, outDir);
      if (!files.length) {
        notes.push(`owner photo ${i + 1} derivatives failed: ${problem}`);
        continue;
      }
      // Score what is left: the largest landscape photograph is the best hero, and the rest follow.
      const score = Math.log10(dims.width * dims.height + 1) + (dims.width >= dims.height ? 1 : 0);
      const heroEligible = longEdge >= 600;
      if (!heroEligible) notes.push(`owner photo ${i + 1} is gallery-only (${dims.width}x${dims.height}): never shown above ${Math.round(dims.width * 1.5)}px`);
      assets.push({ ...asset, files, primary: heroEligible ? 'hero' : 'gallery', heroEligible, score });
    }

    // Best hero first: the section renders in this order.
    // Hero-eligible first, then by size: a gallery photograph is never promoted to the hero.
    assets.sort((a, b) => Number(b.heroEligible) - Number(a.heroEligible) || b.score - a.score);
    assets.forEach((asset) => { delete asset.score; });

    if (ownerLogoUrl) {
      const ext = (String(ownerLogoUrl).match(/\.(png|jpe?g|svg|webp)(?:\?|$)/i) || [, 'png'])[1].toLowerCase().replace('jpeg', 'jpg');
      const rel = `logo.${ext}`;
      try {
        if (/^https?:/i.test(String(ownerLogoUrl))) await download(ownerLogoUrl, join(outDir, rel));
        else cpSync(join(ROOT, String(ownerLogoUrl)), join(outDir, rel));
        logo = { path: `assets/photos/${rel}`, sourceUrl: ownerLogoUrl, source: 'The business site', origin: 'owner' };
      } catch (err) {
        notes.push(`logo download failed: ${err.message}`);
      }
    }
    // No stock fallback, by decision: a stock photograph of the wrong business is worse than no
    // photograph at all, and it is the fastest way to lose a client's trust in the rebuild. When the
    // business has no usable images of its own, the page ships without an image section.
    if (!assets.length) notes.push('no usable images on the business\'s own site: the build ships without photographs rather than with stock');
  } catch (err) {
    notes.push(`photo acquisition unavailable: ${err.message}`);
  }

  // The full-size originals are working files, not site assets: the derivatives and the manifest
  // (source URL, licence, author) are what ship.
  try {
    rmSync(join(outDir, 'originals'), { recursive: true, force: true });
  } catch { /* nothing to clean */ }

  const manifest = {
    ...buildManifest(assets),
    logo,
    ownerSupplied: assets.filter((a) => a.origin === 'owner').length,
    stockFallback: assets.some((a) => a.origin !== 'owner'),
    queries,
    refusedSources: refused.slice(0, 20),
    notes,
    acquiredAt: ctx.now()
  };
  if (!assets.length) manifest.note = 'No usable photograph: the site was built without images rather than with an unverified one.';
  if (manifest.ownerSupplied) manifest.note = `All ${manifest.ownerSupplied} photograph(s) are the owner's own, read from ${brief?.contentPack?.sourceSite || 'their current site'}; no stock was used.`;

  // Keep the manifest next to the images so the export carries the provenance with the pixels.
  try {
    writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  } catch { /* the site dir may not exist yet on a failed run */ }

  const artifact = ctx.emit({
    type: 'photo.set.v1',
    content: manifest,
    provenance: { agent: 'photo_curator', queries, usable: manifest.images.length, refused: refused.length }
  });
  ctx.log('photo curation', { queries, usable: manifest.images.length, refused: refused.length });

  return {
    outputArtifactId: artifact.id,
    summary: `${manifest.images.length} photograph(s): ${manifest.ownerSupplied} from the owner's own site, ${manifest.images.length - manifest.ownerSupplied} licence-checked stock`,
    usage: [{ kind: 'compute', units: 1, costUsd: 0 }]
  };
}

export { existsSync, readFileSync };
