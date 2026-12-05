export async function technicalArchitect(ctx) {
  const profile = ctx.upstream('design.profile.v1');
  const ux = ctx.upstream('ux.blueprint.v1');
  const strategy = ctx.upstream('business.strategy.v1');

  const record = {
    stackPreset: 'static_story_v1',
    decision: 'موقع ثابت (HTML/CSS/JS) بدون إطار عمل: لا بناء، لا تبعيات، لا حاجة لخادم. يناسب موقع تعريفي بمحتوى مستقر، ويسلّم أسرع وأرخص من Next.js مع نفس جودة التصميم والوصولية.',
    consequences: [
      'لا يوجد نموذج تواصل بخلفية؛ التواصل عبر هاتف/واتساب (قرار واعٍ في الاستراتيجية).',
      'لا توجد قاعدة بيانات ولا مصادقة في هذا النطاق؛ تُضاف في قالب full_stack_later.',
      'الخطوط من Google Fonts؛ يمكن استضافتها محليًا لاحقًا لتحسين الخصوصية والأداء.',
      'النشر إلى استضافة ثابتة (GitHub Pages) عبر مسار نشر مؤتمت.',
      `الحركة محدودة بـ ${profile.dna.motion.durationMs}ms وتُلغى مع prefers-reduced-motion.`
    ],
    deployment: { target: 'github_pages', mode: 'production' },
    pages: ux.pages.map((p) => p.slug),
    securityNotes: [
      'لا أسرار في الموقع الثابت ولا اتصال بقاعدة بيانات.',
      'كل محتوى المراجع يُخزَّن كبيانات غير موثوقة ولا يُنفَّذ.',
      'رؤوس CSP لا يمكن ضبطها على GitHub Pages؛ مسجّل كقيد معروف.'
    ],
    strategyRef: strategy.positioning
  };

  const architectureArtifact = ctx.emit({
    type: 'architecture.record.v1',
    content: record,
    provenance: { agent: 'technical_architect', inputs: ['design.profile.v1', 'ux.blueprint.v1', 'business.strategy.v1'] }
  });

  const plan = {
    nodes: [
      { name: 'content.populate', owner: 'frontend_engineer', dependsOn: [], outputContract: 'implementation.report.v1', estimateUsd: 0.02 },
      { name: 'pages.render', owner: 'frontend_engineer', dependsOn: ['content.populate'], outputContract: 'site.source.v1', estimateUsd: 0.03 },
      { name: 'styles.system', owner: 'frontend_engineer', dependsOn: ['content.populate'], outputContract: 'site.source.v1', estimateUsd: 0.02 },
      { name: 'motion.pass', owner: 'motion_engineer', dependsOn: ['styles.system'], outputContract: 'site.source.v1', estimateUsd: 0.01 },
      { name: 'a11y.pass', owner: 'accessibility_qa', dependsOn: ['pages.render'], outputContract: 'test.report.v1', estimateUsd: 0.01 }
    ],
    notes: 'الخريطة داخل مهمة site_build؛ المخطط الدائم (DAG التنفيذي) في محرك التشغيل.'
  };
  ctx.emit({ type: 'task.graph.v1', content: plan, provenance: { agent: 'technical_architect', architectureArtifactId: architectureArtifact.id } });

  return { outputArtifactId: architectureArtifact.id, summary: 'stack static_story_v1 with 5 implementation tasks', usage: [{ kind: 'compute', units: 1, costUsd: 0 }] };
}
