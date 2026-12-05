import { assertValid } from '../packages/contracts/validate.js';
import { projectBrief } from '../packages/contracts/schemas.js';
import { parseBrief } from './lib.js';

const PURPOSE = {
  index: 'الصفحة الرئيسية: تشرح المعروض وتوجّه الزائر للخطوة التالية.',
  menu: 'القائمة: تفاصيل المنتجات والأسعار بدون حشو.',
  story: 'الحكاية: من نحن وكيف نعمل، بلغة قريبة.',
  visit: 'الزيارة: العنوان والمواعيد ووسيلة تواصل مباشرة.',
  contact: 'التواصل: قناة واحدة واضحة بدل نموذج معقّد.',
  services: 'الخدمات: ما نقدمه ولمن.',
  pricing: 'الأسعار: الباقات وما تشمله.',
  about: 'من نحن: الثقة والخبرة.'
};

export async function intake(ctx) {
  const brief = parseBrief(ctx.project);
  assertValid(projectBrief, {
    ...brief,
    pages: Array.isArray(brief.pages) && brief.pages.length ? brief.pages : ['index']
  }, 'project brief');

  const pages = brief.pages.map((slug) => ({
    slug,
    title: brief.contentPack?.pages?.[slug]?.title || slug,
    purpose: brief.contentPack?.pages?.[slug]?.purpose || PURPOSE[slug] || `صفحة ${slug}.`
  }));

  const spec = {
    summary: `${brief.name}: ${brief.business} الجمهور: ${brief.audience}. الهدف الأساسي: ${brief.goals.join('، ')}.`,
    pages,
    goals: brief.goals,
    assumptions: [
      brief.industry ? `القطاع: ${brief.industry}.` : 'القطاع غير محدد؛ بنينا على وصف النشاط.',
      'المحتوى النصي مقدّم من العميل في contentPack؛ لا يُختلق محتوى تجاري.',
      'لا توجد صور مرخّصة بعد، فالتصميم طباعي بالكامل وبدون صور.',
      'الأرقام والأسعار والمواعيد مسؤولية العميل، ومعلّمة في التقرير كبيانات غير متحققة.'
    ],
    openQuestions: [
      'هل توجد صور للمنتج/المكان بترخيص واضح؟',
      'هل الأسعار نهائية وتشمل الضريبة؟',
      'هل يوجد دومين مخصص جاهز للربط؟'
    ]
  };

  const artifact = ctx.emit({
    type: 'requirements.spec.v1',
    content: spec,
    provenance: { agent: 'intake', source: 'project.brief', projectId: ctx.project.id }
  });
  ctx.log('requirements spec produced', { pages: pages.length });
  return { outputArtifactId: artifact.id, summary: `${pages.length} pages scoped`, usage: [{ kind: 'compute', units: 1, costUsd: 0 }] };
}
