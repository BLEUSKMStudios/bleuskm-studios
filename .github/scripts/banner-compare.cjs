// Before/after screenshots for moving the crew banner from /casting to /contact.
// Serves two local copies of the site (main and this branch). Read-only:
// every non-GET request is blocked, so no form can submit.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || 'shots';
fs.mkdirSync(OUT, { recursive: true });
const sites = { before: 'http://127.0.0.1:8001', after: 'http://127.0.0.1:8002' };
(async () => {
  for (const [dev, opts] of [['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }], ['mobile', { ...devices['iPhone 13'] }]]) {
    const browser = await chromium.launch();
    for (const [when, base] of Object.entries(sites)) {
      for (const page of ['casting', 'contact']) {
        const ctx = await browser.newContext(opts);
        const p = await ctx.newPage();
        await p.route('**/*', (r) => (['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.continue() : r.abort()));
        await p.goto(`${base}/${page}/`, { waitUntil: 'networkidle' }).catch(() => {});
        await p.waitForTimeout(800);
        await p.screenshot({ path: `${OUT}/${page}-${when}-${dev}.png` });
        const n = await p.locator('text=Collaborate With BLEUSKM Studios').count();
        console.log(`${page} ${when} ${dev}: crew banner ${n ? 'present' : 'absent'}`);
        await ctx.close();
      }
    }
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
