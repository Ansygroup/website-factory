import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { renderSite } from '../services/site-renderer/render.js';
import { renderSiteWithPack } from '../services/style-packs/render.js';
import { parseBrief, sha256 } from './lib.js';

function walk(dir, base = dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const abs = join(dir, entry);
    const stats = statSync(abs);
    if (stats.isDirectory()) walk(abs, base, out);
    else out.push({ abs, rel: relative(base, abs).split('\\').join('/'), bytes: stats.size });
  }
  return out;
}

export async function frontendEngineer(ctx) {
  const workspace = ctx.upstream('workspace.manifest.v1');
  const profile = ctx.upstream('design.profile.v1');
  const ux = ctx.upstream('ux.blueprint.v1');
  const requirements = ctx.upstream('requirements.spec.v1');
  const photos = (() => { try { return ctx.upstream('photo.set.v1'); } catch { return { images: [] }; } })();
  const brief = parseBrief(ctx.project);
  const baseUrl = ctx.project.constraints?.publicBaseUrl || '/';

  // When the selector named a licensed component library, that library builds the site. Otherwise
  // the factory's own renderer does.
  const result = profile.stylePack
    ? renderSiteWithPack({
      packId: profile.stylePack,
      brief,
      ux,
      outDir: workspace.siteDir,
      photos: (photos.images || []).map((img) => {
        const hero = (img.derivatives || []).find((d) => d.kind === 'hero' && d.width >= 1200) || (img.derivatives || [])[0];
        return hero ? {
          file: join(workspace.siteDir, 'assets/photos', hero.path),
          alt: img.alt || img.title, author: img.author, licence: img.licence, source: img.source, origin: img.origin || 'stock',
          naturalWidth: hero.width, heroEligible: img.heroEligible !== false
        } : null;
      }).filter(Boolean),
      logo: photos.logo ? { file: join(workspace.siteDir, photos.logo.path), alt: brief.contentPack?.brand?.name || brief.name } : null
    })
    : renderSite({
      brief,
      requirements,
      profile,
      ux,
      outDir: workspace.siteDir,
      baseUrl,
      photos,
      generatedAt: ctx.now()
    });

  const files = walk(workspace.siteDir).map((file) => ({
    path: file.rel,
    bytes: file.bytes,
    sha256: sha256(readFileSync(file.abs))
  }));
  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);

  const source = {
    siteDir: workspace.siteDir,
    baseUrl,
    generatedAt: ctx.now(),
    designDirection: profile.selectedId,
    photos: (photos.images || []).map((img) => ({ id: img.id, licence: img.licence, author: img.author, sourceUrl: img.sourceUrl })),
    files,
    pages: result.pages,
    stylePack: result.pack || null
  };
  const sourceArtifact = ctx.emit({
    type: 'site.source.v1',
    content: source,
    provenance: { agent: 'frontend_engineer', designProfile: profile.selectedId, renderer: result.pack ? `style-pack:${result.pack.id}` : 'static_story_v1' }
  });

  const report = {
    summary: `تم توليد ${result.pages.length} صفحة (${totalBytes} بايت) ${result.pack ? `بمكتبة ${result.pack.library} ${result.pack.version}` : `من DNA «${profile.selectedId}»`}.`,
    pages: result.pages,
    fileCount: files.length,
    designDecisions: [
      `الخطوط: ${profile.dna.type.display} للعناوين و${profile.dna.type.body} للنص، مع سلم أحجام يعتمد clamp.`,
      `اللون: أرضية ${profile.dna.palette.ground} وحبر ${profile.dna.palette.ink} ولون مميز ${profile.dna.palette.accent}.`,
      `الحركة: ${profile.dna.motion.style} بمدة ${profile.dna.motion.durationMs}ms وتُلغى بالكامل مع prefers-reduced-motion.`,
      'RTL أصلي: الاتجاه والمسافات المنطقية (inline/block) لا تعتمد على left/right.',
      'بنية: مناطق دلالية، رابط تجاوز، aria-current، ووصف للخريطة التخطيطية.'
    ],
    gaps: [
      'لا صور: لم تُقدَّم أصول مرخصة، والتصميم طباعي بالكامل.',
      'الخطوط تُحمَّل من Google Fonts (يمكن استضافتها محليًا لاحقًا).',
      'المحتوى النصي من contentPack المقدَّم من العميل؛ الأرقام والمواعيد تحتاج تأكيده.'
    ]
  };
  ctx.emit({ type: 'implementation.report.v1', content: report, provenance: { agent: 'frontend_engineer', sourceArtifactId: sourceArtifact.id } });
  ctx.log('site rendered', { pages: result.pages.length, files: files.length, bytes: totalBytes, pack: result.pack?.id || null });
  return {
    outputArtifactId: sourceArtifact.id,
    summary: report.summary,
    usage: [
      { kind: 'compute', units: 1, costUsd: 0 },
      { kind: 'storage.write', units: files.length, costUsd: 0, meta: { files: files.length } }
    ]
  };
}
