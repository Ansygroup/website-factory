// Single-page client preview renderer.
// Input: one data file (name, trade, city, phone, services[3], differentiators[3], images).
// Output: one self-contained HTML page (mobile-first, no framework, no external JS).

const esc = (s = '') =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const initials = (name) =>
  name
    .replace(/[^A-Za-z ]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

const telHref = (c) => c.phoneHref || '+' + String(c.phone).replace(/[^\d]/g, '');

const phoneIcon = `<svg viewBox="0 0 24 24" aria-hidden="true" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 3.5h3l1.5 4-2 1.5a12 12 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2Z"/></svg>`;

export function render(c) {
  const tel = telHref(c);
  const mark = c.mark || initials(c.name);
  const nav = [
    ['#services', 'Services'],
    ['#work', 'Our work'],
    ['#why', 'Why us'],
    ['#contact', 'Contact'],
  ]
    .map(([h, l]) => `<a href="${h}">${esc(l)}</a>`)
    .join('');

  const services = c.services
    .map(
      (s, i) => `
          <article class="svc reveal" style="--d:${i}">
            <span class="svc-n">${String(i + 1).padStart(2, '0')}</span>
            <h3>${esc(s.title)}</h3>
            <p>${esc(s.body)}</p>
            <span class="svc-arrow" aria-hidden="true">&rarr;</span>
          </article>`
    )
    .join('');

  const stats = c.stats
    .map(
      (s, i) => `
          <div class="stat reveal" style="--d:${i}">
            <strong>${esc(s.value)}</strong>
            <span>${esc(s.label)}</span>
          </div>`
    )
    .join('');

  const work = c.work
    .map(
      (w, i) => `
          <figure class="shot shot-${i + 1} reveal" style="--d:${i}">
            <img src="img/${esc(w.img)}" alt="${esc(w.alt)}" loading="lazy" decoding="async" />
            <figcaption>${esc(w.caption)}</figcaption>
          </figure>`
    )
    .join('');

  const reasons = c.reasons
    .map(
      (r, i) => `
          <li class="reason reveal" style="--d:${i}">
            <h3>${esc(r.title)}</h3>
            <p>${esc(r.body)}</p>
          </li>`
    )
    .join('');

  const steps = (c.process || [
    { title: 'Walk the job', body: 'We look at the work in person and photograph what we find before anything is quoted.' },
    { title: 'Written scope', body: 'You get the scope and the price in writing, with no pressure and no surprise line items.' },
    { title: 'Build and clean up', body: 'The crew does the work, walks it with you at the end, and leaves the property clean.' },
  ])
    .map(
      (s, i) => `
          <li class="step reveal" style="--d:${i}">
            <span class="step-n">${i + 1}</span>
            <h3>${esc(s.title)}</h3>
            <p>${esc(s.body)}</p>
          </li>`
    )
    .join('');

  const areas = (c.areas || []).map((a) => `<span>${esc(a)}</span>`).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<title>${esc(c.name)} — ${esc(c.trade)} in ${esc(c.city)}</title>
<meta name="description" content="${esc(c.intro.slice(0, 155))}" />
<meta property="og:title" content="${esc(c.name)} — ${esc(c.trade)} in ${esc(c.city)}" />
<meta property="og:description" content="${esc(c.intro.slice(0, 155))}" />
<meta property="og:image" content="img/${esc(c.hero.img)}" />
<meta name="theme-color" content="${esc(c.accent)}" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=Manrope:wght@400;500;600;700&display=swap" rel="stylesheet" />
<style>
  :root{
    --ink:#14120f;
    --paper:#fbf9f6;
    --card:#ffffff;
    --line:#e4ded5;
    --muted:#6d665d;
    --accent:${esc(c.accent)};
    --accent-2:${esc(c.accent2 || c.accent)};
    --max:1180px;
    --r:18px;
    --ease:cubic-bezier(.22,.68,.24,1);
  }
  *,*::before,*::after{box-sizing:border-box}
  html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
  body{
    margin:0;background:var(--paper);color:var(--ink);
    font:400 16px/1.62 Manrope,system-ui,-apple-system,"Segoe UI",sans-serif;
    -webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;
    overflow-x:hidden;
  }
  img{max-width:100%;display:block}
  a{color:inherit;text-decoration:none}
  h1,h2,h3{font-family:Fraunces,Georgia,serif;font-weight:500;letter-spacing:-.018em;line-height:1.06;margin:0}
  p{margin:0}
  .wrap{width:min(100% - 36px,var(--max));margin-inline:auto}
  .eyebrow{
    display:inline-flex;align-items:center;gap:.5em;
    font:600 12px/1 Manrope,sans-serif;letter-spacing:.16em;text-transform:uppercase;
    color:var(--accent);margin:0 0 18px;
  }
  .eyebrow::before{content:"";width:26px;height:1px;background:currentColor;opacity:.6}
  .lead{color:var(--muted);font-size:1.02rem;max-width:52ch}

  /* ---------- header ---------- */
  .hdr{position:fixed;inset:0 0 auto;z-index:60;transition:background .35s var(--ease),box-shadow .35s var(--ease),border-color .35s}
  .hdr::after{content:"";position:absolute;inset:auto 0 0;height:1px;background:transparent;transition:background .35s}
  .hdr.scrolled{background:rgba(251,249,246,.86);backdrop-filter:blur(14px) saturate(140%);box-shadow:0 1px 0 rgba(20,18,15,.07)}
  .hdr-in{display:flex;align-items:center;justify-content:space-between;gap:16px;height:64px}
  .brand{display:flex;align-items:center;gap:11px;min-width:0}
  .mark{
    width:38px;height:38px;flex:0 0 auto;border-radius:11px;background:var(--accent);color:#fff;
    display:grid;place-items:center;font:600 15px/1 Fraunces,serif;letter-spacing:.02em;
    box-shadow:0 6px 16px -8px rgba(20,18,15,.5);
  }
  .brand-t{display:flex;flex-direction:column;min-width:0}
  .brand-t strong{font:600 14.5px/1.2 Manrope,sans-serif;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .brand-t small{font-size:11px;line-height:1.4;color:var(--muted);letter-spacing:.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .nav{display:none;gap:26px;font:500 14px/1 Manrope,sans-serif}
  .nav a{position:relative;padding:6px 0;color:#3c372f}
  .nav a::after{content:"";position:absolute;left:0;right:0;bottom:0;height:1px;background:var(--accent);transform:scaleX(0);transform-origin:left;transition:transform .35s var(--ease)}
  .nav a:hover::after{transform:scaleX(1)}
  .btn{
    display:inline-flex;align-items:center;justify-content:center;gap:9px;
    padding:13px 20px;border-radius:999px;font:600 14px/1 Manrope,sans-serif;letter-spacing:.01em;
    border:1px solid transparent;transition:transform .3s var(--ease),background .3s,color .3s,box-shadow .3s;
    white-space:nowrap;
  }
  .btn:active{transform:translateY(1px)}
  .btn-call{background:var(--accent);color:#fff;box-shadow:0 10px 22px -14px rgba(20,18,15,.8)}
  .btn-call:hover{background:#000;box-shadow:0 14px 26px -14px rgba(20,18,15,.9)}
  .btn-call span{display:none}
  .btn-primary{background:var(--accent);color:#fff;padding:16px 24px;font-size:15px;box-shadow:0 14px 30px -18px rgba(20,18,15,.9)}
  .btn-primary:hover{background:#000;transform:translateY(-2px)}
  .btn-ghost{border-color:rgba(20,18,15,.22);color:var(--ink);padding:16px 22px;font-size:15px;background:transparent}
  .btn-ghost:hover{background:rgba(20,18,15,.05);border-color:rgba(20,18,15,.4)}

  /* ---------- hero ---------- */
  .hero{padding:96px 0 0}
  .hero-grid{display:grid;gap:28px}
  .hero h1{font-size:clamp(2.35rem,9.2vw,3.4rem);margin-bottom:18px}
  .hero h1 em{font-style:normal;color:var(--accent)}
  .cta{display:flex;flex-wrap:wrap;gap:10px;margin:26px 0 0}
  .cta .btn{flex:1 1 auto}
  .hero-media{position:relative;margin:6px 0 0}
  .hero-media img{width:100%;aspect-ratio:5/4;object-fit:cover;border-radius:var(--r);box-shadow:0 30px 60px -40px rgba(20,18,15,.75)}
  .statcard{
    position:absolute;left:14px;bottom:-22px;background:var(--card);border-radius:14px;
    padding:12px 16px;display:flex;align-items:center;gap:12px;
    box-shadow:0 18px 40px -24px rgba(20,18,15,.55);border:1px solid var(--line);
  }
  .statcard b{font:600 20px/1 Fraunces,serif;color:var(--accent)}
  .statcard span{font:500 12px/1.35 Manrope,sans-serif;color:var(--muted);max-width:14ch}

  /* ---------- trust band ---------- */
  .band{border-block:1px solid var(--line);margin-top:64px}
  .band-in{display:grid;grid-template-columns:1fr;gap:0}
  .stat{padding:18px 0;border-top:1px solid var(--line);display:flex;align-items:baseline;gap:12px}
  .stat:first-child{border-top:0}
  .stat strong{font:500 1.5rem/1 Fraunces,serif;color:var(--ink);white-space:nowrap}
  .stat span{font:500 13px/1.4 Manrope,sans-serif;color:var(--muted)}

  /* ---------- sections ---------- */
  section{scroll-margin-top:78px}
  .sec{padding:76px 0}
  .sec-head{display:grid;gap:14px;margin-bottom:38px}
  .sec-head h2{font-size:clamp(1.85rem,6.2vw,2.9rem)}
  .sec-head p{color:var(--muted);max-width:46ch}

  /* services */
  .svc-grid{display:grid;gap:1px;background:var(--line);border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
  .svc{background:var(--paper);padding:26px 22px 30px;position:relative;transition:background .35s var(--ease)}
  .svc:hover{background:var(--card)}
  .svc-n{font:600 11px/1 Manrope,sans-serif;letter-spacing:.14em;color:var(--accent);opacity:.85}
  .svc h3{font-size:1.35rem;margin:14px 0 10px}
  .svc p{color:var(--muted);font-size:.95rem}
  .svc-arrow{display:inline-block;margin-top:18px;color:var(--accent);transition:transform .35s var(--ease)}
  .svc:hover .svc-arrow{transform:translateX(6px)}

  /* work */
  .gallery{display:grid;gap:14px}
  .shot{margin:0;position:relative;overflow:hidden;border-radius:var(--r)}
  .shot img{width:100%;height:100%;object-fit:cover;aspect-ratio:4/3;transition:transform .9s var(--ease)}
  .shot:hover img{transform:scale(1.04)}
  .shot figcaption{
    position:absolute;left:12px;bottom:12px;background:rgba(251,249,246,.93);backdrop-filter:blur(6px);
    padding:7px 12px;border-radius:999px;font:600 11.5px/1 Manrope,sans-serif;letter-spacing:.02em;color:#3c372f;
  }

  /* why */
  .why-grid{display:grid;gap:30px}
  .why-media img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:var(--r)}
  .reasons{list-style:none;margin:0;padding:0}
  .reason{padding:22px 0;border-top:1px solid var(--line)}
  .reason:first-child{border-top:0;padding-top:0}
  .reason h3{font-size:1.22rem;margin-bottom:8px}
  .reason p{color:var(--muted);font-size:.95rem}

  /* process */
  .steps{list-style:none;margin:0;padding:0;display:grid;gap:1px;background:var(--line);border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
  .step{background:var(--paper);padding:26px 22px}
  .step-n{display:grid;place-items:center;width:32px;height:32px;border-radius:50%;border:1px solid var(--accent);color:var(--accent);font:600 13px/1 Manrope,sans-serif;margin-bottom:16px}
  .step h3{font-size:1.15rem;margin-bottom:8px}
  .step p{color:var(--muted);font-size:.94rem}

  /* contact */
  .contact{background:var(--ink);color:#f7f4ef;padding:70px 0}
  .contact .eyebrow{color:var(--accent-2)}
  .contact h2{font-size:clamp(2rem,7vw,3.1rem);color:#fff}
  .contact .lead{color:rgba(247,244,239,.68);margin-top:14px}
  .phone-big{display:inline-flex;align-items:center;gap:12px;margin-top:26px;font:500 clamp(1.5rem,5.6vw,2.3rem)/1 Fraunces,serif;color:#fff;border-bottom:1px solid rgba(255,255,255,.28);padding-bottom:8px;transition:border-color .3s,color .3s}
  .phone-big:hover{color:var(--accent-2);border-color:var(--accent-2)}
  .contact-meta{display:grid;gap:16px;margin-top:34px;font-size:.94rem;color:rgba(247,244,239,.72)}
  .contact-meta strong{display:block;color:#fff;font:600 12px/1 Manrope,sans-serif;letter-spacing:.14em;text-transform:uppercase;margin-bottom:7px}
  .areas{display:flex;flex-wrap:wrap;gap:7px;margin-top:8px}
  .areas span{border:1px solid rgba(255,255,255,.18);border-radius:999px;padding:5px 11px;font-size:12px}

  /* footer */
  .ftr{padding:34px 0 100px;font-size:12.5px;color:var(--muted)}
  .ftr-in{display:flex;flex-wrap:wrap;gap:10px 24px;justify-content:space-between;align-items:center}
  .ftr a{color:var(--ink)}
  .note{font-size:11.5px;color:#8a8279;line-height:1.5;margin-top:10px;max-width:60ch}

  /* mobile call bar */
  .callbar{
    position:fixed;inset:auto 0 0;z-index:70;display:flex;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));
    background:rgba(251,249,246,.94);backdrop-filter:blur(14px);border-top:1px solid var(--line);
  }
  .callbar .btn{flex:1}

  /* motion */
  .reveal{opacity:0;transform:translateY(16px);transition:opacity .8s var(--ease),transform .8s var(--ease);transition-delay:calc(var(--d,0) * 70ms)}
  .reveal.in{opacity:1;transform:none}
  @media (prefers-reduced-motion:reduce){
    html{scroll-behavior:auto}
    .reveal{opacity:1;transform:none;transition:none}
    .shot img,.svc-arrow,.btn{transition:none}
  }

  /* ---------- tablet ---------- */
  @media (min-width:640px){
    .wrap{width:min(100% - 56px,var(--max))}
    .hero{padding-top:110px}
    .cta .btn{flex:0 0 auto}
    .band-in{grid-template-columns:repeat(3,1fr)}
    .stat{border-top:0;border-left:1px solid var(--line);padding:22px 24px;flex-direction:column;align-items:flex-start;gap:6px}
    .stat:first-child{border-left:0;padding-left:0}
    .svc-grid{grid-template-columns:repeat(3,1fr)}
    .gallery{grid-template-columns:1fr 1fr}
    .shot-1{grid-column:1/-1}
    .shot-1 img{aspect-ratio:16/9}
    .steps{grid-template-columns:repeat(3,1fr)}
    .contact-meta{grid-template-columns:1fr 1fr;gap:24px}
    .btn-call span{display:inline}
    .ftr{padding-bottom:34px}
    .callbar{display:none}
  }

  /* ---------- desktop ---------- */
  @media (min-width:960px){
    .hdr-in{height:76px}
    .nav{display:flex}
    .hero{padding-top:132px}
    .hero-grid{grid-template-columns:1.02fr .98fr;gap:56px;align-items:center}
    .hero h1{font-size:clamp(3rem,4.6vw,4.15rem)}
    .hero-media{margin:0}
    .hero-media img{aspect-ratio:4/5}
    .statcard{left:-26px;bottom:26px;padding:16px 20px}
    .sec{padding:104px 0}
    .sec-head{grid-template-columns:1fr auto;align-items:end;gap:40px}
    .svc{padding:34px 30px 38px}
    .svc h3{font-size:1.5rem}
    .gallery{grid-template-columns:1.25fr 1fr;grid-template-rows:1fr 1fr;gap:16px}
    .shot-1{grid-row:1/3;grid-column:1}
    .shot-1 img{aspect-ratio:auto;height:100%}
    .shot-2 img,.shot-3 img{aspect-ratio:16/10}
    .why-grid{grid-template-columns:.92fr 1.08fr;gap:64px;align-items:start}
    .why-media{position:sticky;top:104px}
    .why-media img{aspect-ratio:3/4}
    .reason{padding:26px 0}
    .contact{padding:96px 0}
    .contact-grid{display:grid;grid-template-columns:1.1fr .9fr;gap:64px;align-items:end}
  }
</style>
</head>
<body>

<header class="hdr" id="top">
  <div class="wrap hdr-in">
    <a class="brand" href="#top" aria-label="${esc(c.name)}">
      <span class="mark" aria-hidden="true">${esc(mark)}</span>
      <span class="brand-t"><strong>${esc(c.name)}</strong><small>${esc(c.trade)} &middot; ${esc(c.city)}</small></span>
    </a>
    <nav class="nav" aria-label="Sections">${nav}</nav>
    <a class="btn btn-call" href="tel:${esc(tel)}">${phoneIcon}<span>${esc(c.phone)}</span></a>
  </div>
</header>

<main>
  <section class="hero">
    <div class="wrap hero-grid">
      <div class="hero-copy">
        <p class="eyebrow">${esc(c.trade)} &middot; ${esc(c.city)}</p>
        <h1>${c.headlineHtml || esc(c.headline)}</h1>
        <p class="lead">${esc(c.intro)}</p>
        <div class="cta">
          <a class="btn btn-primary" href="tel:${esc(tel)}">${phoneIcon} Call ${esc(c.phone)}</a>
          <a class="btn btn-ghost" href="#contact">Get a free estimate</a>
        </div>
      </div>
      <figure class="hero-media">
        <img src="img/${esc(c.hero.img)}" alt="${esc(c.hero.alt)}" fetchpriority="high" decoding="async" />
        ${c.hero.badge ? `<figcaption class="statcard"><b>${esc(c.hero.badge.value)}</b><span>${esc(c.hero.badge.label)}</span></figcaption>` : ''}
      </figure>
    </div>
    ${c.stats && c.stats.length ? `<div class="band">
      <div class="wrap band-in">${stats}
      </div>
    </div>` : ''}
  </section>

  <section class="sec" id="services">
    <div class="wrap">
      <div class="sec-head reveal">
        <div>
          <p class="eyebrow">What we do</p>
          <h2>${esc(c.servicesHeading || 'Services')}</h2>
        </div>
        <p>${esc(c.servicesNote || '')}</p>
      </div>
      <div class="svc-grid">${services}
      </div>
    </div>
  </section>

  <section class="sec" id="work" style="padding-top:0">
    <div class="wrap">
      <div class="sec-head reveal">
        <div>
          <p class="eyebrow">Recent work</p>
          <h2>${esc(c.workHeading || 'Work around ' + c.city)}</h2>
        </div>
        <p>${esc(c.workNote || '')}</p>
      </div>
      <div class="gallery">${work}
      </div>
    </div>
  </section>

  <section class="sec" id="why" style="background:var(--card);border-block:1px solid var(--line)">
    <div class="wrap why-grid">
      <div class="why-media reveal">
        <img src="img/${esc(c.story.img)}" alt="${esc(c.story.alt)}" loading="lazy" decoding="async" />
      </div>
      <div>
        <p class="eyebrow reveal">Why homeowners call us</p>
        <h2 class="reveal" style="font-size:clamp(1.85rem,5.6vw,2.7rem);margin-bottom:26px">${esc(c.whyHeading || 'Why ' + c.name)}</h2>
        <ul class="reasons">${reasons}
        </ul>
      </div>
    </div>
  </section>

  <section class="sec" id="process">
    <div class="wrap">
      <div class="sec-head reveal">
        <div>
          <p class="eyebrow">How it works</p>
          <h2>${esc(c.processHeading || 'What working with us looks like')}</h2>
        </div>
        <p>${esc(c.processNote || '')}</p>
      </div>
      <ol class="steps">${steps}
      </ol>
    </div>
  </section>

  <section class="contact" id="contact">
    <div class="wrap contact-grid">
      <div>
        <p class="eyebrow">Free estimate</p>
        <h2>${esc(c.contactHeading || 'Talk to ' + c.name)}</h2>
        <p class="lead">${esc(c.contactNote || '')}</p>
        <a class="phone-big" href="tel:${esc(tel)}">${phoneIcon} ${esc(c.phone)}</a>
      </div>
      <div class="contact-meta">
        <div>
          <strong>Service area</strong>
          <div class="areas">${areas}</div>
        </div>
        ${c.address ? `<div><strong>Shop</strong>${esc(c.address)}</div>` : ''}
        ${c.hours ? `<div><strong>Hours</strong>${esc(c.hours)}</div>` : ''}
      </div>
    </div>
  </section>
</main>

<footer class="ftr">
  <div class="wrap">
    <div class="ftr-in">
      <span>&copy; ${new Date().getFullYear()} ${esc(c.name)} &middot; ${esc(c.city)}</span>
      <span><a href="tel:${esc(tel)}">${esc(c.phone)}</a></span>
    </div>
    <p class="note">Preview page prepared for ${esc(c.name)}. Text and photographs are from ${esc(c.source)}.</p>
  </div>
</footer>

<div class="callbar">
  <a class="btn btn-primary" href="tel:${esc(tel)}">${phoneIcon} Call ${esc(c.phone)}</a>
  <a class="btn btn-ghost" href="#contact" style="background:#fff">Estimate</a>
</div>

<script>
  (function(){
    var hdr = document.querySelector('.hdr');
    var onScroll = function(){ hdr.classList.toggle('scrolled', window.scrollY > 20); };
    onScroll(); window.addEventListener('scroll', onScroll, { passive: true });

    var items = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      items.forEach(function(el){ el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function(entries){
      entries.forEach(function(e){
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    items.forEach(function(el){ io.observe(el); });
  })();
</script>
</body>
</html>
`;
}
