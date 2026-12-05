import { STYLE_PACKS } from '../services/style-packs/index.js';
import { contrastRatio } from './lib.js';
import { scoreDirection, LIBRARY } from './creative-director.js';
import { parseBrief } from './lib.js';

// Pack selection: the brief decides which licensed component library builds the site. Only packs
// inside the weight budget can run here.
export function selectStylePack(project) {
  const industry = String(project?.brief?.industry || project?.industry || '').toLowerCase();
  const eligible = Object.values(STYLE_PACKS).filter((p) => p.pipelineEligible);
  if (!eligible.length) throw new Error('no style pack fits the weight budget');
  const preferred = eligible.find((p) => p.id === 'bootstrap-rtl');
  return (preferred || eligible[0]).id;
}

export async function designSelector(ctx) {
  const brief = parseBrief(ctx.project);
  const directions = ctx.upstream('design.directions.v1').directions;
  const requirements = ctx.upstream('requirements.spec.v1');
  const strategy = ctx.upstream('business.strategy.v1');

  const scored = directions.map((direction) => {
    const metrics = scoreDirection(direction);
    return { id: direction.id, name: direction.name, ...metrics };
  }).sort((a, b) => b.score - a.score);

  const winner = directions.find((d) => d.id === scored[0].id);
  const profile = {
    selectedId: winner.id,
    stylePack: selectStylePack(ctx.project),
    rationale: `اختير «${winner.name}» لأنه أعلى درجة في التباين والاتساع والتحفظ الحركي (${scored[0].score}). ${winner.thesis}`,
    dna: winner.dna,
    scores: scored.map((s) => ({
      id: s.id,
      score: s.score,
      notes: `تباين النص ${s.inkContrast}:1 · تباين اللون المميز ${s.accentContrast}:1 · تناغم السلّم ${s.harmony} · تحفظ الحركة ${s.restraint}`
    })),
    autoSelected: true,
    approvalNote: 'اختيار آلي حسب سياسة supervised؛ يمكن للعميل اختيار اتجاه آخر قبل النشر.'
  };

  const ux = {
    pages: requirements.pages.map((page) => {
      const sectionsBySlug = {
        index: ['hero', 'highlights', 'story-teaser', 'menu-teaser'],
        menu: ['page-hero', 'menu-groups', 'note'],
        story: ['page-hero', 'story-body', 'timeline', 'quote'],
        visit: ['page-hero', 'hours', 'access', 'contact']
      };
      return {
        slug: page.slug,
        sections: sectionsBySlug[page.slug] || ['page-hero', 'content'],
        journey: `الزائر يصل إلى ${page.title} بغرض «${page.purpose}» وينتهي إلى خطوة واحدة: ${page.slug === 'visit' ? 'اتصال أو واتساب' : 'الصفحة التالية في المسار'}.`
      };
    }),
    navigation: 'تنقل ثابت أعلى الصفحة، أربع روابط، ونداء زيارة في الطرف.',
    rtl: (brief.contentPack?.dir || 'rtl') === 'rtl',
    motionBudgetMs: winner.dna.motion.durationMs,
    strategyRef: strategy.conversionPlan
  };

  const profileArtifact = ctx.emit({
    type: 'design.profile.v1',
    content: profile,
    provenance: { agent: 'design_selector', selected: winner.id, candidates: scored.map((s) => s.id) }
  });
  ctx.emit({
    type: 'ux.blueprint.v1',
    content: ux,
    provenance: { agent: 'design_selector', designProfileArtifactId: profileArtifact.id }
  });
  ctx.log('design selected', { selected: winner.id, score: scored[0].score, contrast: contrastRatio(winner.dna.palette.ink, winner.dna.palette.ground) });
  return { outputArtifactId: profileArtifact.id, summary: `selected ${winner.id} (${scored[0].score})`, usage: [{ kind: 'compute', units: 1, costUsd: 0 }] };
}
