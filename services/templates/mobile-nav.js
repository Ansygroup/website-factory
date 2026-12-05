// A phone header with no menu is not a compact header, it is a dead end: the only way to another page
// is to scroll to the footer. The template's navigation is hidden below 60rem, so this adds the one
// control the header is missing. The menu is a plain button and a few lines of script, with a
// <noscript> fallback that shows the links anyway, so the header still works if the script is blocked.

const STYLE = `<style id="factory-nav">.nav-toggle{display:none;flex-direction:column;align-items:center;justify-content:center;width:2.5rem;height:2.5rem;padding:0;margin-inline-start:var(--space-2xs);border:1px solid currentColor;border-radius:var(--radius-xs);background:transparent;color:inherit;cursor:pointer;flex:0 0 auto}
.nav-toggle__bar{display:block;width:1.15rem;height:2px;background:currentColor;transition:transform var(--dur-1,160ms) linear,opacity var(--dur-1,160ms) linear}
.nav-toggle__bar+.nav-toggle__bar{margin-block-start:4px}
.site-header.nav-open .nav-toggle__bar:nth-child(1){transform:translateY(6px) rotate(45deg)}
.site-header.nav-open .nav-toggle__bar:nth-child(2){opacity:0}
.site-header.nav-open .nav-toggle__bar:nth-child(3){transform:translateY(-6px) rotate(-45deg)}
@media (min-width:60rem){
  .site-header .nav{flex-wrap:nowrap;gap:clamp(.5rem,.85vw,.85rem);font-size:var(--step--2)}
  .site-header__inner{flex-wrap:wrap;row-gap:.5rem}
  .site-header .nav{order:3;flex:1 0 100%;justify-content:flex-start}
  .site-header .brand{flex:0 0 auto;font-size:var(--step--1)!important;letter-spacing:0!important;white-space:nowrap;overflow:visible;text-overflow:clip}
  .site-header .header-actions .link{font-size:var(--step--1)}
  .site-header .header-actions .btn{padding:.55rem .8rem;font-size:var(--step--2)}
  .site-header .nav a{white-space:nowrap}
  .site-header .header-actions a{white-space:nowrap}
  .site-header .brand{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
}
@media (max-width:40rem){
  .site-header .brand{font-size:.68em!important;white-space:normal!important;overflow:visible!important;text-overflow:clip!important;line-height:1.12;letter-spacing:.01em}
  .site-header__inner{gap:var(--space-2xs)!important}
  .site-header .header-actions a{font-size:var(--step--1)}
}
@media (max-width:59.99rem){
  .site-header .nav-toggle{display:inline-flex}
  .site-header .nav{display:none;position:absolute;inset-inline:0;inset-block-start:100%;z-index:20;flex-direction:column;align-items:stretch;gap:0;margin:0;padding:var(--space-2xs) var(--gutter,1.25rem) var(--space-s);background:var(--paper,var(--surface,#111));border-block-start:1px solid currentColor;box-shadow:0 1.5rem 2rem -1rem rgb(0 0 0 / .35)}
  .site-header.nav-open .nav{display:flex}
  .site-header .nav a{padding-block:.8rem;font-size:var(--step-0);white-space:normal}
  .site-header .nav a::after{display:none}
  .site-header{position:relative}
}
</style>`;

const SCRIPT = `<script id="factory-nav-js">(function(){var h=document.querySelector('.site-header');if(!h)return;var b=h.querySelector('.nav-toggle');if(!b)return;b.addEventListener('click',function(){var open=h.classList.toggle('nav-open');b.setAttribute('aria-expanded',open?'true':'false');});h.addEventListener('click',function(e){if(e.target.closest('.nav a')){h.classList.remove('nav-open');b.setAttribute('aria-expanded','false');}});})();</script>`;

const BUTTON = `<button class="nav-toggle" type="button" aria-expanded="false" aria-controls="primary-nav" aria-label="Open menu"><span class="nav-toggle__bar"></span><span class="nav-toggle__bar"></span><span class="nav-toggle__bar"></span></button>`;

/** Add the phone menu to a page that has the template's header. Safe to run twice. */
export function ensureMobileNav(html) {
  let out = String(html || '');
  const nav = /<nav\b([^>]*class="[^"]*\bnav\b[^"]*"[^>]*)>/i.exec(out);
  if (!nav) return out;
  const hasToggle = /class="[^"]*\bnav-toggle\b/.test(out);
  if (!hasToggle) {
    const open = nav[0];
    const withId = /\bid="/.test(nav[1]) ? open : open.replace(/>$/, ' id="primary-nav">');
    out = out.replace(open, `${BUTTON}\n    ${withId}`);
  }
  if (!/id="factory-nav"/.test(out)) out = out.replace(/<\/head>/i, `${STYLE}\n</head>`);
  if (!/id="factory-nav-js"/.test(out)) out = out.replace(/<\/body>/i, `${SCRIPT}\n</body>`);
  if (!/<noscript><style>\.site-header \.nav\{display:flex!important\}<\/style><\/noscript>/.test(out)) {
    out = out.replace(/<\/head>/i, `<noscript><style>.site-header .nav{display:flex!important}</style></noscript>\n</head>`);
  }
  return out;
}
