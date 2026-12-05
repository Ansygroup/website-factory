import test from 'node:test';
import assert from 'node:assert/strict';
import { checkBuild, stripCssMotion, liftLiterals, conceptBanner, insertConceptBanner, annotateIllustrativeImages } from '../services/templates/build-rules.js';

const html = '<!doctype html><html><body><h1>Sample Dental Clinic</h1><img src="a.jpg" alt=""><button>Book</button></body></html>';
const gate = (checks, id) => checks.find((c) => c.id === id);

// A gate that cannot fail is decoration. Each of these fixtures is a page that would ship and must
// not, and each failure has to name the file, the line and the declaration that broke it.
test('a keyframe block fails and is named with its line', () => {
  const css = [{ name: 'base.css', text: '.a { color: var(--ink); }\n@keyframes rise { from { opacity: 0 } }\n' }];
  const checks = checkBuild({ html, css });
  const motion = gate(checks, 'motion.no_keyframes');
  assert.equal(motion.ok, false);
  assert.match(motion.detail, /base\.css:2/);
  assert.match(motion.detail, /@keyframes rise/);
});

test('an animation declaration fails even on a one-line rule, named by selector', () => {
  const css = [{ name: 'base.css', text: '.marquee__track { animation: marquee 20s linear infinite; }\n' }];
  const motion = gate(checkBuild({ html, css }), 'motion.no_animation_declaration');
  assert.equal(motion.ok, false);
  assert.match(motion.detail, /base\.css:1 \.marquee__track/);
  assert.match(motion.detail, /animation: marquee 20s linear infinite/);
});

test('a transition on a layout property fails and is named', () => {
  const css = [{ name: 'base.css', text: '.card { transition: width 300ms var(--ease-out); }\n' }];
  const motion = gate(checkBuild({ html, css }), 'motion.transform_opacity_only');
  assert.equal(motion.ok, false);
  assert.match(motion.detail, /\.card -> transition width 300ms/);
});

test('a hand-written duration fails even on a property that may move', () => {
  const css = [{ name: 'base.css', text: '.card { transition: transform 900ms var(--ease-out); }\n' }];
  const motion = gate(checkBuild({ html, css }), 'motion.transform_opacity_only');
  assert.equal(motion.ok, false);
  assert.match(motion.detail, /transform 900ms, not a duration token/);
});

test('a token-timed transform transition passes, and so does a token-timed colour change', () => {
  const css = [{ name: 'base.css', text: '.card { transition: transform var(--dur-2) var(--ease-out); }\n.a { transition: color var(--dur-1) linear; }\n' }];
  assert.equal(gate(checkBuild({ html, css }), 'motion.transform_opacity_only').ok, true);
});

test('content starting at opacity 0 fails, but a decorative pseudo element may', () => {
  const hidden = gate(checkBuild({ html, css: [{ name: 'base.css', text: '.page-enter { opacity: 0; }\n' }] }), 'motion.content_without_motion');
  assert.equal(hidden.ok, false);
  assert.match(hidden.detail, /base\.css:1 \.page-enter -> starts at opacity 0/);
  const decor = gate(checkBuild({ html, css: [{ name: 'base.css', text: '.grain::after { opacity: 0; }\n' }] }), 'motion.content_without_motion');
  assert.equal(decor.ok, true);
});

test('a colour literal above the primitive tier fails and is named with its value', () => {
  const css = [{ name: 'clinic.css', text: ':root { --ink: #111; }\n.hero { color: #f2efe8; background: rgba(0,0,0,.4); }\n' }];
  const style = gate(checkBuild({ html, css }), 'style.literals_only_in_primitives');
  assert.equal(style.ok, false);
  assert.match(style.detail, /clinic\.css:2 \.hero -> #f2efe8/);
  assert.match(style.detail, /rgba\(0,0,0,\.4\)/);
  assert.equal(gate(checkBuild({ html, css: [{ name: 'tokens.css', text: ':root { --ink: #111; }\n.a { color: var(--ink); }\n' }] }), 'style.literals_only_in_primitives').ok, true);
});

test('semantics and hygiene gates fail with the offending element', () => {
  const two = checkBuild({ html: '<h1>a</h1><h1>b</h1>', css: [] });
  assert.equal(gate(two, 'markup.one_h1').ok, false);
  assert.match(gate(two, 'markup.one_h1').detail, /2 h1 elements/);
  const skip = checkBuild({ html: '<h1>a</h1><h3>b</h3>', css: [] });
  assert.match(gate(skip, 'markup.heading_order').detail, /h1 then h3/);
  const alt = checkBuild({ html: '<img src="a.jpg">', css: [] });
  assert.match(gate(alt, 'markup.img_alt').detail, /<img> at byte 0/);
  const click = checkBuild({ html: '<div onclick="go()">Book</div>', css: [] });
  assert.match(gate(click, 'markup.button_for_actions').detail, /<div onclick/);
  const noise = checkBuild({ html: html, css: [{ name: 'a.css', text: '.a { color: var(--x); }\n' }] });
  assert.equal(gate(noise, 'hygiene.no_noise').ok, true);
  const todo = checkBuild({ html: '<p>TODO: prices</p>', css: [] });
  assert.match(gate(todo, 'hygiene.no_noise').detail, /TODO/);
});

test('the strip removes keyframes, animation and the opacity-0 starter with its transform', () => {
  const css = [
    '@keyframes rise { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; } }',
    '.page-enter { opacity: 0; transform: translateY(10px); transition: opacity 700ms var(--ease-out), transform 700ms var(--ease-out); }',
    '.figure img { transition: transform 900ms var(--ease-out); }',
    '.card { transition: border-color var(--dur-2) linear, background var(--dur-2) linear; }',
    '.marquee__track { animation: marquee 20s linear infinite; }',
    '.grain::after { opacity: 0; }'
  ].join('\n');
  const out = stripCssMotion(css);
  assert.doesNotMatch(out, /@keyframes|animation:/);
  assert.doesNotMatch(out, /\.page-enter \{[^}]*opacity/);
  assert.doesNotMatch(out, /translateY\(10px\)/);
  assert.doesNotMatch(out, /900ms|700ms/);
  assert.match(out, /transition: border-color var\(--dur-2\) linear, background var\(--dur-2\) linear/);
  assert.match(out, /\.grain::after \{ opacity: 0; \}/);
  const checks = checkBuild({ html, css: [{ name: 'stripped.css', text: out }] });
  for (const id of ['motion.no_keyframes', 'motion.no_animation_declaration', 'motion.transform_opacity_only', 'motion.content_without_motion']) {
    assert.equal(gate(checks, id).ok, true, `${id} still fails: ${gate(checks, id).detail}`);
  }
});

test('the lift moves every literal into the primitive tier and the page keeps its colours', () => {
  const css = ':root { --ink: #111; }\n.hero { color: #f2efe8; background: rgba(0,0,0,.4); }\n.hero:hover { color: #f2efe8; }';
  const out = liftLiterals(css);
  const defs = out.slice(0, out.indexOf('\n'));
  const nameOf = (value) => {
    const at = defs.indexOf(`: ${value};`);
    assert.ok(at > -1, `no token defined for ${value} in ${defs}`);
    const start = defs.lastIndexOf('--raw-', at);
    return defs.slice(start, defs.indexOf(':', start));
  };
  const hero = out.match(/\.hero \{([^}]*)\}/)[1];
  assert.match(hero, new RegExp(`color: var\\(${nameOf('#f2efe8')}\\)`));
  assert.match(hero, new RegExp(`background: var\\(${nameOf('rgba(0,0,0,.4)')}\\)`));
  assert.match(out, new RegExp(`\\.hero:hover \\{ color: var\\(${nameOf('#f2efe8')}\\); \\}`));
  assert.match(out, /--ink: #111/);
  assert.equal(gate(checkBuild({ html, css: [{ name: 'lifted.css', text: out }] }), 'style.literals_only_in_primitives').ok, true);
});

// The defect this gate exists for: two style blocks each numbering their own primitives from 1, so the
// later :root silently wins and a button that was dark turns pale.
test('a token that resolves to nothing fails, and so does a generated primitive with two meanings', () => {
  const missing = gate(checkBuild({ html, css: [{ name: 'base.css', text: '.btn { color: var(--btn-fg); }\n' }] }), 'style.tokens_resolve');
  assert.equal(missing.ok, false);
  assert.match(missing.detail, /base\.css uses var\(--btn-fg\) with no definition and no fallback/);

  const withFallback = gate(checkBuild({ html, css: [{ name: 'base.css', text: '.i { --i: 1; } .b { margin: calc(var(--i, 0) * 2px); }\n' }] }), 'style.tokens_resolve');
  assert.equal(withFallback.ok, true);

  const clash = gate(checkBuild({ html, css: [
    { name: 'a.css', text: ':root { --raw-abc: #0b2b26; }\n.btn { color: var(--raw-abc); }\n' },
    { name: 'b.css', text: ':root { --raw-abc: rgba(11,43,38,.25); }\n' }
  ] }), 'style.tokens_resolve');
  assert.equal(clash.ok, false);
  assert.match(clash.detail, /generated token --raw-abc carries two values at :root/);
});

test('a component may set its own property without that counting as a clash', () => {
  const css = [{ name: 'base.css', text: ':root { --accent: #0d6e63; }\n.btn { --btn-bg: var(--accent); }\n.btn--ghost { --btn-bg: transparent; }\n.a { background: var(--btn-bg); }\n' }];
  assert.equal(gate(checkBuild({ html, css }), 'style.tokens_resolve').ok, true);
});

test('the lift names a primitive for the role it plays, and one value keeps one name', () => {
  const themed = liftLiterals('[data-theme="cinematic"] { --ink: #f2efe8; }');
  assert.match(themed, /--raw-ink-cinematic-[a-z0-9]+: #f2efe8;/);
  assert.match(themed, /--ink: var\(--raw-ink-cinematic-[a-z0-9]+\)/);
  assert.match(liftLiterals('.band .btn { --btn-fg: #0b2b26; }'), /--raw-btn-fg-[a-z0-9]+: #0b2b26;/);
  // Inside one sheet a value keeps one name, and two values never share one.
  const one = liftLiterals('.a { color: #f2efe8; }\n.b { border-color: #f2efe8; }\n.c { color: #c6c0b4; }');
  const names = [...one.matchAll(/var\((--raw-[\w-]+)\)/g)].map((m) => m[1]);
  assert.equal(new Set(names).size, 2);
  assert.equal(names[0], names[1]);
  assert.notEqual(names[0], names[2]);
});

// A rebuild of someone else's business is published under our domain. Two rules only apply to those
// pages, and both have to fail on a page that would ship without them.
test('a rebuild without the concept notice fails and names the body line', () => {
  const page = '<!doctype html><html><body>\n<header><h1>Sample Dental Clinic</h1></header></body></html>';
  const checks = checkBuild({ html: page, intakeBuilt: true });
  const concept = gate(checks, 'hygiene.concept_banner');
  assert.equal(concept.ok, false);
  assert.match(concept.detail, /page:<body> at line 1/);
  assert.match(concept.detail, /no concept notice/);
});

test('a notice that does not link the original or does not disclaim fails', () => {
  const weak = '<html><body><aside data-factory-concept="concept"><p>Concept rebuild.</p></aside><h1>X</h1></body></html>';
  const checks = checkBuild({ html: weak, intakeBuilt: true });
  const concept = gate(checks, 'hygiene.concept_banner');
  assert.equal(concept.ok, false);
  assert.match(concept.detail, /does not link the original site/);
  assert.match(concept.detail, /never says it is not/);
});

test('the banner the build inserts passes the gate it is judged by', () => {
  const page = insertConceptBanner('<html><body>\n<header><h1>Sample Dental Clinic</h1></header></body></html>',
    { name: 'Sample Dental Clinic', url: 'https://client.example/', host: 'client.example' });
  const checks = checkBuild({ html: page, intakeBuilt: true });
  assert.equal(gate(checks, 'hygiene.concept_banner').ok, true);
  // It sits before the page's own header, so nothing of the business's page covers it.
  assert.ok(page.indexOf('data-factory-concept') < page.indexOf('<header>'));
  assert.match(page, /href="https:\/\/client\.example\/"/);
});

test('a picture that is not the business\u2019s own fails until it is captioned', () => {
  const page = '<html><body><h1>X</h1><img src="https://cdn.example/stock.jpg" alt=""></body></html>';
  const before = checkBuild({ html: page, intakeBuilt: true, ownImagePrefixes: ['assets/photo-'] });
  const illus = gate(before, 'hygiene.illustrative_captioned');
  assert.equal(illus.ok, false);
  assert.match(illus.detail, /page:1 <img src="https:\/\/cdn\.example\/stock\.jpg">/);

  const fixed = annotateIllustrativeImages(page, { ownImagePrefixes: ['assets/photo-'] });
  assert.equal(fixed.captioned.length, 1);
  const after = checkBuild({ html: fixed.html, intakeBuilt: true, ownImagePrefixes: ['assets/photo-'] });
  assert.equal(gate(after, 'hygiene.illustrative_captioned').ok, true);
  assert.match(fixed.html, /Illustrative image/);
});

test('the business\u2019s own photograph needs no illustrative caption', () => {
  const page = '<html><body><h1>X</h1><img src="assets/photo-01.jpg" alt=""></body></html>';
  const checks = checkBuild({ html: page, intakeBuilt: true, ownImagePrefixes: ['assets/photo-'] });
  assert.equal(gate(checks, 'hygiene.illustrative_captioned').ok, true);
});

test('neither intake-only rule is applied to our own demo pages', () => {
  const page = '<html><body><h1>Website Factory</h1><img src="demo.jpg" alt=""></body></html>';
  const checks = checkBuild({ html: page });
  assert.equal(gate(checks, 'hygiene.concept_banner'), undefined);
  assert.equal(gate(checks, 'hygiene.illustrative_captioned'), undefined);
});
