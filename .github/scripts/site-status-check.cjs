// Read-only screenshots of casting/production status labels. Non-GET requests are blocked.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT; fs.mkdirSync(OUT, { recursive: true });
const sites = JSON.parse(process.env.SITES);
const R = {};
(async () => {
  const browser = await chromium.launch();
  for (const [dev, opts] of [['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }], ['mobile', { ...devices['iPhone 13'] }]]) {
    for (const [when, base] of Object.entries(sites)) {
      const key = `${when}-${dev}`; const r = R[key] = {};
      const ctx = await browser.newContext(opts);
      const p = await ctx.newPage();
      await p.route('**/*', (rt) => (['GET', 'HEAD', 'OPTIONS'].includes(rt.request().method()) ? rt.continue() : rt.abort()));
      const go = async (u) => { await p.goto(base + u, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {}); await p.waitForTimeout(800); };
      // casting
      await go('/casting');
      r.castingFinalHandCard = await p.locator('.film-cast-card', { hasText: 'The Final Hand' }).count();
      const nl = p.locator('.newsletter-section').first();
      await nl.scrollIntoViewIfNeeded(); await p.waitForTimeout(400);
      await nl.screenshot({ path: `${OUT}/casting-newsletter-${key}.png` });
      // productions tabs
      await go('/my-productions');
      for (const tab of ['all', 'casting', 'casting-closed', 'preproduction']) {
        await p.evaluate((t) => showSection(t), tab); await p.waitForTimeout(900);
        const sec = p.locator('#section-' + tab);
        r['prod-' + tab] = await sec.locator('.project-card').evaluateAll((cs) => cs.map((c) => ({ name: (c.querySelector('.project-name') || {}).textContent, badge: ((c.querySelector('.preprod-badge,.casting-now-badge,.soon-badge') || {}).textContent || '').trim(), label: (c.querySelector('.project-year') || {}).textContent, btn: ((c.querySelector('.card-action-btn') || {}).textContent || '').trim() })).slice(0, 3));
        await p.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; });
        await sec.evaluate((el) => el.querySelectorAll('img').forEach((i) => { i.loading = 'eager'; }));
        await p.waitForTimeout(800);
        const box = await sec.boundingBox();
        await sec.screenshot({ path: `${OUT}/prod-${tab}-${key}.png`, clip: undefined }).catch(() => {});
      }
      // home
      await go('/');
      const card = p.locator('a.project-card[href="/love-me-like-this"]').first();
      r.home = await card.evaluate((c) => ({ badge: c.querySelector('.casting-now-badge')?.textContent, label: c.querySelector('.project-year')?.textContent })).catch(() => null);
      await card.scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(500);
      await card.evaluate((c) => { const rail = c.closest('[id],section') || c.parentElement; c.scrollIntoView({ block: 'center', inline: 'center' }); });
      await p.waitForTimeout(500);
      await p.screenshot({ path: `${OUT}/home-${key}.png` });
      // lmlt page
      await go('/love-me-like-this');
      r.lmlt = await p.evaluate(() => ({ hero: document.querySelector('.poster-status')?.textContent, status: [...document.querySelectorAll('.meta-cell')].find((c) => /Status/.test(c.textContent))?.querySelector('.meta-value')?.textContent }));
      await p.screenshot({ path: `${OUT}/lmlt-hero-${key}.png` });
      await p.locator('.poster-meta-grid').scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
      await p.screenshot({ path: `${OUT}/lmlt-meta-${key}.png` });
      // productions "Apply Now" opens LMLT casting modal
      await go('/my-productions');
      await p.evaluate(() => showSection('casting')); await p.waitForTimeout(500);
      const btn = p.locator('#section-casting .card-action-btn').first();
      if (await btn.count()) {
        await Promise.all([p.waitForURL('**/casting**', { timeout: 20000 }).catch(() => {}), btn.click()]);
        await p.waitForTimeout(2500);
        r.applyOpensModal = await p.locator('#modal-love-me-like-this').evaluate((m) => getComputedStyle(m).display !== 'none' && (m.classList.contains('open') || m.classList.contains('active') || getComputedStyle(m).display === 'flex'));
        await p.screenshot({ path: `${OUT}/apply-${key}.png` });
      }
      await ctx.close();
    }
  }
  await browser.close();
  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(R, null, 1));
  console.log(JSON.stringify(R, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
