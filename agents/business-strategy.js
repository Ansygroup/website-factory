import { parseBrief } from './lib.js';

export async function businessStrategy(ctx) {
  const brief = parseBrief(ctx.project);
  const requirements = ctx.upstream('requirements.spec.v1');
  const reference = (ctx.artifactsByType('reference.report.v1').pop()) || { observations: [], gaps: [], injectionSignals: [] };

  const journeys = requirements.pages.map((page) => ({
    page: page.slug,
    intent: page.purpose,
    entry: page.slug === 'index' ? 'search / direct' : 'navigation',
    successSignal: page.slug === 'visit' ? 'address or phone opened' : page.slug === 'menu' ? 'price list read' : 'next page opened'
  }));

  const features = [
    { name: 'صفحة رئيسية بموضع واحد واضح للنداء', priority: 'must', rationale: 'الزائر يحتاج قرار واحد في أول شاشة.' },
    { name: 'قائمة/خدمات بأسعار مقروءة', priority: 'must', rationale: `الهدف المعلن: ${brief.goals.join('، ')}.` },
    { name: 'وسيلة تواصل مباشرة (هاتف/واتساب)', priority: 'must', rationale: 'بدون نموذج خلفي لا يمكن تسليم رسائل؛ الرابط المباشر أصدق.' },
    { name: 'صفحة زيارة بالمواعيد', priority: 'should', rationale: 'يقلل أسئلة «إنتو فاتحين امتى».' },
    { name: 'حكاية العلامة', priority: 'should', rationale: 'الثقة في المشاريع الصغيرة تأتي من الحكاية.' },
    { name: 'مدونة/محتوى دوري', priority: 'could', rationale: 'يحتاج التزام نشر؛ خارج نطاق هذه المرحلة.' },
    { name: 'نموذج تواصل بخلفية تخزين', priority: 'wont', rationale: 'يحتاج استضافة قاعدة بيانات وحماية بيانات؛ مؤجل بقرار.' }
  ];

  const strategy = {
    positioning: `${brief.name} — ${brief.industry || 'نشاط محلي'} يستهدف ${brief.audience}.`,
    journeys,
    features,
    conversionPlan: 'مسار واحد: الرئيسية ← القائمة ← الزيارة/واتساب. كل صفحة تنتهي بنداء واحد.',
    evidence: {
      referenceObservations: reference.observations.length,
      referenceGaps: reference.gaps,
      referenceSignalsUsed: [...new Set(reference.observations.map((o) => o.kind))]
    },
    notDoing: ['تحليلات تتبع خارجية (خصوصية)', 'نماذج تجمع بيانات شخصية', 'صور غير مرخصة']
  };

  const artifact = ctx.emit({
    type: 'business.strategy.v1',
    content: strategy,
    provenance: { agent: 'business_strategy', inputs: ['requirements.spec.v1', 'reference.report.v1'] }
  });
  ctx.log('strategy produced', { journeys: journeys.length, features: features.length });
  return { outputArtifactId: artifact.id, summary: `${journeys.length} journeys, ${features.length} feature decisions`, usage: [{ kind: 'compute', units: 1, costUsd: 0 }] };
}
