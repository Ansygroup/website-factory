// The unslop pass: a hard, measurable gate over the rendered output.
//
// It reads the CSS a site actually ships and answers one question per check with the offending
// values attached, so a page cannot be called done on taste. Rules follow the anti-slop packs in
// docs/corpus/INVENTORY.json (heydamir/unslop, erkamyaman/unslop-anything, both vendored) and are
// re-expressed here as arithmetic rather than style notes.

const PURE = new Set(['#000', '#000000', '#fff', '#ffffff']);

function hexToRgb(hex) {
  let h = String(hex).replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

function rgbToHex({ r, g, b }) {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

function parseColour(value) {
  const text = String(value || '').trim().toLowerCase();
  if (!text || /^(transparent|currentcolor|inherit|none|initial|unset)$/.test(text)) return null;
  const hex = text.match(/#[0-9a-f]{3,8}\b/);
  if (hex) {
    const raw = hex[0];
    if (raw.length === 9 || raw.length === 5) return { hex: rgbToHex(hexToRgb(raw.slice(0, raw.length === 9 ? 7 : 4))), alpha: 1 };
    return { hex: rgbToHex(hexToRgb(raw)), alpha: 1 };
  }
  const rgb = text.match(/rgba?\(([^)]+)\)/);
  if (rgb) {
    const parts = rgb[1].split(/[,/\s]+/).filter(Boolean).map(Number);
    if (parts.length >= 3) return { hex: rgbToHex({ r: parts[0], g: parts[1], b: parts[2] }), alpha: parts[3] ?? 1 };
  }
  return null;
}

export function luminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const [r, g, b] = [rgb.r, rgb.g, rgb.b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  if (la === null || lb === null) return null;
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
}

/** Declarations from CSS text, keeping the property, value and the selector they sit under. */
export function declarations(css) {
  const out = [];
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let rule;
  while ((rule = ruleRe.exec(css))) {
    const selector = rule[1].trim().split('\n').pop().trim();
    if (/^@(font-face|keyframes|-webkit-keyframes)/.test(selector)) continue;
    for (const decl of rule[2].split(';')) {
      const idx = decl.indexOf(':');
      if (idx === -1) continue;
      const property = decl.slice(0, idx).trim().toLowerCase();
      const value = decl.slice(idx + 1).trim();
      if (property && value) out.push({ selector, property, value });
    }
  }
  return out;
}

const pxValues = (value) => [...String(value).matchAll(/(-?\d*\.?\d+)px/g)].map((m) => Number(m[1]));
const remToPx = (value, base = 16) => {
  const text = String(value);
  // A fluid size (clamp/min/max/vw) resolves to its largest bound; that is the size a desktop sees.
  const source = /clamp\(|min\(|max\(|vw/.test(text) ? text.slice(text.lastIndexOf(',')) : text;
  const rem = [...source.matchAll(/(-?\d*\.?\d+)rem/g)].map((m) => Number(m[1]) * base);
  const px = pxValues(source);
  return [...rem, ...px].map((v) => Math.round(v));
};

/**
 * Run the pass. Returns { ok, checks, offenders } where every check lists what failed.
 * options: { maxPalette, minContrastBody, minContrastLarge, maxFamilies, maxSizes,
 *            minRatio, maxRatio, gridPx, maxRadius, maxMotionMs }
 */
function varResolver(css) {
  const map = new Map();
  for (const d of declarations(css)) if (d.property.startsWith('--')) map.set(d.property, d.value.trim());
  return (value, depth = 0) => {
    const text = String(value);
    const token = text.match(/var\((--[a-z0-9-]+)(?:,\s*([^)]+))?\)/i);
    if (!token || depth > 4) return text;
    const replacement = map.get(token[1]) ?? token[2] ?? '';
    return (value => value)(text.replace(token[0], replacement));
  };
}

export function unslop(css, html = '', options = {}) {
  // html may be one page or every page of the site; the pass measures the site, not one page.
  const pages = Array.isArray(html) ? html : [html];
  const htmlAll = pages.join('\n');
  const o = {
    maxPalette: 6, minContrastBody: 4.5, minContrastLarge: 3, maxFamilies: 2, maxSizes: 8,
    minRatio: 1.15, maxRatio: 1.55, gridPx: 4, maxRadius: 2, maxMotionMs: 400, ...options
  };
  const inlineDecls = [];
  for (const m of htmlAll.matchAll(/style="([^"]*)"/g)) {
    for (const decl of m[1].split(';')) {
      const idx = decl.indexOf(':');
      if (idx === -1) continue;
      inlineDecls.push({ selector: 'inline', property: decl.slice(0, idx).trim().toLowerCase(), value: decl.slice(idx + 1).trim() });
    }
  }
  const decls = [...declarations(css), ...inlineDecls];
  const expand = varResolver(css);
  const checks = [];
  const push = (id, ok, detail, offenders = []) => checks.push({ id, ok, detail, offenders: offenders.slice(0, 12) });

  // 1. palette size, counting solid colours only (alpha variants are lines and shadows)
  const solid = new Map();
  for (const d of decls) {
    if (!/^(color|background|background-color|border-color|fill|stroke|outline-color)$/.test(d.property)) continue;
    const colour = parseColour(d.value);
    if (!colour || colour.alpha < 0.999) continue;
    solid.set(colour.hex, (solid.get(colour.hex) || 0) + 1);
  }
  const palette = [...solid.keys()].sort();
  push('palette.count', palette.length <= o.maxPalette,
    `${palette.length} solid colours (limit ${o.maxPalette})`, palette.length > o.maxPalette ? palette : []);

  // 2. spacing on the grid
  const spacingProps = /^(margin|margin-(top|right|bottom|left|inline|block)(-(start|end))?|padding|padding-(top|right|bottom|left|inline|block)(-(start|end))?|gap|row-gap|column-gap|inset|top|right|bottom|left)$/;
  const offGrid = [];
  for (const d of decls) {
    if (!spacingProps.test(d.property)) continue;
    for (const px of pxValues(expand(d.value))) {
      if (px === 0) continue;
      if (Math.abs(px) % o.gridPx !== 0) offGrid.push(`${d.selector} { ${d.property}: ${d.value} }`);
    }
  }
  push('spacing.grid', offGrid.length === 0, offGrid.length ? `${offGrid.length} values off the ${o.gridPx}px grid` : `every spacing value is a multiple of ${o.gridPx}`, offGrid);

  // 3. families, sizes and the scale ratio
  const families = new Set();
  for (const d of decls) {
    if (d.property !== 'font-family') continue;
    const first = d.value.split(',')[0].replace(/['"]/g, '').trim().toLowerCase();
    if (first && !/^(inherit|initial|unset)$/.test(first)) families.add(first);
  }
  push('type.families', families.size <= o.maxFamilies,
    `${families.size} families (limit ${o.maxFamilies})`, families.size > o.maxFamilies ? [...families] : []);

  const sizes = [...new Set(decls.filter((d) => d.property === 'font-size').flatMap((d) => remToPx(expand(d.value))))].sort((a, b) => a - b);
  push('type.sizes', sizes.length <= o.maxSizes, `${sizes.length} distinct sizes (limit ${o.maxSizes})`, sizes.length > o.maxSizes ? sizes.map((s) => `${s}px`) : []);

  const ratios = sizes.slice(1).map((s, i) => Number((s / sizes[i]).toFixed(2)));
  const offBand = ratios.filter((r) => r < o.minRatio || r > o.maxRatio);
  push('type.ratio', offBand.length === 0,
    ratios.length ? `steps ${ratios.join(', ')} against a ${o.minRatio}–${o.maxRatio} band` : 'single size, no scale to judge',
    offBand.map((r) => `step ${r}`));

  // 4. contrast: the declared text colour against the declared ground
  const rootVars = new Map();
  for (const d of decls) if (d.property.startsWith('--')) rootVars.set(d.property, d.value.trim());
  const resolve = (value) => {
    const token = String(value).match(/var\((--[a-z0-9-]+)/i);
    if (token) return parseColour(rootVars.get(token[1]) || '');
    return parseColour(value);
  };
  const bodyDecls = decls.filter((d) => /(^|,\s*)body\b/.test(d.selector));
  const bodyGround = bodyDecls.filter((d) => /^background(-color)?$/.test(d.property)).map((d) => resolve(d.value)).find((c) => c && c.alpha > 0.9);
  const bodyInk = bodyDecls.filter((d) => d.property === 'color').map((d) => resolve(d.value)).find((c) => c && c.alpha > 0.9);
  const tokenGround = resolve(rootVars.get('--ground') || rootVars.get('--paper') || rootVars.get('--bg') || '');
  const tokenInk = resolve(rootVars.get('--ink') || rootVars.get('--text') || '');
  const byProp = (names) => decls.filter((d) => names.includes(d.property)).map((d) => resolve(d.value)).filter((c) => c && c.alpha > 0.9);
  const ground = bodyGround?.hex || tokenGround?.hex || byProp(['background', 'background-color'])[0]?.hex || '#ffffff';
  const ink = bodyInk?.hex || tokenInk?.hex || byProp(['color'])[0]?.hex || '#000000';
  const ratio = contrast(ink, ground);
  push('contrast.body', ratio !== null && ratio >= o.minContrastBody,
    `text ${ink} on ${ground} is ${ratio}:1 (floor ${o.minContrastBody})`, ratio !== null && ratio < o.minContrastBody ? [`${ink} on ${ground} = ${ratio}:1`] : []);

  const accentToken = resolve(rootVars.get('--accent') || '');
  const accents = [accentToken?.hex, ...byProp(['background', 'background-color']).map((c) => c.hex)].filter((hex) => hex && hex !== ground);
  if (accents.length) {
    const accentRatio = contrast(ground, accents[0]);
    push('contrast.accent', accentRatio !== null && accentRatio >= o.minContrastLarge,
      `accent ${accents[0]} against ${ground} is ${accentRatio}:1 (floor ${o.minContrastLarge})`);
  }

  // 4c. control contrast: text on a filled button, not just accent against the page.
  // Adopted from hallmark's gate 40 after it found a real failure our accent check passed: white on
  // our accent button is 3.68:1. Our own accent check only compared the accent to the ground, which
  // is a different question.
  const controlFails = [];
  for (const sel of new Set(decls.filter((d) => /^background(-color)?$/.test(d.property)).map((d) => d.selector))) {
    if (!/(btn|button|cta|pill|chip)/i.test(sel)) continue;
    const rule = decls.filter((d) => d.selector === sel);
    const fill = rule.filter((d) => /^background(-color)?$/.test(d.property)).map((d) => resolve(d.value)).find((c) => c && c.alpha > 0.9);
    const ink = rule.filter((d) => d.property === 'color').map((d) => resolve(d.value)).find((c) => c && c.alpha > 0.9);
    if (!fill || !ink) continue;
    const r = contrast(ink.hex, fill.hex);
    if (r !== null && r < 4.5) controlFails.push(`${sel}: ${ink.hex} on ${fill.hex} = ${r}:1`);
  }
  push('contrast.button', controlFails.length === 0,
    controlFails.length ? controlFails.join('; ') : 'control text meets 4.5:1 on its own fill', controlFails);

  // 5. no pure black or white
  const pure = [ground, ink].filter((hex) => PURE.has(hex));
  push('palette.pure', pure.length === 0,
    pure.length ? `pure ${pure.join(', ')} as ground or body text` : 'no pure black or white in ground or body text', pure);

  // 6. radius discipline
  const radii = new Set(decls
    .filter((d) => d.property === 'border-radius')
    .map((d) => d.value.replace(/\s+/g, ' ').trim())
    .filter((v) => !/var\(|50%|9999px|999px|inherit/.test(v)));
  push('shape.radius', radii.size <= o.maxRadius, `${radii.size} radius values (limit ${o.maxRadius})`, radii.size > o.maxRadius ? [...radii] : []);

  // 7. motion behind the user's preference, and inside the tolerance
  const motionDecls = decls.filter((d) => /^(transition|transition-duration|animation|animation-duration)$/.test(d.property));
  const hasReducedMotion = /@media[^{]*prefers-reduced-motion[^{]*\{/i.test(css);
  push('motion.reduced', motionDecls.length === 0 || hasReducedMotion,
    motionDecls.length === 0 ? 'no motion declared' : hasReducedMotion ? 'motion sits behind prefers-reduced-motion' : 'motion declared with no prefers-reduced-motion block');
  const durations = motionDecls.flatMap((d) => [...d.value.matchAll(/(\d*\.?\d+)(ms|s)\b/g)].map((m) => (m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1]))));
  const slow = durations.filter((ms) => ms > o.maxMotionMs);
  push('motion.duration', slow.length === 0, slow.length ? `${slow.length} durations over ${o.maxMotionMs}ms` : `longest duration ${Math.max(0, ...durations)}ms`, slow.map((ms) => `${ms}ms`));

  // 8. the page has to say what it is, and not shout in caps
  const title = (htmlAll.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [, ''])[1].trim();
  push('content.title', title.length > 8, title ? `title is ${title.length} characters` : 'no title');
  const shouty = (htmlAll.match(/>[A-Z][A-Z\s\u0600-\u06FF]{23,}</g) || []).length;
  push('content.caps', shouty === 0, shouty ? `${shouty} long all-caps runs` : 'no shouting');

  const failed = checks.filter((c) => !c.ok);
  return {
    ok: failed.length === 0,
    checks,
    failed: failed.map((c) => c.id),
    offenders: failed.flatMap((c) => c.offenders.map((v) => `${c.id}: ${v}`)),
    summary: failed.length ? `${failed.length} of ${checks.length} checks failed: ${failed.map((c) => c.id).join(', ')}` : `all ${checks.length} checks passed`
  };
}
