import { contrastRatio } from './lib.js';

const LIBRARY = [
  {
    id: 'ink-ember',
    name: 'حبر وجمر',
    thesis: 'ورق كريمي دافئ، حبر شبه أسود، ولمسة جمرية واحدة. الحضور من حجم الحرف لا من الزخرفة.',
    dna: {
      palette: { ground: '#F5EEE3', ink: '#17130F', accent: '#B4462A', muted: '#6F6357', support: '#5A6349' },
      type: { display: 'Almarai', body: 'IBM Plex Sans Arabic', scale: [0.85, 1, 1.25, 1.6, 2.1, 2.8, 3.6] },
      space: { unit: 8, rhythm: [8, 16, 24, 40, 64] },
      motion: { style: 'quiet reveal', durationMs: 220, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
      texture: 'حبيبات ورق خفيفة وخطوط شعرية بدل البطاقات'
    },
    originality: 'مبني على تناقض دافئ/حاد: أرضية ورقية مع حبر ثقيل ولمسة جمر واحدة. لا يقلد قوالب المتاجر ولا يعتمد صورًا جاهزة.'
  },
  {
    id: 'night-gold',
    name: 'ليل وذهب',
    thesis: 'حقل أخضر غامق وذهب هادئ؛ إحساس مسائي، مناسب للمنتج اللي بيتشرب بالليل.',
    dna: {
      palette: { ground: '#0F1A14', ink: '#EDE7DA', accent: '#C9A227', muted: '#8FA394', support: '#2F4A3A' },
      type: { display: 'Readex Pro', body: 'IBM Plex Sans Arabic', scale: [0.85, 1, 1.22, 1.55, 2, 2.6, 3.3] },
      space: { unit: 9, rhythm: [9, 18, 27, 45, 72] },
      motion: { style: 'slow fade', durationMs: 280, easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)' },
      texture: 'حقل غامق مع خطوط ذهبية رفيعة'
    },
    originality: 'تكوين غامق بتباين عالٍ، يعتمد على الحرف والفراغ بدل الصور. مختلف جذريًا عن الاتجاه الأول في القيمة اللونية.'
  },
  {
    id: 'clay-sky',
    name: 'طين وسماء',
    thesis: 'ألوان طينية ترابية مع أزرق مخضر، وإيقاع أهدأ وأكثر تحررًا في المسافات.',
    dna: {
      palette: { ground: '#EFE7DC', ink: '#23303A', accent: '#2F6B6B', muted: '#6B7A80', support: '#C98E5A' },
      type: { display: 'Amiri', body: 'Almarai', scale: [0.9, 1, 1.2, 1.5, 1.95, 2.5, 3.2] },
      space: { unit: 10, rhythm: [10, 20, 30, 50, 80] },
      motion: { style: 'barely there', durationMs: 180, easing: 'ease-out' },
      texture: 'أرضية طينية ومسافات سخية'
    },
    originality: 'اتجاه هادئ يعتمد على الخط العربي الكلاسيكي في العناوين مع جسم حديث؛ يبتعد عن الحدة التجارية.'
  }
];

function scoreDirection(direction) {
  const p = direction.dna.palette;
  const inkContrast = contrastRatio(p.ink, p.ground);
  const accentContrast = contrastRatio(p.accent, p.ground);
  const scale = direction.dna.type.scale;
  const ratios = scale.slice(1).map((v, i) => v / scale[i]);
  const avgRatio = ratios.reduce((a, b) => a + b, 0) / ratios.length;
  const harmony = 1 - Math.min(1, Math.abs(avgRatio - 1.28) / 0.5);
  const restraint = 1 - Math.min(1, direction.dna.motion.durationMs / 600);
  const score = Number((
    Math.min(1, inkContrast / 12) * 0.4
    + Math.min(1, accentContrast / 4.5) * 0.25
    + harmony * 0.2
    + restraint * 0.15
  ).toFixed(3));
  return { score, inkContrast, accentContrast, harmony: Number(harmony.toFixed(2)), restraint: Number(restraint.toFixed(2)) };
}

export async function creativeDirector(ctx) {
  const reference = ctx.upstream('reference.report.v1');
  const directions = LIBRARY.map((direction) => ({
    ...direction,
    scores: scoreDirection(direction)
  }));
  const signals = [...new Set(reference.observations.map((o) => o.kind))];
  const payload = {
    directions: directions.map(({ scores, ...rest }) => rest),
    referenceSignals: signals,
    note: 'المراجع استُخدمت كإشارات مجمّعة فقط (عناوين/ألوان/خطوط)، ولم يُنسخ أي تصميم أو نص.'
  };
  const artifact = ctx.emit({
    type: 'design.directions.v1',
    content: payload,
    provenance: { agent: 'creative_director', library: LIBRARY.length, referenceSignals: signals }
  });
  ctx.log('design directions generated', { count: directions.length });
  return {
    outputArtifactId: artifact.id,
    summary: `${directions.length} original directions`,
    usage: [{ kind: 'compute', units: 1, costUsd: 0 }]
  };
}

export { scoreDirection, LIBRARY };
