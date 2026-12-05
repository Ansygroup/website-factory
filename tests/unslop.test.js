import test from 'node:test';
import assert from 'node:assert/strict';
import { unslop, contrast, declarations } from '../packages/quality/unslop.js';

const clean = `:root {
  --ground: #f5eee3;
  --ink: #17130f;
  --accent: #b4462a;
  --text-2xs: 0.75rem;
  --step-0: 1.125rem;
  --step-1: 1.4063rem;
  --step-2: 1.8rem;
  --step-3: 2.3625rem;
  --radius: 2px;
}
body { background: var(--ground); color: var(--ink); font-family: 'Almarai', sans-serif; font-size: var(--step-0); padding: 16px; }
h1 { font-size: var(--step-3); font-family: 'Almarai', sans-serif; border-radius: var(--radius); }
h2 { font-size: var(--step-2); }
h3 { font-size: var(--step-1); }
small { font-size: var(--text-2xs); }
a { color: var(--accent); margin: 8px; }
@media (prefers-reduced-motion: reduce) { * { transition: none; } }`;

const cleanHtml = '<html><head><title>قهوة لاب — محمصة مختصة</title></head><body><h1>عنوان</h1></body></html>';

const sloppy = `:root { --ink: #000000; --ground: #ffffff; }
body { background: #ffffff; color: #9a9a9a; font-family: 'Inter', sans-serif; font-size: 15px; padding: 13px; }
h1 { font-size: 46px; font-family: 'Inter', sans-serif; }
h2 { font-size: 17px; font-family: 'Roboto', serif; }
h3 { font-size: 19px; font-family: 'Playfair Display', serif; }
p { font-size: 16px; color: #777777; }
.note { font-size: 15.5px; }
.tiny { font-size: 11px; }
.micro { font-size: 12px; }
.tag { font-size: 13px; }
.badge { font-size: 14px; }
.card { border-radius: 6px; }
.pill { border-radius: 18px; }
.box { border-radius: 3px; }
.thing { transition: all 500ms ease; }`;

const sloppyHtml = '<html><head><title>Hi</title></head><body><div>THIS IS A VERY LONG ALL CAPS LINE THAT SHOUTS AT PEOPLE</div></body></html>';

test('a disciplined page passes every check', () => {
  const result = unslop(clean, cleanHtml);
  assert.equal(result.ok, true, result.summary);
  assert.equal(result.checks.length, 14);
});

test('control text on its own fill is measured, not just the accent against the page', () => {
  const low = ':root { --accent: #e4572e; }\n.btn { color: #fff; background: var(--accent); padding: 8px; }';
  const high = ':root { --accent: #e4572e; }\n.btn { color: #0e1013; background: var(--accent); padding: 8px; }';
  const bad = unslop(low, cleanHtml).checks.find((c) => c.id === 'contrast.button');
  const good = unslop(high, cleanHtml).checks.find((c) => c.id === 'contrast.button');
  assert.equal(bad.ok, false, 'white on the accent button must fail');
  assert.match(bad.detail, /3\.68:1/);
  assert.equal(good.ok, true, 'dark ink on the same fill must pass');
});

test('a sloppy page fails with the offending values named', () => {
  const result = unslop(sloppy, sloppyHtml);
  assert.equal(result.ok, false);
  const failed = new Set(result.failed);
  for (const id of ['palette.pure', 'spacing.grid', 'type.families', 'type.sizes', 'type.ratio', 'shape.radius', 'motion.reduced', 'motion.duration', 'content.caps', 'contrast.body']) {
    assert.ok(failed.has(id), `expected ${id} to fail, got ${[...failed].join(', ')}`);
  }
  assert.ok(result.offenders.some((o) => o.startsWith('spacing.grid:')), 'off-grid spacing is quoted');
  assert.ok(result.offenders.some((o) => o.startsWith('type.sizes:')), 'the extra sizes are quoted');
  assert.match(result.summary, /checks failed/);
});

test('contrast maths matches WCAG', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.equal(contrast('#ffffff', '#ffffff'), 1);
  assert.equal(contrast('#17130f', '#f5eee3'), 16.03);
  assert.equal(contrast('nonsense', '#fff'), null);
});

test('declarations keep their selector so a finding can be located', () => {
  const decls = declarations('body { color: #fff; padding: 13px; }');
  assert.equal(decls.length, 2);
  assert.equal(decls[0].selector, 'body');
  assert.equal(decls[1].property, 'padding');
});

test('inline styles on the pages count too, because that is what a browser applies', () => {
  const css = ':root { --step-4: 3.15rem; } body { background: #f5eee3; color: #17130f; font-family: A; font-size: 18px; }';
  const html = '<title>A long enough title</title><h1 style="font-size:var(--step-4)">x</h1>';
  const result = unslop(css, html);
  const sizes = result.checks.find((c) => c.id === 'type.sizes');
  assert.match(sizes.detail, /2 distinct sizes/);
});
