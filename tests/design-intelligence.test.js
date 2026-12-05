import test from 'node:test';
import assert from 'node:assert/strict';
import { sectorFor, scoreFit, originalityCheck, colourDistance, relativeLuminance } from '../packages/design-intelligence/index.js';
import { LIBRARY } from '../agents/creative-director.js';

const byId = (id) => LIBRARY.find((d) => d.id === id);

test('the sector is read from the brief, not assumed', () => {
  assert.equal(sectorFor({ industry: 'specialty coffee roastery', business: 'محمصة قهوة مختصة' }).key, 'food');
  assert.equal(sectorFor({ industry: 'dental clinic', business: 'عيادة أسنان' }).key, 'dental');
  assert.equal(sectorFor({ industry: 'car dealership', business: 'معرض سيارات' }).key, 'automotive');
  assert.equal(sectorFor({ industry: 'law firm' }).key, 'legal');
  assert.equal(sectorFor({ industry: 'unclassified thing' }).key, 'general');
});

test('fit weighs the sector, so two sectors can prefer different directions', () => {
  const dental = sectorFor({ industry: 'dental clinic' });
  const automotive = sectorFor({ industry: 'car dealership' });
  const inkEmber = byId('ink-ember');
  const nightGold = byId('night-gold');

  const dentalInk = scoreFit(inkEmber, dental);
  const dentalNight = scoreFit(nightGold, dental);
  const autoNight = scoreFit(nightGold, automotive);
  const autoInk = scoreFit(inkEmber, automotive);

  assert.ok(dentalInk.fit > dentalNight.fit, `a light ground should win for a clinic: ${dentalInk.fit} vs ${dentalNight.fit}`);
  assert.ok(autoNight.fit > autoInk.fit, `a dark ground should win for a dealership: ${autoNight.fit} vs ${autoInk.fit}`);
  assert.ok(dentalInk.notes.length >= 4, 'the score explains itself');
});

test('colour distance is zero for identical colours and large for opposites', () => {
  assert.equal(colourDistance('#17130F', '#17130F'), 0);
  assert.ok(colourDistance('#000000', '#FFFFFF') > 0.9);
  assert.equal(relativeLuminance('#FFFFFF'), 1);
  assert.equal(colourDistance('not-a-colour', '#fff'), null);
});

test('a direction that copies a reference palette and type fails the originality check', () => {
  const direction = byId('ink-ember');
  const copied = {
    url: 'https://example.test/cafe',
    palette: ['#F5EEE3', '#17130F', '#B4462A'],
    fonts: ['Almarai', 'IBM Plex Sans Arabic'],
    structure: ['hero', 'signature', 'menu', 'story', 'visit']
  };
  const verdict = originalityCheck(direction, [copied]);
  assert.equal(verdict.derivative, true);
  assert.match(verdict.verdict, /near-duplicate/);
  assert.ok(verdict.findings[0].paletteClose, 'palette flagged');
  assert.ok(verdict.findings[0].typeClose, 'type flagged');
});

test('a direction with its own palette and type passes, and no references is reported honestly', () => {
  const direction = byId('clay-sky');
  const different = {
    url: 'https://example.test/other',
    palette: ['#0B0C0E', '#C9A45C', '#7D94B8'],
    fonts: ['Playfair Display', 'Manrope'],
    structure: ['hero', 'practice-areas', 'people']
  };
  assert.equal(originalityCheck(direction, [different]).derivative, false);
  const empty = originalityCheck(direction, []);
  assert.equal(empty.derivative, false);
  assert.match(empty.verdict, /no reference material/);
});
