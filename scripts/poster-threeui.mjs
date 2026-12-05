// Renders the vendored ThreeUI component once to a still frame. The page shows this frame until a
// visitor asks for the live component, and instead of it when they prefer reduced motion.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'docs/corpus/vendor/threeui/liquid-metal-button.html');
const out = join(root, 'docs/corpus/vendor/threeui/poster.jpg');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`file://${src}`);
await page.waitForTimeout(2200);
await page.screenshot({ path: out, type: 'jpeg', quality: 82 });
await browser.close();
console.log(JSON.stringify({ ok: true, out }));
