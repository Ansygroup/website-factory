// Rules a shipped page has to satisfy, taken from the ai-design-vault kit (Unlicense) and applied to
// what this factory actually ships: static HTML and CSS. Their verify.sh lints source files for a
// framework project; ours reads the built page, because the built page is what a client opens.
//
// Their mechanical rules that transfer, one for one:
//   - no @keyframes and no animation declarations (all real motion is spring-based, and this factory
//     ships no client JavaScript at all, so a CSS animation is motion nobody asked for)
//   - motion touches transform and opacity, or a discrete-state paint property on token timing
//   - content exists regardless of the motion state, so nothing starts at opacity 0
//   - only the first token tier carries literals
//   - one h1, no skipped heading levels, alt on every image, no click handler on a div or span
//   - no console.log or TODO in what ships
//
// Their stack-aware rules (route to view, explicit any, env prefix, protected paths) do not apply to
// a static page and are not pretended here.
//
// A failing check names the file, line and declaration that broke it. A count is not a report.

const stripComments = (css) => String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');

// Paint properties that may transition on discrete state (hover, focus) without running layout.
// Everything else, layout above all, stays out of transitions.
const PAINT = new Set([
  'transform', 'opacity', 'color', 'background', 'background-color', 'border-color',
  'box-shadow', 'outline-color', 'fill', 'stroke', 'text-decoration-color'
]);
const TOKEN_TIME = /^var\(--(dur|duration)[\w-]*\)$/;

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) if (text[i] === '\n') line += 1;
  return line;
}

function sourcesOf(css, html) {
  const list = [];
  const named = Array.isArray(css) ? css : [css];
  for (const entry of named) {
    if (!entry) continue;
    if (typeof entry === 'string') list.push({ name: 'stylesheet', text: entry });
    else list.push({ name: entry.name || 'stylesheet', text: String(entry.text || '') });
  }
  const styles = [...String(html || '').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)];
  styles.forEach((m, i) => list.push({ name: styles.length > 1 ? `<style #${i + 1}>` : '<style>', text: m[1] }));
  return list;
}

// Every flat rule in a sheet, with the offset of its declaration block, so a failure can name the
// selector and the line instead of a count.
function rulesOf(s) {
  const out = [];
  for (const m of String(s.text || '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim().split('\n').pop().trim();
    if (!selector || selector.startsWith('@')) continue;
    out.push({ selector, body: m[2], at: m.index + m[0].indexOf('{') + 1 });
  }
  return out;
}

export function checkBuild({ html = '', css = [], intakeBuilt = false, ownImagePrefixes = [] } = {}) {
  const sources = sourcesOf(css, html).map((s) => ({ name: s.name, text: stripComments(s.text) }));
  const all = sources.map((s) => s.text).join('\n');
  const checks = [];
  const add = (id, ok, detail, why) => checks.push({ id, ok, detail, why });
  const where = (s, index, extra = '') => {
    const selector = (s.text.slice(0, index).match(/[^{}]*$/) || [''])[0].trim().split('\n').pop().trim();
    return `${s.name}:${lineAt(s.text, index)}${selector ? ` ${selector}` : ''}${extra ? ` -> ${extra}` : ''}`;
  };

  // No keyframes, no animation: motion is not written in a second language here.
  const keyframeHits = [];
  for (const s of sources) {
    for (const m of s.text.matchAll(/@keyframes\s+[\w-]+/g)) keyframeHits.push(where(s, m.index, m[0]));
  }
  add('motion.no_keyframes', keyframeHits.length === 0,
    keyframeHits.length ? keyframeHits.slice(0, 5).join(' | ') : 'no @keyframes in the shipped CSS',
    'all real motion is spring-based; a CSS keyframe is motion nobody asked for');

  const animationHits = [];
  for (const s of sources) {
    for (const rule of rulesOf(s)) {
      for (const m of rule.body.matchAll(/animation(?:-[\w-]+)?\s*:\s*([^;}]+)/g)) {
        animationHits.push(`${s.name}:${lineAt(s.text, rule.at + m.index)} ${rule.selector} -> ${m[0].trim()}`);
      }
    }
  }
  add('motion.no_animation_declaration', animationHits.length === 0,
    animationHits.length ? animationHits.slice(0, 5).join(' | ') : 'no animation declarations',
    'one binding for motion, not a second language hidden in CSS');

  // What may move, when anything moves at all: transform and opacity, or a discrete paint change on
  // token timing. A layout property or a hand-written duration is a fail, named.
  const motionHits = [];
  for (const s of sources) {
    for (const rule of rulesOf(s)) {
      for (const m of rule.body.matchAll(/transition(?:-property)?\s*:\s*([^;}]*)/g)) {
        const line = lineAt(s.text, rule.at + m.index);
        for (const part of m[1].split(',')) {
          const words = part.trim().split(/\s+/).filter(Boolean);
          if (!words.length) continue;
          const prop = words[0];
          if (prop === 'none' || prop === 'all') continue;
          const time = words.find((w) => TOKEN_TIME.test(w));
          const raw = words.find((w) => /^-?[\d.]+m?s$/.test(w));
          if (!PAINT.has(prop)) motionHits.push(`${s.name}:${line} ${rule.selector} -> transition ${prop}${raw ? ` ${raw}` : ''} (layout or paint-only property)`);
          else if (!time) motionHits.push(`${s.name}:${line} ${rule.selector} -> transition ${prop}${raw ? ` ${raw}` : ''}, not a duration token`);
        }
      }
    }
  }
  add('motion.transform_opacity_only', motionHits.length === 0,
    motionHits.length ? motionHits.slice(0, 5).join(' | ') : 'transitions are transform/opacity or token-timed paint',
    'animating width, height, top or margin runs layout every frame, and a raw duration ignores the motion tokens');

  // Content exists regardless of the motion state. A decorative pseudo element may start hidden; a
  // real element holding content may not.
  const hiddenHits = [];
  for (const s of sources) {
    for (const rule of rulesOf(s)) {
      if (!/opacity\s*:\s*0(?![\.\d])/.test(rule.body)) continue;
      if (/(::?before|::?after)$/.test(rule.selector)) continue;
      hiddenHits.push(`${s.name}:${lineAt(s.text, rule.at)} ${rule.selector} -> starts at opacity 0`);
    }
  }
  add('motion.content_without_motion', hiddenHits.length === 0,
    hiddenHits.length ? hiddenHits.slice(0, 5).join(' | ') : 'nothing depends on motion to become visible',
    'reveals change appearance, never presence; content must read with scripting off');

  // Token tiers: only the primitive layer carries literals.
  const literalHits = [];
  for (const s of sources) {
    const masked = s.text.replace(/:root[^{}]*\{[^}]*\}/g, (block) => ' '.repeat(block.length));
    const sheet = { name: s.name, text: masked };
    for (const rule of rulesOf(sheet)) {
      for (const m of rule.body.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g)) {
        literalHits.push(`${s.name}:${lineAt(masked, rule.at + m.index)} ${rule.selector} -> ${m[0]}`);
      }
    }
  }
  add('style.literals_only_in_primitives', literalHits.length === 0,
    literalHits.length ? literalHits.slice(0, 5).join(' | ') : 'every colour outside :root comes from a token',
    'only the first token tier holds literals; everything above references it');

  // Every token a page references has to resolve to one value. Two stylesheets that each number their
  // own primitives from 1 will collide, and the collision is silent: the later :root wins and a
  // button that was dark turns pale. A reference with no definition and no fallback is the same kind
  // of hole, so both fail here.
  const tokenDefs = new Map();
  const globalDefs = new Map();
  const noteDef = (token, value, isGlobal) => {
    if (!tokenDefs.has(token)) tokenDefs.set(token, new Set());
    tokenDefs.get(token).add(value);
    if (!isGlobal) return;
    if (!globalDefs.has(token)) globalDefs.set(token, new Set());
    globalDefs.get(token).add(value);
  };
  for (const s of sources) {
    // Values set inside a :root block are global; a component may set its own --btn-bg on one class
    // without that being a clash.
    const globals = new Set();
    for (const m of s.text.matchAll(/:root\s*\{([^}]*)\}/g)) {
      for (const d of m[1].matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) { globals.add(`${d[1]}=${d[2].trim()}`); noteDef(d[1], d[2].trim(), true); }
    }
    for (const m of s.text.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) {
      const value = m[2].trim();
      if (globals.has(`${m[1]}=${value}`)) continue;
      noteDef(m[1], value, false);
    }
  }
  for (const m of html.matchAll(/(--[\w-]+)\s*:\s*([^;"'}]+)/g)) noteDef(m[1], m[2].trim(), false);
  const refs = [];
  const collectRefs = (text, name) => {
    for (const m of text.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)) refs.push({ name, token: m[1], hasFallback: Boolean(m[2]), index: m.index });
  };
  for (const s of sources) collectRefs(s.text, s.name);
  collectRefs(html, 'page');
  const unresolved = refs.filter((r) => !tokenDefs.has(r.token) && !r.hasFallback);
  // A template may restyle a global on purpose; a generated primitive may not mean two things, because
  // the later :root then silently wins and a colour changes without a line of CSS changing.
  const clashing = [...globalDefs.entries()].filter(([token, values]) => token.startsWith('--raw-') && values.size > 1);
  add('style.tokens_resolve', unresolved.length === 0 && clashing.length === 0,
    unresolved.length || clashing.length
      ? [
        ...unresolved.slice(0, 3).map((r) => `${r.name} uses var(${r.token}) with no definition and no fallback`),
        ...clashing.slice(0, 3).map(([token, values]) => `generated token ${token} carries two values at :root: ${[...values].slice(0, 2).join(' vs ')}`)
      ].join(' | ')
      : `${tokenDefs.size} tokens, every reference resolves and no generated primitive means two things`,
    'a token that resolves to nothing or to two values changes colour without changing a line of CSS');

  // A page's own entity escaped a second time reaches the reader as "&amp;#8217;". Decoding happens
  // once, at extraction; this catches any path that forgets.
  const doubleEncoded = [...html.matchAll(/&amp;(#\d+|#x[0-9a-fA-F]+|[a-z]+);/gi)].map((m) => ({ at: m.index, text: m[0] }));
  const visibleText = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
  const rawEntityInText = [...visibleText.matchAll(/&#x?[0-9a-fA-F]+;/g)].map((m) => ({ at: m.index, text: m[0] }));
  const entityHits = doubleEncoded.concat(rawEntityInText);
  add('hygiene.entities_decoded', entityHits.length === 0,
    entityHits.length ? entityHits.slice(0, 4).map((h) => `"${h.text}" at byte ${h.at}`).join(' | ') : 'no entity survived into the page text',
    'an entity escaped twice is the first thing a reader sees');

  const h1s = [...html.matchAll(/<h1\b/gi)].map((m) => m.index);
  add('markup.one_h1', h1s.length === 1,
    h1s.length === 1 ? '1 h1 element' : `${h1s.length} h1 elements at byte ${h1s.join(', ')}`,
    'exactly one h1 per page');

  const levels = [...html.matchAll(/<h([1-6])\b/gi)].map((m) => ({ level: Number(m[1]), index: m.index }));
  const skips = [];
  for (let i = 1; i < levels.length; i += 1) {
    if (levels[i].level > levels[i - 1].level + 1) skips.push(`h${levels[i - 1].level} then h${levels[i].level} at byte ${levels[i].index}`);
  }
  add('markup.heading_order', skips.length === 0,
    skips.length ? skips.slice(0, 4).join(' | ') : 'no heading level skipped', 'never skip a heading level');

  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)];
  const noAlt = imgs.filter((m) => !/\balt\s*=/.test(m[0]));
  add('markup.img_alt', noAlt.length === 0,
    noAlt.length ? noAlt.slice(0, 3).map((m) => `<img> at byte ${m.index}: ${m[0].slice(0, 70)}`).join(' | ') : `${imgs.length} images, each with alt`,
    'every image needs alt; decorative images take alt=""');

  const clickDiv = [...html.matchAll(/<(div|span)[^>]*\sonclick\s*=[^>]*>/gi)];
  add('markup.button_for_actions', clickDiv.length === 0,
    clickDiv.length ? clickDiv.slice(0, 3).map((m) => `${m[0].slice(0, 70)} at byte ${m.index}`).join(' | ') : 'no click handlers on non-interactive elements',
    'use a real button');

  const noise = [...html.matchAll(/console\.(log|debug)/g)].map((m) => `page at byte ${m.index}`)
    .concat(sources.flatMap((s) => [...s.text.matchAll(/console\.(log|debug)/g)].map((m) => where(s, m.index, m[0]))));
  const todos = [...html.matchAll(/\b(TODO|FIXME)\b/g)].map((m) => `${m[0]} at byte ${m.index}`)
    .concat(sources.flatMap((s) => [...s.text.matchAll(/\b(TODO|FIXME)\b/g)].map((m) => where(s, m.index, m[0]))));
  const dirt = noise.concat(todos);
  add('hygiene.no_noise', dirt.length === 0,
    dirt.length ? dirt.slice(0, 5).join(' | ') : 'no console calls or TODO markers',
    'nothing shipped carries debug output or unfinished markers');

  // Text painted on the brand colour has to take the brand's ink token. A template ships a white
  // foreground baked next to its own accent, and once a client's brand replaces that accent the white
  // stays and the label stops being readable. The rule is structural so it can be checked without
  // knowing the colour: on an accent background, the foreground is var(--accent-ink) or nothing.
  const accentInk = [];
  for (const s of sources) {
    const accentSelectors = new Set();
    for (const rule of rulesOf(s)) {
      if (/background(?:-color)?\s*:\s*var\(--accent\)/.test(rule.body)) accentSelectors.add(rule.selector);
    }
    for (const rule of rulesOf(s)) {
      const head = rule.selector.split(/\s+/)[0];
      if (!accentSelectors.has(rule.selector) && !accentSelectors.has(head)) continue;
      const colour = rule.body.match(/(?:^|;)\s*color\s*:\s*([^;}]+)/);
      if (!colour) continue;
      if (/^var\(--accent-ink\)$/.test(colour[1].trim())) continue;
      accentInk.push(`${s.name}:${lineAt(s.text, rule.at)} ${rule.selector} -> color: ${colour[1].trim()}`);
    }
  }
  add('hygiene.accent_ink', accentInk.length === 0,
    accentInk.length ? accentInk.slice(0, 4).join(' | ') : 'every foreground on the accent colour uses --accent-ink',
    'a label on the brand colour has to follow the brand, or it is unreadable on half the brands it meets');

  // Two rules that only make sense for a page rebuilt from a real business's live site. Our own demo
  // and console pages are ours to present; a rebuild of someone else's business is not, so it has to
  // say so in the page itself and it has to label any picture that is not the business's own.
  if (intakeBuilt) {
    const banner = html.match(/<aside\b[^>]*data-factory-concept[\s\S]*?<\/aside>/i);
    const linksOriginal = banner ? /href="https?:\/\/[^"]+"/i.test(banner[0]) : false;
    const disclaims = banner ? /\bnot\b[^<]{0,80}(website|web site|\bsite\b)/i.test(banner[0].replace(/<[^>]+>/g, ' ')) : false;
    const why = 'a rebuild of another business has to say what it is, in the page, before anything else';
    if (!banner) {
      add('hygiene.concept_banner', false,
        `page:<body> at line ${lineAt(html, (html.match(/<body[^>]*>/i) || { index: 0 }).index)}: no concept notice between <body> and the page's own header -> a rebuild published without one can be read as the business's site`,
        why);
    } else {
      add('hygiene.concept_banner', linksOriginal && disclaims,
        linksOriginal && disclaims
          ? `concept notice at line ${lineAt(html, banner.index)}, links the original site and says it is not it`
          : `page:${lineAt(html, banner.index)} aside[data-factory-concept]${linksOriginal ? '' : ' -> does not link the original site'}${disclaims ? '' : ' -> never says it is not the business\u2019s site'}`,
        why);
    }

    const noindex = /<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(html);
    add('hygiene.preview_noindex', noindex,
      noindex ? 'the page tells search engines not to index it'
        : `page:${lineAt(html, (html.match(/<head[^>]*>/i) || { index: 0 }).index)} <head> -> no robots meta with noindex -> a preview of someone else's business can be found under their name`,
      'a rebuild of another business is not for search results');

    const uncaptioned = [];
    for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
      const src = (m[0].match(/\bsrc="([^"]*)"/i) || [, ''])[1];
      if (!src) continue;
      if (ownImagePrefixes.some((p) => src.startsWith(p))) continue;
      if (/\bdata-illustrative=/i.test(m[0])) continue;
      uncaptioned.push(`page:${lineAt(html, m.index)} <img src="${src.slice(0, 60)}">`);
    }
    add('hygiene.illustrative_captioned', uncaptioned.length === 0,
      uncaptioned.length
        ? `${uncaptioned.slice(0, 3).join(' | ')} -> not the business's own photograph and not captioned as illustrative`
        : 'every image that is not the business\u2019s own carries an illustrative caption',
      'a picture the business never published must not read as its own');
  }

  return checks;
}

// The notice every rebuild of someone else's business carries. It is part of the page, not a note
// beside it, because a stranger who opens the link sees the page and nothing else. It sits above the
// header in the flow, so it never covers what the business's own page would show first.
const CONCEPT_CSS = 'margin:0;padding:10px 16px;background:#111;color:#fff;font:14px/1.45 system-ui,sans-serif;text-align:center'
  + ';position:relative;z-index:2147483647';
const attr = (value) => String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const text = (value) => String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function conceptBanner({ name, url, host } = {}) {
  const label = name || host || 'this business';
  const link = `<a href="${attr(url)}" rel="noopener nofollow" style="color:inherit;text-decoration:underline">`;
  // Two versions of the same notice, one shown at a time. On a phone the full sentence took five lines
  // and pushed the client's own headline a third of the way down the screen, so a prospect met a
  // warning label before they met the rebuild. The compact line keeps every claim that makes the page
  // honest: it is a concept rebuild, it is not their website, it is not connected to them, and the
  // original is one tap away. The full wording stays for wide screens, word for word.
  const full = `<p class="cb-full" style="margin:0"><strong>Concept rebuild.</strong> A design study made from ${text(label)}\u2019s own public website. `
    + `This is not ${text(label)}\u2019s website and is not connected to them. ${link}See the original${host ? ` at ${text(host)}` : ''}</a>.</p>`;
  const compact = `<p class="cb-compact" style="margin:0"><strong>Concept rebuild.</strong> A design study, not ${host ? text(host) : `${text(label)}\u2019s`} site, not connected to them. `
    + `${link}See the original</a>.</p>`;
  return `<aside data-factory-concept="concept" role="note" style="${CONCEPT_CSS}">${full}${compact}</aside>`
    + `<style id="factory-mobile">`
    + `.cb-compact{display:none}`
    + `@media (max-width:720px){.cb-compact{font-size:12.5px;line-height:1.35;letter-spacing:-.005em}}`
    + `@media (max-width:720px){.cb-full{display:none}.cb-compact{display:block}`
    // One row for the hero actions at every width: the link belongs beside the button, not under it.
    + `.hero__actions{display:flex;flex-direction:row;flex-wrap:nowrap;align-items:center;gap:var(--space-m)}`
    + `.hero__actions>.btn{width:auto;flex:0 0 auto}`
    + `.hero__actions>.link{white-space:nowrap}}`
    + `</style>`;
}

// Put the notice first in the body, ahead of the page's own header.
export function insertConceptBanner(html, opts = {}) {
  const banner = conceptBanner(opts);
  const body = String(html || '').match(/<body\b[^>]*>/i);
  if (!body) return `${banner}\n${html}`;
  const at = body.index + body[0].length;
  return `${html.slice(0, at)}\n${banner}${html.slice(at)}`;
}

// A rebuild carries the business's own photographs; anything else on it came from somewhere else and
// has to be labelled as illustrative where a reader meets it.
export function annotateIllustrativeImages(html, { ownImagePrefixes = [] } = {}) {
  const captioned = [];
  const out = String(html || '').replace(/<img\b[^>]*>/gi, (tag) => {
    const src = (tag.match(/\bsrc="([^"]*)"/i) || [, ''])[1];
    if (!src) return tag;
    if (ownImagePrefixes.some((p) => src.startsWith(p))) return tag;
    if (/\bdata-illustrative=/i.test(tag)) return tag;
    captioned.push(src);
    const marked = tag.replace(/\s*\/?>$/, (end) => ` data-illustrative="true"${end}`);
    return `${marked}<span class="factory-illustrative" style="display:block;font:12px/1.4 system-ui,sans-serif;color:#555;margin:4px 0 0">Illustrative image</span>`;
  });
  return { html: out, captioned };
}

// Rewrite one transition declaration into the parts that may ship. Returns '' when nothing may.
function cleanTransition(value) {
  const kept = [];
  for (const part of value.split(',')) {
    const words = part.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const prop = words[0];
    if (prop === 'none') return 'transition: none;';
    if (!PAINT.has(prop)) continue;
    const time = words.find((w) => TOKEN_TIME.test(w));
    if (!time) continue;
    kept.push(part.trim());
  }
  return kept.length ? `transition: ${kept.join(', ')};` : '';
}

// Remove the template's CSS motion from a filled page, and keep what may ship. This factory ships no
// client JavaScript, so a keyframe animation either never runs or runs without the reveal it was
// written for; either way it is motion nobody asked for, and its opacity-0 starter is content that
// cannot be read.
export function stripCssMotion(css) {
  let out = String(css || '');
  // @keyframes blocks, brace-matched because they nest.
  for (;;) {
    const at = out.indexOf('@keyframes');
    if (at === -1) break;
    const i = out.indexOf('{', at);
    if (i === -1) { out = out.slice(0, at); break; }
    let depth = 0;
    let end = i;
    for (; end < out.length; end += 1) {
      if (out[end] === '{') depth += 1;
      else if (out[end] === '}') { depth -= 1; if (depth === 0) break; }
    }
    out = out.slice(0, at) + out.slice(end + 1);
  }
  out = out.replace(/^\s*animation(?:-[\w-]+)?\s*:[^;}]*;?[ \t]*$/gm, '');

  // Rule by rule: drop the opacity-0 starter and the transform that came with it, and keep only the
  // transitions that may ship.
  out = out.replace(/([^{}]+)\{([^{}]*)\}/g, (whole, selector, body) => {
    const sel = selector.trim();
    let next = body;
    if (/opacity\s*:\s*0(?![.\d])/.test(next) && !/(::?before|::?after)$/.test(sel)) {
      next = next.replace(/(^|;)\s*opacity\s*:\s*0(?![.\d])\s*(!important)?/g, '$1');
      next = next.replace(/(^|;)\s*transform\s*:\s*(translate[^;]*|scale[^;]*|rotate[^;]*)/g, '$1');
    }
    // No animation declarations survive, and only the transitions that may ship do.
    next = next.replace(/animation(?:-[\w-]+)?\s*:[^;}]*/g, '');
    next = next.replace(/transition(?:-property)?\s*:\s*([^;}]*)/g, (m, value) => cleanTransition(value.trim()));
    next = next.replace(/;;+/g, ';').replace(/^\s*;/, '');
    if (!next.replace(/[\s;]/g, '')) return '';
    return `${selector}{${next}}`;
  });
  return out;
}

const LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g;

const slug = (value) => String(value)
  .replace(/^--/, '')
  .replace(/[^a-zA-Z0-9-]+/g, '-')
  .replace(/-+/g, '-')
  .replace(/^-|-$/g, '')
  .toLowerCase();

// The theme a selector belongs to, if it names one: a palette block is where the same token carries
// different values, so the name has to say which palette it is.
const themeOf = (selector) => {
  const m = String(selector).match(/\[data-theme=["']?([\w-]+)["']?\]/);
  return m ? m[1] : '';
};

// Six base-36 characters of a value, so a name never has to be guessed from a counter.
function valueHash(value) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36).padStart(6, '0').slice(-6);
}

// Lift every colour literal outside :root into the primitive tier, named for the role it plays
// rather than numbered: --ink in the dark palette becomes --raw-ink-cinematic, a button's own
// --btn-bg becomes --raw-btn-bg. One value always lands on one name, so nothing above the first tier
// holds a literal and two style blocks cannot collide on a name.
export function liftLiterals(css, { tier = 'raw' } = {}) {
  const src = String(css || '');
  const byName = new Map();
  const byValue = new Map();

  const tokenFor = (value, hint, theme) => {
    if (byValue.has(value)) return byValue.get(value);
    // The role names it; a short hash of the value keeps two stylesheets from ever minting the same
    // name for two different colours, which is a collision no later check can undo.
    const role = `${slug(hint) || 'color'}${theme ? `-${slug(theme)}` : ''}`;
    const base = `--${tier}-${role}-${valueHash(value)}`;
    let name = base;
    let n = 2;
    while (byName.has(name) && byName.get(name) !== value) { name = `${base}-${n}`; n += 1; }
    byName.set(name, value);
    byValue.set(value, name);
    return name;
  };

  const liftBody = (selector, body) => {
    const theme = themeOf(selector);
    // The leading ; lets the first declaration of a block match the same way as the rest.
    return (`;${body}`).replace(/(^|;|\s)(--[\w-]+|[a-z-]+)\s*:\s*([^;}]*)/g, (whole, lead, prop, value) => {
      if (!value.match(LITERAL)) return whole;
      return `${lead}${prop}: ${value.replace(LITERAL, (literal) => `var(${tokenFor(literal, prop, theme)})`)}`;
    }).slice(1);
  };

  // The primitive tier keeps its literals: it is the tier that is allowed to hold them.
  const roots = [];
  const masked = src.replace(/:root[^{}]*\{[^}]*\}/g, (block) => {
    roots.push(block);
    return `\u0000${roots.length - 1}\u0000`;
  });
  const lifted = masked.replace(/([^{}]+)\{([^{}]*)\}/g, (whole, selector, body) => `${selector}{${liftBody(selector.trim(), body)}}`);
  const out = lifted.replace(/\u0000(\d+)\u0000/g, (m, n) => roots[Number(n)]);
  if (!byName.size) return src;
  const decls = [...byName].map(([name, value]) => `${name}: ${value};`).join(' ');
  return `:root { ${decls} }\n${out}`;
}

// Make the foreground on the accent colour follow the accent. A template writes its own white next to
// its own accent; a client's brand replaces the accent and the white stays. This rewrites only the
// foreground of rules that paint the accent, so nothing else on the page moves.
export function reinkOnAccent(css) {
  const text = String(css || '');
  const accentSelectors = new Set();
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim().split('\n').pop().trim();
    if (!selector || selector.startsWith('@')) continue;
    if (/background(?:-color)?\s*:\s*var\(--accent\)/.test(m[2])) accentSelectors.add(selector);
  }
  if (!accentSelectors.size) return text;
  return text.replace(/([^{}]+)\{([^{}]*)\}/g, (whole, selectorRaw, body) => {
    const selector = selectorRaw.trim().split('\n').pop().trim();
    if (!selector || selector.startsWith('@')) return whole;
    const head = selector.split(/\s+/)[0];
    if (!accentSelectors.has(selector) && !accentSelectors.has(head)) return whole;
    if (!/(?:^|;)\s*color\s*:/.test(body)) return whole;
    const reinked = body.replace(/(^|;)(\s*)color\s*:\s*[^;}]+/g, '$1$2color: var(--accent-ink)');
    return `${selectorRaw}{${reinked}}`;
  });
}
