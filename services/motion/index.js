// Motion, pinned in the project and vendored into the build.
//
// Two libraries, both MIT, both copied from vendor/ into the build's own assets on every build:
//   - motion (Framer Motion's engine, vanilla build) does the animation
//   - embla-carousel is the hero library, used only when the business's own site gave us three or
//     more photographs, because a carousel of one photograph is furniture
//
// Nothing here is a CDN link and nothing here is a build-time dependency: the exact files are in the
// repository, so the same commit builds the same page in a year.
//
// Motion is enhancement only. The page is complete with JavaScript off, and with
// prefers-reduced-motion: reduce the script returns before it touches anything. Both facts are
// measured by gates, not asserted here.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const MOTION = {
  name: 'motion',
  version: '11.11.17',
  license: 'MIT',
  file: 'motion-11.11.17.min.js',
  source: 'https://www.npmjs.com/package/motion',
  role: 'the animation engine'
};

export const HERO_LIBRARY = {
  name: 'embla-carousel',
  version: '8.3.0',
  license: 'MIT',
  file: 'embla-carousel-8.3.0.umd.js',
  source: 'https://www.npmjs.com/package/embla-carousel',
  role: 'the hero library: the business\u2019s own photographs, one at a time'
};

/** The script the build ships. Read it before changing what it animates: this is all of it. */
function enhancement({ carousel }) {
  return `(function () {
  // The engine is loaded with defer, which runs after the document is parsed: the inline script waits
  // for DOMContentLoaded, which deferred scripts always beat.
  function start() {
  // A reader who asked for less motion gets the page exactly as built: no animation runs at all.
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var engine = window.Motion || window.motion;
  if (!engine || typeof engine.animate !== 'function') return;
  var ease = [0.22, 0.61, 0.36, 1];
  function rise(el, delay) {
    if (!el) return;
    engine.animate(el, { opacity: [0, 1], transform: ['translateY(12px)', 'translateY(0px)'] },
      { duration: 0.5, delay: delay || 0, easing: ease });
  }
  var hero = document.querySelector('.hero');
  if (hero) {
    ['.display-2', '.lede', '.hero__actions'].forEach(function (sel, i) { rise(hero.querySelector(sel), 0.05 * i); });
    var media = hero.querySelector('.hero__media img');
    if (media) engine.animate(media, { transform: ['scale(1.03)', 'scale(1)'] }, { duration: 0.9, easing: ease });
  }
  // Sections arrive once, the first time they are in view. Nothing is hidden until it is.
  if (typeof engine.inView === 'function') {
    document.querySelectorAll('main section:not(.hero) > .wrap').forEach(function (el) {
      engine.inView(el, function () { rise(el, 0); }, { amount: 0.15 });
    });
  }
${carousel ? `  // The hero library: the business's own photographs, one at a time, keyboard included, no autoplay.
  var viewport = document.querySelector('.hero__carousel .embla__viewport');
  if (viewport && window.EmblaCarousel) {
    var embla = window.EmblaCarousel(viewport, { loop: true, align: 'start' });
    var prev = document.querySelector('.hero__carousel [data-embla-prev]');
    var next = document.querySelector('.hero__carousel [data-embla-next]');
    if (prev) prev.addEventListener('click', function () { embla.scrollPrev(); });
    if (next) next.addEventListener('click', function () { embla.scrollNext(); });
  }
` : ''}  window.__motionApplied = true;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();`;
}

/**
 * Copy the vendored files into the build, and wire the page to them.
 * Returns the html, the files it wrote, and the libraries it used, so the report can say which.
 */
export function installMotion(html, { assetsDir, photos = [], root, carouselMin = 3 } = {}) {
  if (!root) throw new Error('installMotion needs the repository root to find vendor/');
  mkdirSync(assetsDir, { recursive: true });
  const used = [MOTION];
  for (const lib of used) {
    const from = join(root, 'vendor', lib.file);
    if (!existsSync(from)) throw new Error(`vendored file missing: ${from}`);
    copyFileSync(from, join(assetsDir, lib.file));
  }
  const ownPhotos = photos.filter((p) => p && p.src && !/illustrative/i.test(p.src));
  const carousel = ownPhotos.length >= carouselMin;
  if (carousel) {
    const from = join(root, 'vendor', HERO_LIBRARY.file);
    if (!existsSync(from)) throw new Error(`vendored file missing: ${from}`);
    copyFileSync(from, join(assetsDir, HERO_LIBRARY.file));
    used.push(HERO_LIBRARY);
  }
  let outHtml = html;
  if (carousel) {
    // The hero carries the business's own photographs, one at a time. The first slide is the page as
    // built, so with JavaScript off the reader still sees a photograph, not a blank frame.
    const slides = ownPhotos.slice(0, 6).map((photo, i) => `<figure class="figure embla__slide" style="margin:0;flex:0 0 100%;min-width:0">` +
      `<img src="${photo.src}" alt="${String(photo.alt || '').replace(/"/g, '&quot;')}"${photo.naturalWidth ? ` width="${photo.naturalWidth}"` : ''} loading="${i === 0 ? 'eager' : 'lazy'}">` +
      `</figure>`).join('');
    const carouselHtml = `<div class="hero__carousel">` +
      `<div class="embla__viewport" style="overflow:hidden">` +
      `<div class="embla__container" style="display:flex">${slides}</div>` +
      `</div>` +
      `<div class="hero__carousel-nav" style="display:flex;gap:var(--space-s);margin-block-start:var(--space-s)">` +
      `<button type="button" data-embla-prev aria-label="Previous photograph" style="appearance:none;border:1px solid currentColor;background:none;border-radius:999px;padding:.4rem .9rem;color:inherit;font:inherit;cursor:pointer">Previous</button>` +
      `<button type="button" data-embla-next aria-label="Next photograph" style="appearance:none;border:1px solid currentColor;background:none;border-radius:999px;padding:.4rem .9rem;color:inherit;font:inherit;cursor:pointer">Next</button>` +
      `</div></div>`;
    const figure = /<figure\b[^>]*class="[^"]*figure[^"]*"[\s\S]*?<\/figure>/i.exec(outHtml);
    if (figure) {
      outHtml = outHtml.replace(figure[0], carouselHtml);
    } else {
      const media = /<div\b[^>]*class="[^"]*hero__media[^"]*"[^>]*>/i.exec(outHtml);
      if (media) outHtml = outHtml.replace(media[0], `${media[0]}${carouselHtml}`);
    }
    // The slides fill the hero's own media box: the template sizes that box, and a slide that keeps its
    // own aspect ratio inside it leaves a band of empty colour under the photograph.
    outHtml = outHtml.replace(/<\/head>/i, `<style id="hero-carousel">#hero-carousel .hero__carousel,#hero-carousel .embla__viewport,#hero-carousel .embla__container,#hero-carousel .embla__slide{height:100%}#hero-carousel .embla__slide{position:relative}#hero-carousel .embla__slide img{display:block;width:100%;height:100%;object-fit:cover}</style>\n</head>`);
  }
  const scripts = used.map((lib) => `<script src="assets/${lib.file}" defer></script>`).join('\n');
  const inline = `<script>\n${enhancement({ carousel })}\n</script>`;
  const out = outHtml.includes('</body>')
    ? outHtml.replace('</body>', `${scripts}\n${inline}\n</body>`)
    : `${outHtml}\n${scripts}\n${inline}\n`;
  return { html: out, files: used.map((lib) => join(assetsDir, lib.file)), used, carousel, ownPhotos: ownPhotos.length };
}

/** What the page claims about motion, for design-decision.json: which libraries, and what they do. */
export function motionRecord(result) {
  return {
    libraries: result.used.map((lib) => ({ name: lib.name, version: lib.version, license: lib.license, role: lib.role, source: lib.source })),
    heroCarousel: result.carousel ? 'the business\u2019s own photographs rotate in the hero' : 'no carousel: fewer than three of the business\u2019s own photographs',
    reducedMotion: 'the script returns before it animates when prefers-reduced-motion: reduce is set',
    withoutJavascript: 'the page is complete: motion is enhancement, and no content is hidden waiting for it'
  };
}
