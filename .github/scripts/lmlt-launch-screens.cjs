// Screenshots of the live Love Me Like This casting popup as it will look after
// the 9 AM CT public opening. Read-only: the browser clock is set to 9:05 AM CT
// on Nov 30, the live casting call is fetched as usual and only its "open"
// flags are switched on in the browser; every submission is blocked.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const SITE = process.env.SITE || 'https://www.bleuskm.com';
const OUT = process.env.OUT || 'shots';
const AT = new Date('2026-11-30T15:05:00Z');
fs.mkdirSync(OUT, { recursive: true });
const summary = {};

async function prep(page) {
  await page.clock.setFixedTime(AT);
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.includes('/rest/v1/rpc/casting_public_call')) {
      const res = await route.fetch();
      const call = await res.json();
      if (call && call.found) {
        call.open = true; call.early_access = false; call.access_opens_at = null;
        (call.roles || []).forEach((r) => { r.open = true; });
        // Preview of proposed wording only (the live text is not changed).
        if (process.env.PREVIEW_INSTRUCTIONS && call.slug === 'love-me-like-this') call.instructions = process.env.PREVIEW_INSTRUCTIONS;
        const slug = JSON.parse(req.postData() || '{}').p_slug;
        summary[slug] = { roles: (call.roles || []).map((r) => r.name), deadline: call.deadline, opens_at: call.opens_at };
      }
      return route.fulfill({ response: res, json: call });
    }
    if (req.method() !== 'GET' && req.method() !== 'HEAD' && req.method() !== 'OPTIONS') return route.abort();
    return route.continue();
  });
}

async function full(page, file) {
  // Let the open popup grow to its full height so one image shows everything.
  await page.addStyleTag({ content: '.modal-overlay{position:absolute!important;align-items:flex-start!important;overflow:visible!important;min-height:100%}.modal-box{max-height:none!important;overflow:visible!important;transform:none!important}' });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${file}`, fullPage: true });
  await page.evaluate(() => document.querySelectorAll('style').forEach((s) => { if (s.textContent.startsWith('.modal-overlay{position:absolute')) s.remove(); }));
}

async function listOptions(page, paneSel, file) {
  await page.evaluate((sel) => {
    const s = document.querySelector(sel + ' select[name="role"], ' + sel + ' select[name="role_id"]');
    if (s) { s.size = s.options.length; s.style.height = 'auto'; s.scrollIntoView({ block: 'center' }); }
  }, paneSel);
  await page.waitForTimeout(300);
  const el = await page.$(paneSel + ' select[name="role"], ' + paneSel + ' select[name="role_id"]');
  const box = el && await el.evaluateHandle((s) => s.closest('.form-field') || s.parentElement);
  if (box) await box.asElement().screenshot({ path: `${OUT}/${file}` });
}

async function run(label, ctxOpts) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  await prep(page);
  await page.goto(`${SITE}/casting/`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => /Now Casting/.test(document.querySelector('#modal-love-me-like-this .cast-status-badge')?.textContent || ''), null, { timeout: 20000 });
  await page.screenshot({ path: `${OUT}/01-${label}-casting-page.png` });
  await page.evaluate(() => window.openModal('love-me-like-this'));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/02-${label}-popup-film-details.png` });
  await full(page, `03-${label}-film-details-all-roles.png`);
  await page.click('#modal-love-me-like-this .modal-tab:nth-child(2)');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/04-${label}-apply-now.png` });
  await full(page, `05-${label}-apply-now-full-form.png`);
  await listOptions(page, '#love-me-like-this-subscribe', `06-${label}-five-cast-roles.png`);
  const crewTab = page.locator('#modal-love-me-like-this .modal-tab', { hasText: 'Join the Crew' });
  await crewTab.waitFor({ timeout: 15000 });
  await page.evaluate(() => document.querySelector('#modal-love-me-like-this .modal-box').scrollTop = 0);
  await crewTab.click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/07-${label}-join-the-crew.png` });
  await full(page, `08-${label}-join-the-crew-full-form.png`);
  await listOptions(page, '#love-me-like-this-crew', `09-${label}-six-crew-positions.png`);
  await browser.close();
}

(async () => {
  await run('desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await run('mobile', { ...devices['iPhone 13'] });
  console.log(JSON.stringify(summary, null, 1));
  console.log(fs.readdirSync(OUT).join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
