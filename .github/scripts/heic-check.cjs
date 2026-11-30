// Checks the Love Me Like This headshot upload rules on two local copies of
// the site (main = before, this branch = after). Read-only: the live casting
// call is read, its "open" flags are switched on in the browser only, and
// every submission is blocked, so nothing is saved.
const { chromium, webkit, devices } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || 'shots';
fs.mkdirSync(OUT, { recursive: true });
const sites = { before: 'http://127.0.0.1:8001', after: 'http://127.0.0.1:8002' };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const cases = [
  { name: 'iphone-photo.HEIC', mimeType: 'image/heic' },
  { name: 'windows-photo.heic', mimeType: '' },
  { name: 'headshot.jpg', mimeType: '' },
  { name: 'headshot.png', mimeType: 'image/png' },
  { name: 'headshot.webp', mimeType: 'image/webp' },
];
let fail = 0;
async function page(browserType, opts, base) {
  const b = await browserType.launch();
  const ctx = await b.newContext(opts);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date('2026-11-30T15:05:00Z'));
  await p.route('**/*', async (route) => {
    const req = route.request();
    if (req.url().includes('/rest/v1/rpc/casting_public_call')) {
      const res = await route.fetch(); const call = await res.json();
      if (call && call.found) { call.open = true; call.early_access = false; call.access_opens_at = null; (call.roles || []).forEach((r) => { r.open = true; }); }
      return route.fulfill({ response: res, json: call });
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.abort();
    return route.continue();
  });
  await p.goto(`${base}/casting/`, { waitUntil: 'networkidle' });
  await p.waitForSelector('#love-me-like-this-subscribe form', { state: 'attached', timeout: 20000 });
  await p.evaluate(() => { window.openModal('love-me-like-this'); });
  await p.click('#modal-love-me-like-this .modal-tab:nth-child(2)');
  return { b, p };
}
async function fill(p) {
  const f = '#love-me-like-this-subscribe form';
  await p.selectOption(`${f} select[name="role_id"]`, { index: 1 });
  await p.fill(`${f} [name="full_name"]`, 'TEST Upload Check');
  await p.fill(`${f} [name="email"]`, 'upload-check@example.com');
  await p.fill(`${f} [name="age"]`, '22');
  await p.fill(`${f} [name="location"]`, 'Dallas, TX');
  await p.fill(`${f} [name="about"]`, 'TEST, never submitted');
}
(async () => {
  for (const [when, base] of Object.entries(sites)) {
    for (const [label, bt, opts] of [['desktop', chromium, { viewport: { width: 1440, height: 900 } }], ['iphone-webkit', webkit, { ...devices['iPhone 13'] }]]) {
      const { b, p } = await page(bt, opts, base);
      const accept = await p.getAttribute('#love-me-like-this-subscribe [name="headshot"]', 'accept');
      console.log(`${when} ${label}: headshot accepts "${accept}"`);
      await fill(p);
      for (const c of cases) {
        await p.setInputFiles('#love-me-like-this-subscribe [name="headshot"]', { name: c.name, mimeType: c.mimeType, buffer: png });
        await p.click('#love-me-like-this-subscribe .form-submit-btn');
        await p.waitForTimeout(700);
        const err = (await p.textContent('#love-me-like-this-subscribe .casting-error')) || '';
        const blockedAtCheck = /HEIC|not an accepted|larger than/.test(err);
        console.log(`${when} ${label}: ${c.name} (type "${c.mimeType}") -> ${blockedAtCheck ? 'refused: ' + err : 'passed the file check (submission blocked by the test)'}`);
        if (when === 'after') {
          const heic = /\.heic$/i.test(c.name);
          if (heic !== blockedAtCheck || (heic && !/HEIC format/.test(err))) { fail++; console.log('  ^ UNEXPECTED'); }
        }
        if (c.name === 'windows-photo.heic' && label === 'desktop') {
          await p.locator('#love-me-like-this-subscribe .casting-error').scrollIntoViewIfNeeded();
          await p.screenshot({ path: `${OUT}/${when}-heic-message-desktop.png` });
        }
        // Reset the form state for the next case.
        await p.evaluate(() => { const b = document.querySelector('#love-me-like-this-subscribe .form-submit-btn'); b.disabled = false; });
      }
      await p.locator('#love-me-like-this-subscribe [name="headshot"]').scrollIntoViewIfNeeded();
      await p.screenshot({ path: `${OUT}/${when}-headshot-field-${label}.png` });
      await b.close();
    }
  }
  console.log(fail ? `FAILURES: ${fail}` : 'FAILURES: 0');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
