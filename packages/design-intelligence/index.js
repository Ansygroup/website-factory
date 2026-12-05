// Design intelligence for the creative stage: what the sector asks for, how well a direction fits
// it, and whether a direction is derivative of the reference material. Pure functions, no I/O, so
// the engine can score directions deterministically and the tests can pin the behaviour.

/** Sector profiles: what the visitor's job is, and what the design has to carry for it. */
export const SECTORS = {
  dental: {
    match: ['dentist', 'dental', 'clinic', 'physio', 'orthodont', 'aesthetic', 'طبيب', 'أسنان', 'عيادة'],
    visitorJob: 'decide in one screen whether this is a safe pair of hands, then book',
    trustSignals: ['credentials', 'before-after evidence', 'price transparency', 'easy booking'],
    paletteBias: { lightness: 'light', warmth: 'neutral', maxSaturation: 0.55 },
    typeBias: { display: 'soft-serif', body: 'neutral-sans', minScaleRatio: 1.2, maxScaleRatio: 1.35 },
    structure: ['hero', 'trust', 'services', 'proof', 'booking'],
    density: 'airy',
    motionTolerance: 'low'
  },
  legal: {
    match: ['law', 'legal', 'chambers', 'attorney', 'solicitor', 'محام', 'قانون'],
    visitorJob: 'judge competence and discretion before making contact',
    trustSignals: ['named partners', 'case record', 'bar admissions', 'discretion statement'],
    paletteBias: { lightness: 'either', warmth: 'cool', maxSaturation: 0.4 },
    typeBias: { display: 'high-contrast-serif', body: 'neutral-sans', minScaleRatio: 1.22, maxScaleRatio: 1.4 },
    structure: ['hero', 'practice-areas', 'people', 'record', 'contact'],
    density: 'dense',
    motionTolerance: 'minimal'
  },
  food: {
    match: ['bakery', 'cafe', 'coffee', 'restaurant', 'roastery', 'food', 'مخبز', 'قهوة', 'مطعم', 'محمصة'],
    visitorJob: 'decide it looks worth a trip, then see what to order and when it is open',
    trustSignals: ['product close-ups', 'hours and address', 'origin story', 'prices'],
    paletteBias: { lightness: 'either', warmth: 'warm', maxSaturation: 0.8 },
    typeBias: { display: 'characterful-serif', body: 'humanist-sans', minScaleRatio: 1.25, maxScaleRatio: 1.45 },
    structure: ['hero', 'signature', 'menu', 'story', 'visit'],
    density: 'generous',
    motionTolerance: 'medium'
  },
  automotive: {
    match: ['car dealer', 'dealership', 'automotive', 'motors', 'vehicle', 'سيارات', 'معرض'],
    visitorJob: 'find a specific vehicle and its real price, then book a viewing or a test drive',
    trustSignals: ['stock with prices', 'mileage and year', 'finance terms', 'warranty'],
    paletteBias: { lightness: 'dark', warmth: 'cool', maxSaturation: 0.6 },
    typeBias: { display: 'geometric-sans', body: 'neutral-sans', minScaleRatio: 1.18, maxScaleRatio: 1.32 },
    structure: ['hero', 'search', 'stock', 'finance', 'contact'],
    density: 'dense',
    motionTolerance: 'low'
  },
  saas: {
    match: ['saas', 'software', 'platform', 'app', 'tool', 'api', 'منصة', 'تطبيق'],
    visitorJob: 'understand what it does and whether it fits the stack, then start',
    trustSignals: ['live demo', 'docs', 'pricing', 'security posture'],
    paletteBias: { lightness: 'either', warmth: 'cool', maxSaturation: 0.7 },
    typeBias: { display: 'geometric-sans', body: 'neutral-sans', minScaleRatio: 1.18, maxScaleRatio: 1.3 },
    structure: ['hero', 'how-it-works', 'proof', 'pricing', 'start'],
    density: 'compact',
    motionTolerance: 'medium'
  },
  trades: {
    match: ['plumber', 'electrician', 'builder', 'contractor', 'installer', 'سباك', 'كهربائي', 'مقاول'],
    visitorJob: 'confirm they cover my area and can come soon, then call',
    trustSignals: ['service area', 'response time', 'photos of real work', 'phone number'],
    paletteBias: { lightness: 'light', warmth: 'warm', maxSaturation: 0.65 },
    typeBias: { display: 'sturdy-sans', body: 'neutral-sans', minScaleRatio: 1.2, maxScaleRatio: 1.35 },
    structure: ['hero', 'services', 'area', 'proof', 'call'],
    density: 'plain',
    motionTolerance: 'minimal'
  },
  property: {
    match: ['real estate', 'property', 'estate agent', 'interior', 'architect', 'عقار', 'عقارات'],
    visitorJob: 'judge taste and quality, then browse listings or book a viewing',
    trustSignals: ['photography', 'listing detail', 'credentials', 'viewing request'],
    paletteBias: { lightness: 'either', warmth: 'neutral', maxSaturation: 0.35 },
    typeBias: { display: 'high-contrast-serif', body: 'humanist-sans', minScaleRatio: 1.25, maxScaleRatio: 1.45 },
    structure: ['hero', 'listings', 'approach', 'people', 'contact'],
    density: 'airy',
    motionTolerance: 'low'
  }
};

const DEFAULT_SECTOR = {
  match: [],
  visitorJob: 'decide whether this business does what they need, then act',
  trustSignals: ['what is offered', 'where it is', 'how to reach it'],
  paletteBias: { lightness: 'either', warmth: 'neutral', maxSaturation: 0.7 },
  typeBias: { display: 'any', body: 'neutral-sans', minScaleRatio: 1.18, maxScaleRatio: 1.45 },
  structure: ['hero', 'offer', 'proof', 'contact'],
  density: 'plain',
  motionTolerance: 'low'
};

export function sectorFor(brief) {
  const haystack = `${brief?.industry || ''} ${brief?.business || ''} ${brief?.name || ''}`.toLowerCase();
  let best = null;
  let bestHits = 0;
  for (const [key, profile] of Object.entries(SECTORS)) {
    const hits = profile.match.filter((word) => haystack.includes(word.toLowerCase())).length;
    if (hits > bestHits) { best = key; bestHits = hits; }
  }
  return { key: best || 'general', profile: best ? SECTORS[best] : DEFAULT_SECTOR, matched: bestHits };
}

/* ---------- colour maths ---------- */

function hexToRgb(hex) {
  const h = String(hex || '').replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16) };
}

export function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const ch = [rgb.r, rgb.g, rgb.b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Perceptual-ish distance between two colours, 0 (same) to 1 (opposite). */
export function colourDistance(a, b) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  if (!x || !y) return null;
  const dr = (x.r - y.r) / 255;
  const dg = (x.g - y.g) / 255;
  const db = (x.b - y.b) / 255;
  const d = Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db);
  return Math.min(1, Number(d.toFixed(3)));
}

function saturation(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const max = Math.max(rgb.r, rgb.g, rgb.b) / 255;
  const min = Math.min(rgb.r, rgb.g, rgb.b) / 255;
  if (max === 0) return 0;
  return (max - min) / max;
}

function warmth(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  return (rgb.r - rgb.b) / 255; // positive is warm, negative is cool
}

/* ---------- sector fit ---------- */

/**
 * How well a direction fits the sector's brief. Returns 0..1 with the reasons, so a decision can be
 * explained rather than asserted.
 */
export function scoreFit(direction, sector) {
  const p = sector?.profile || DEFAULT_SECTOR;
  const dna = direction?.dna || {};
  const palette = dna.palette || {};
  const notes = [];
  let score = 0;
  let weight = 0;

  // palette lightness against the sector's bias
  const groundLum = relativeLuminance(palette.ground);
  if (groundLum !== null) {
    const isLight = groundLum > 0.45;
    const bias = p.paletteBias.lightness;
    const ok = bias === 'either' || (bias === 'light' && isLight) || (bias === 'dark' && !isLight);
    score += ok ? 1 : 0.35;
    weight += 1;
    notes.push(ok ? `ground suits a ${bias} sector` : `ground is ${isLight ? 'light' : 'dark'} where the sector expects ${bias}`);
  }

  // warmth of the accent
  const accWarmth = warmth(palette.accent);
  if (accWarmth !== null) {
    const bias = p.paletteBias.warmth;
    const ok = bias === 'neutral' || (bias === 'warm' && accWarmth > -0.05) || (bias === 'cool' && accWarmth < 0.1);
    score += ok ? 1 : 0.5;
    weight += 1;
    notes.push(ok ? `accent temperature fits a ${bias} sector` : `accent is ${accWarmth > 0 ? 'warmer' : 'cooler'} than a ${bias} sector usually reads`);
  }

  // saturation ceiling
  const sat = saturation(palette.accent);
  if (sat !== null) {
    const ok = sat <= p.paletteBias.maxSaturation;
    score += ok ? 1 : Math.max(0, 1 - (sat - p.paletteBias.maxSaturation));
    weight += 1;
    notes.push(ok ? `accent saturation ${sat.toFixed(2)} stays under the sector ceiling` : `accent saturation ${sat.toFixed(2)} exceeds the ${p.paletteBias.maxSaturation} ceiling`);
  }

  // type scale ratio inside the sector's band
  const scale = dna.type?.scale || [];
  if (scale.length > 2) {
    const ratios = scale.slice(1).map((v, i) => v / scale[i]);
    const avg = ratios.reduce((a, b) => a + b, 0) / ratios.length;
    const band = p.typeBias;
    const ok = avg >= band.minScaleRatio && avg <= band.maxScaleRatio;
    score += ok ? 1 : 0.5;
    weight += 1;
    notes.push(ok ? `scale ratio ${avg.toFixed(2)} sits inside the ${band.minScaleRatio}–${band.maxScaleRatio} band` : `scale ratio ${avg.toFixed(2)} is outside the ${band.minScaleRatio}–${band.maxScaleRatio} band`);
  }

  // motion tolerance
  const dur = dna.motion?.durationMs;
  if (typeof dur === 'number') {
    const limits = { minimal: 180, low: 240, medium: 340, high: 500 };
    const cap = limits[p.motionTolerance] ?? 300;
    const ok = dur <= cap;
    score += ok ? 1 : 0.4;
    weight += 1;
    notes.push(ok ? `${dur}ms motion fits a ${p.motionTolerance} tolerance` : `${dur}ms motion is more than a ${p.motionTolerance} tolerance allows`);
  }

  // structural coverage: does the direction's composition carry the sector's sections?
  const skeleton = (dna.structure || direction?.structure || []).map(String);
  if (skeleton.length && p.structure.length) {
    const covered = p.structure.filter((section) => skeleton.includes(section)).length;
    const ratio = covered / p.structure.length;
    score += ratio;
    weight += 1;
    notes.push(`${covered} of ${p.structure.length} sections the sector needs are in the composition`);
  }

  const fit = weight ? Number((score / weight).toFixed(3)) : 0;
  return { fit, notes, sector: sector?.key || 'general' };
}

/* ---------- originality against the references ---------- */

const DEFAULT_THRESHOLDS = { palette: 0.22, type: 0.6, composition: 0.7 };

/**
 * Compare a direction with the reference evidence. A direction fails when its palette is too close
 * to a reference AND its type pairing or its composition matches as well; any single match is
 * treated as influence, not derivation.
 */
export function originalityCheck(direction, references = [], thresholds = DEFAULT_THRESHOLDS) {
  const dna = direction?.dna || {};
  const palette = dna.palette || {};
  const type = dna.type || {};
  const composition = (dna.structure || direction?.structure || []).map(String);
  const findings = [];

  for (const ref of references) {
    const refPalette = ref?.palette || [];
    const refColours = Array.isArray(refPalette) ? refPalette.filter(Boolean) : Object.values(refPalette).filter(Boolean);
    const ourColours = [palette.ground, palette.ink, palette.accent, palette.muted].filter(Boolean);

    let closest = null;
    for (const a of ourColours) {
      for (const b of refColours) {
        const d = colourDistance(a, b);
        if (d === null) continue;
        if (!closest || d < closest.distance) closest = { a, b, distance: d };
      }
    }

    const paletteClose = closest ? closest.distance <= thresholds.palette : false;

    const refFamilies = (ref?.fonts || ref?.families || []).map((f) => String(f).toLowerCase());
    const ourFamilies = [type.display, type.body].filter(Boolean).map((f) => String(f).toLowerCase());
    const sharedFamilies = ourFamilies.filter((f) => refFamilies.some((r) => r.includes(f) || f.includes(r)));
    const typeClose = refFamilies.length ? sharedFamilies.length / ourFamilies.length >= thresholds.type : false;

    const refStructure = (ref?.structure || ref?.sections || []).map(String);
    let compositionClose = false;
    let overlap = 0;
    if (refStructure.length && composition.length) {
      overlap = composition.filter((s) => refStructure.includes(s)).length / Math.max(composition.length, refStructure.length);
      compositionClose = overlap >= thresholds.composition;
    }

    const derivative = paletteClose && (typeClose || compositionClose);
    findings.push({
      reference: ref?.url || ref?.name || 'reference',
      closestColour: closest,
      paletteClose,
      typeClose,
      sharedFamilies,
      compositionOverlap: Number(overlap.toFixed(2)),
      compositionClose,
      derivative
    });
  }

  return {
    derivative: findings.some((f) => f.derivative),
    findings,
    thresholds,
    verdict: findings.some((f) => f.derivative)
      ? 'near-duplicate of the reference set'
      : findings.length
        ? 'distinct from the reference set'
        : 'no reference material supplied, so originality cannot be tested against one'
  };
}
