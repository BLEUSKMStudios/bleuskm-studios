// Before/after screenshots of the Love Me Like This film page from two local
// copies of the site (main on 8001, this branch on 8002). Nothing is deployed.
const { chromium, devices } = require('playwright');
const OUT = process.env.OUT || 'shots';
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  const browser = await chromium.launch();
  for (const [label, port] of [['before', 8001], ['after', 8002]]) {
    for (const [dev, opts] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['mobile', devices['iPhone 13']]]) {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      await page.route(/^https?:\/\/(?!localhost)/, (r) => (r.request().resourceType() === 'document' ? r.abort() : r.continue()));
      await page.goto(`http://localhost:${port}/love-me-like-this/`, { waitUntil: 'networkidle' }).catch(() => {});
      await page.waitForTimeout(1500);
      const t = await page.locator('.poster-year').first().textContent().catch(() => '?');
      console.log(`${label} ${dev}: tagline = ${t}`);
      await page.screenshot({ path: `${OUT}/${label}-${dev}.png` });
      await ctx.close();
    }
  }
  await browser.close();
})();
