import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFacts, briefFromFacts, visibleText, decodeEntities } from '../services/site-intake/extract.js';

// A page shaped like a real small-business site: structured data, a tel link, an address, a menu list
// and photos. This is the "read everything the old site states" case.
const rich = `<!doctype html><html lang="ar-EG" dir="rtl"><head>
<title>محمصة النيل | قهوة مختصة في المعادي</title>
<meta name="description" content="محمصة قهوة مختصة في المعادي، تحميص أسبوعي وطحن عند الطلب.">
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"CafeOrCoffeeShop","name":"محمصة النيل",
 "telephone":"+20 100 123 4567","address":{"@type":"PostalAddress","streetAddress":"١٢ شارع ٩","addressLocality":"المعادي","addressCountry":"EG"},
 "openingHoursSpecification":[{"@type":"OpeningHoursSpecification","dayOfWeek":["Monday","Tuesday"],"opens":"09:00","closes":"22:00"}],
 "hasMenu":{"@type":"Menu","hasMenuSection":[{"@type":"MenuSection","name":"إسبريسو"},{"@type":"MenuSection","name":"V60"}]},
 "logo":"/logo.png"}
</script></head><body>
<h1>محمصة النيل</h1>
<p>بن محمّص على دفعات صغيرة. للتواصل: <a href="tel:+201001234567">اتصل</a> أو <a href="mailto:hi@nile.example">راسلنا</a></p>
<address>١٢ شارع ٩، المعادي، القاهرة</address>
<img src="/photos/roastery.jpg" alt="محمصة القهوة">
<img src="https://cdn.example.com/beans.jpg" alt="حبوب البن">
<a href="https://instagram.com/nile">انستغرام</a>
</body></html>`;

// A one-page site with almost nothing on it. The factory must say so, not fill the gaps with copy.
const thin = `<!doctype html><html><head><title>Al Noor Carpentry</title></head>
<body><h1>Al Noor Carpentry</h1><p>We make furniture.</p></body></html>`;

test('reads a real business page: name, phone, address, hours, services, images', () => {
  const intake = extractFacts(rich, 'https://nile.example/');
  const { facts } = intake;
  assert.equal(facts.name.value, 'محمصة النيل');
  assert.equal(facts.name.source, 'JSON-LD CafeOrCoffeeShop');
  assert.equal(facts.language.value, 'ar');
  assert.ok(facts.phones.value.some((p) => p.replace(/\D/g, '').endsWith('201001234567')), JSON.stringify(facts.phones.value));
  assert.match(facts.address.value, /المعادي/);
  assert.match(facts.hours.value.join(' '), /09:00/);
  assert.deepEqual(facts.services.value, ['إسبريسو', 'V60']);
  assert.equal(facts.images.value.length, 2);
  assert.equal(facts.images.value[0].src, 'https://nile.example/photos/roastery.jpg');
  assert.equal(facts.images.value[0].alt, 'محمصة القهوة');
  assert.equal(facts.logo.value, 'https://nile.example/logo.png');
  assert.deepEqual(facts.emails.value, ['hi@nile.example']);
  assert.deepEqual(intake.gaps, []);
});

test('a thin page produces gaps instead of invented facts', () => {
  const intake = extractFacts(thin, 'https://alnoor.example/');
  assert.equal(intake.facts.name.value, 'Al Noor Carpentry');
  assert.equal(intake.facts.phones, undefined);
  assert.equal(intake.facts.address, undefined);
  assert.equal(intake.facts.hours, undefined);
  assert.equal(intake.facts.services, undefined);
  assert.deepEqual(intake.gaps, ['tagline', 'phones', 'address', 'hours', 'services']);
  assert.equal(intake.hasStructuredData, false);
});

test('the brief carries only what the page said, and names what a human must confirm', () => {
  const richBrief = briefFromFacts(extractFacts(rich, 'https://nile.example/'));
  assert.equal(richBrief.name, 'محمصة النيل');
  assert.equal(richBrief.contentPack.contact.phones.length, 1);
  assert.equal(richBrief.contentPack.highlights.items[0].title, 'إسبريسو');
  assert.deepEqual(richBrief.constraints.languages, ['ar']);
  assert.equal(richBrief.contentPack.sourceSite, 'https://nile.example/');
  assert.match(richBrief.contentPack.readFrom.name, /JSON-LD/);

  const thinBrief = briefFromFacts(extractFacts(thin, 'https://alnoor.example/'));
  assert.deepEqual(thinBrief.pages, ['index', 'menu', 'story', 'visit']);
  assert.deepEqual(thinBrief.contentPack.contact.phones, []);
  assert.equal(thinBrief.contentPack.contact.address, '');
  assert.equal(thinBrief.business, '');
  assert.equal(thinBrief.contentPack.highlights.items.length, 0);
});

test('the pack shape carries only read facts, and leaves the logo out of the photo set', () => {
  const brief = briefFromFacts(extractFacts(rich, 'https://nile.example/'));
  const pack = brief.contentPack;
  assert.deepEqual(pack.specs.map((row) => row.label), ['هاتف', 'العنوان', 'ساعات العمل', 'البريد']);
  assert.equal(pack.specs[0].value, '+20 100 123 4567');
  assert.equal(pack.hero.cta.label, 'تواصل معنا');
  assert.equal(pack.photos.length, 2);
  assert.ok(pack.photos.every((photo) => !/logo/i.test(photo.src)));
  assert.ok(pack.photos.every((photo) => photo.fromOldSite === true));
  assert.equal(pack.hero.lede, 'محمصة قهوة مختصة في المعادي، تحميص أسبوعي وطحن عند الطلب.');
});

test('a broken JSON-LD block is ignored, not trusted or crashed on', () => {
  const broken = `<html><head><script type="application/ld+json">{not json</script></head>
<body><h1>بيتزا النخيل</h1><a href="tel:0223456789">اتصل</a></body></html>`;
  const intake = extractFacts(broken, 'https://pizza.example/');
  assert.equal(intake.facts.name.value, 'بيتزا النخيل');
  assert.equal(intake.facts.name.source, 'h1');
  assert.ok(intake.facts.phones.value[0].includes('0223456789'));
});

test('text helpers strip markup and decode entities', () => {
  assert.equal(visibleText('<p>a &amp; b</p><script>x=1</script>'), 'a & b');
  assert.equal(decodeEntities('&lt;b&gt; &#39;q&#39;'), "<b> 'q'");
});
