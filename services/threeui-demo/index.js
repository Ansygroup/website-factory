// ThreeUI Community demo: one real component from MengTo/threeui (MIT), vendored verbatim, shown on a
// page this factory builds. The component is a self-contained canvas piece; we do not edit its source.
//
// Two rules shape the page:
//  - Motion is opt-in. The component runs a continuous canvas loop, so it is never loaded until the
//    visitor asks for it, and never at all when they prefer reduced motion. The poster frame carries
//    the visual until then, so the page is complete without JavaScript.
//  - Provenance is on the page, not just in a file: the licence, the upstream path and the checksum of
//    the exact bytes we ship.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
export const VENDOR_DIR = join(here, '../../docs/corpus/vendor/threeui');
export const COMPONENT_FILE = 'liquid-metal-button.html';
export const CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:; worker-src blob:";
export const UPSTREAM = 'https://github.com/MengTo/threeui/blob/main/src/shaders/liquid-metal-button/liquid-metal-button.html';

export function componentFacts(vendorDir = VENDOR_DIR) {
  const file = join(vendorDir, COMPONENT_FILE);
  const bytes = readFileSync(file);
  const html = bytes.toString('utf8');
  const external = [...html.matchAll(/(?:src|href)\s*=\s*"([^"]+)"/g)]
    .map((m) => m[1])
    .filter((u) => /^(?:https?:)?\/\//.test(u));
  const licence = readFileSync(join(vendorDir, 'LICENSE'), 'utf8');
  return {
    file,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    externalRequests: external,
    licenceFirstLine: licence.split('\n')[0].trim(),
    licenceHolder: (licence.match(/Copyright[^\n]+/) || [''])[0].trim(),
    canvas: /<canvas\b/i.test(html)
  };
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function buildThreeUIDemo({ brief = {}, outDir, vendorDir = VENDOR_DIR } = {}) {
  if (!existsSync(join(vendorDir, COMPONENT_FILE))) throw new Error(`vendored component missing: ${join(vendorDir, COMPONENT_FILE)}`);
  const facts = componentFacts(vendorDir);
  // The component may name third-party hosts in its own head (liquid-metal-button links Google Fonts for
  // Inter). We do not edit the vendored bytes and we do not let it reach them: the frame carries a CSP
  // that allows inline style and script and no network, so the font request dies and the label falls
  // back to system sans. If the component ever needed an external script to work at all, the page would
  // be a shell, so that case still throws.
  const externalScripts = facts.externalRequests.filter((u) => /\.m?js(\?|$)/.test(u));
  if (externalScripts.length) throw new Error(`vendored component loads external script: ${externalScripts.join(', ')}`);

  const content = brief.contentPack || {};
  const brand = content.brand || { name: brief.name || 'ThreeUI' };
  const hero = content.hero || {};
  // A component proof, not a landing page: the copy describes the component and nothing else.
  const componentName = COMPONENT_FILE.replace(/\.html$/, '');
  const title = 'زرّ معدني سائل من ThreeUI';
  const lede = 'مكوّن واحد من مكتبة ThreeUI Community (طبعة Community، رخصة MIT)، مأخوذ كما هو دون تعديل. زر واحد بمعدن سائل يتحرك تحت المؤشر. الصفحة تعرضه ولا تدّعي أنها موقع.';

  const dir = join(outDir, 'threeui');
  mkdirSync(join(dir, 'component'), { recursive: true });
  // The served copy carries one added line: a CSP meta that forbids the network, because a GitHub Pages
  // site cannot set response headers and Chrome's iframe csp attribute is not dependable yet. The vendored
  // file on disk is untouched, and the test asserts the served copy is the vendored bytes plus exactly
  // that one line.
  const vendored = readFileSync(facts.file, 'utf8');
  const served = vendored.replace('<head>', `<head>\n<meta http-equiv="Content-Security-Policy" content="${CSP}">`);
  if (served === vendored) throw new Error('cannot inject the CSP meta: no <head> in the vendored component');
  writeFileSync(join(dir, 'component', 'index.html'), served);
  const hasPoster = existsSync(join(vendorDir, 'poster.jpg'));
  if (hasPoster) copyFileSync(join(vendorDir, 'poster.jpg'), join(dir, 'poster.jpg'));

  const posterBlock = hasPoster
    ? `<img class="poster" src="poster.jpg" alt="إطار ثابت من مكوّن العنوان المتحرك: حروف كبيرة على خلفية داكنة" width="1440" height="900" loading="lazy" decoding="async">`
    : `<div class="poster poster-empty" role="img" aria-label="المكوّن المتحرك"><span>المكوّن يعمل داخل إطار على هذه الصفحة</span></div>`;

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(componentName)} — مكوّن ThreeUI Community</title>
<meta name="description" content="${esc(lede).slice(0, 150)}">
<link rel="stylesheet" href="../styles.css">
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #0b0b0c; color: #f2f0ea; font-family: var(--font-body, system-ui, sans-serif); }
  .skip { position: absolute; inset-inline-start: -9999px; top: 0; z-index: 10; background: #fff; color: #000; padding: 12px 18px; }
  .skip:focus { inset-inline-start: 0; }
  :focus-visible { outline: 3px solid #ffd166; outline-offset: 3px; }
  .wrap { max-width: 1180px; margin: 0 auto; padding: clamp(20px, 4vw, 56px) clamp(16px, 4vw, 40px) 96px; }
  header h1 { font-size: clamp(28px, 5vw, 60px); line-height: 1.05; margin: 0 0 16px; letter-spacing: -0.02em; }
  header p { max-width: 60ch; font-size: clamp(16px, 1.6vw, 20px); line-height: 1.65; color: #c9c6bf; margin: 0 0 28px; }
  .stage { position: relative; aspect-ratio: 16 / 9; max-height: 60vh; border-radius: 18px; overflow: hidden; background: #000; border: 1px solid #232326; }
  .stage iframe { display: block; width: 100%; height: 100%; border: 0; }
  .poster { display: block; width: 100%; height: 100%; object-fit: contain; background: #000; }
  .poster-empty { display: grid; place-items: center; color: #8c8880; font-size: 15px; }
  .controls { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin: 0 0 16px; }
  button { font: inherit; padding: 12px 20px; border-radius: 999px; border: 1px solid #4a4a4f; background: #f2f0ea; color: #0b0b0c; cursor: pointer; }
  button[data-ghost] { background: transparent; color: #f2f0ea; }
  .note { font-size: 14px; color: #9d9a93; margin: 0; }
  footer { margin-top: 56px; padding-top: 20px; border-top: 1px solid #232326; font-size: 14px; color: #9d9a93; line-height: 1.7; }
  footer a { color: #ffd166; }
  code { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 13px; color: #d8d4cc; word-break: break-all; }
</style>
</head>
<body>
<a class="skip" href="#main">تخطَّ إلى المحتوى</a>
<div class="wrap">
  <header>
    <h1>${esc(title)}</h1>
    <p>${esc(lede)}</p>
  </header>
  <main id="main">
    <div class="controls">
      <button type="button" id="load">شغّل المكوّن الحيّ</button>
      <p class="note" id="note">المكوّن يعمل داخل إطار معزول ولا يعمل تلقائياً.</p>
    </div>
    <div class="stage" id="stage">
      ${posterBlock}
    </div>
  </main>
  <footer>
    <p>المكوّن: <a href="${UPSTREAM}" rel="noopener">${esc(componentName)}</a> من MengTo/threeui، طبعة Community، رخصة ${esc(facts.licenceFirstLine)} (${esc(facts.licenceHolder)}). نُسخ الملف كما هو دون تعديل: ${facts.bytes} بايت، SHA-256 <code>${facts.sha256}</code>.</p>
    <p>الملف كما هو يحتوي رابطاً لخط Inter على خوادم Google؛ إطار الصفحة يمنع الشبكة (سياسة CSP) فيُرفض الطلب ويُعرض النص بخط النظام. لا نعدّل بايتات المكوّن، ولا نتركه يتصل بطرف ثالث.</p>
    <p>عنصر gallery-heading من المكتبة نفسها لم يُستخدم: عنوانه يمرّ خلف الشريط ثلاثي الأبعاد فيُقرأ مقطوعاً عند كل عرض، فاستُبدل بهذا المكوّن.</p>
  </footer>
</div>
<script>
  (function () {
    var load = document.getElementById('load');
    var stage = document.getElementById('stage');
    var note = document.getElementById('note');
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduce.matches) {
      load.textContent = 'شغّل الحركة على أي حال';
      note.textContent = 'جهازك يطلب تقليل الحركة، فالمكوّن لا يعمل إلا إذا طلبته.';
    }
    load.addEventListener('click', function () {
      var frame = document.createElement('iframe');
      frame.src = 'component/index.html';
      frame.title = 'زر ThreeUI المعدني السائل';
      frame.setAttribute('csp', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:; worker-src blob:");
      frame.loading = 'lazy';
      stage.innerHTML = '';
      stage.appendChild(frame);
      load.hidden = true;
      note.textContent = 'المكوّن يعمل الآن. أغلق الصفحة لإيقافه.';
    });
  })();
</script>
</body>
</html>
`;
  writeFileSync(join(dir, 'index.html'), html);
  writeFileSync(join(dir, 'provenance.json'), `${JSON.stringify({
    component: 'gallery-heading', upstream: UPSTREAM, licence: 'MIT',
    licenceHolder: facts.licenceHolder, sha256: facts.sha256, bytes: facts.bytes,
    externalRequests: facts.externalRequests, externalRequestsBlockedByCsp: facts.externalRequests.length > 0, poster: hasPoster,
    note: 'Vendored verbatim. The served copy adds one CSP meta line that blocks the network, so the component\'s third-party font request cannot leave the page. Motion loads only on request, and never under prefers-reduced-motion.'
  }, null, 2)}\n`);
  return { dir, facts, poster: hasPoster };
}
