// Read-only live check of The Final Hand pages (credits, gallery lightbox, poster).
// Every non-GET request is blocked, so nothing is submitted.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT; fs.mkdirSync(OUT, { recursive: true });
const sites = JSON.parse(process.env.SITES);

const results = {};
(async () => {
  const browser = await chromium.launch();
  for (const [dev, opts] of [['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }], ['mobile', { ...devices['iPhone 13'] }]]) {
    for (const [when, base] of Object.entries(sites)) {
      const ctx = await browser.newContext(opts);
      const p = await ctx.newPage();
      await p.route('**/*', (r) => (['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.continue() : r.abort()));
      const key = `${when}-${dev}`; const R = results[key] = { lightbox: [] };
      // /films
      await p.goto(`${base}/films`, { waitUntil: 'networkidle' }).catch(() => {});
      await p.waitForTimeout(600);
      const poster = p.locator('.film-poster-img').first();
      await poster.scrollIntoViewIfNeeded();
      R.filmsPoster = await poster.evaluate((i) => ({ src: i.currentSrc, w: i.naturalWidth, h: i.naturalHeight, ok: i.complete && i.naturalWidth > 0, box: [i.clientWidth, i.clientHeight] }));
      await p.locator('.film-feature').first().screenshot({ path: `${OUT}/films-${key}.png` });
      // /my-productions
      await p.goto(`${base}/my-productions`, { waitUntil: 'networkidle' }).catch(() => {});
      R.myProd = await p.$$eval('img[alt="The Final Hand"]', (a) => a.map((i) => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 })));
      // film page
      await p.goto(`${base}/films/the-final-hand`, { waitUntil: 'networkidle' }).catch(() => {});
      await p.waitForTimeout(600);
      const text = await p.evaluate(() => document.documentElement.outerHTML);
      R.text = { honingsfield: (text.match(/Honingsfield/g) || []).length, honigsfeld: (text.match(/Honigsfeld/g) || []).length, fabiola: /Fabiola/.test(text), toby: /Toby/.test(text), day1: await p.locator('.gallery-day-label').count() };
      R.producers = await p.$$eval('.credits-dept', (ds) => ds.filter((d) => /Produced by/.test(d.textContent)).map((d) => d.innerText.replace(/\s+/g, ' ')));
      R.post = await p.$$eval('.credits-dept', (ds) => ds.filter((d) => /Post Production/.test(d.textContent)).map((d) => d.innerText.replace(/\s+/g, ' ')));
      await p.locator('#behind').scrollIntoViewIfNeeded();
      // force lazy images
      await p.evaluate(async () => { for (const i of document.querySelectorAll('#behind img')) { i.loading = 'eager'; } await new Promise((r) => setTimeout(r, 1500)); });
      await p.locator('#behind').screenshot({ path: `${OUT}/gallery-${key}.png` });
      await p.locator('#credits').screenshot({ path: `${OUT}/credits-${key}.png` });
      await p.locator('#cast').screenshot({ path: `${OUT}/cast-${key}.png` });
      const n = await p.locator('.gal-item').count();
      for (let i = 0; i < n; i++) {
        const item = p.locator('.gal-item').nth(i);
        await item.scrollIntoViewIfNeeded();
        const thumb = await item.locator('img').evaluate((i) => i.src);
        await item.click();
        await p.waitForTimeout(500);
        const open = await p.locator('#lightbox.open').count();
        const lb = await p.locator('#lightboxImg').evaluate((i) => i.src);
        const shown = open ? await p.locator('#lightboxImg').evaluate((i) => i.complete && i.naturalWidth > 0) : false;
        const tn = thumb.split('/').pop(), ln = lb.split('/').pop();
        R.lightbox.push({ i: i + 1, thumb: tn, opened: !!open, lightbox: open ? ln : '(did not open)', match: !!open && tn === ln && shown });
        if (open) {
          await p.screenshot({ path: `${OUT}/lb-${key}-${String(i + 1).padStart(2, '0')}.png` });
          // close via button
          await p.locator('.lightbox-close').click({ force: true }).catch(() => {});
          await p.waitForTimeout(200);
          if (await p.locator('#lightbox.open').count()) await p.keyboard.press('Escape');
        } else {
          await p.screenshot({ path: `${OUT}/lb-${key}-${String(i + 1).padStart(2, '0')}.png` });
        }
      }
      // arrows test: open first, press next through all
      if (when === 'after') {
        await p.locator('.gal-item').first().click(); await p.waitForTimeout(300);
        const seq = [];
        for (let i = 0; i < n; i++) { seq.push((await p.locator('#lightboxImg').evaluate((x) => x.src)).split('/').pop()); await p.evaluate(() => lbNav(1)); await p.waitForTimeout(100); }
        R.navSeq = seq;
        const btn = await p.locator('.lb-btn').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), innerWidth]; }));
        R.navButtons = btn;
        await p.keyboard.press('Escape');
      }
      await p.screenshot({ path: `${OUT}/top-${key}.png` }).catch(()=>{});
      await ctx.close();
    }
  }
  await browser.close();
  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 1));
  console.log(JSON.stringify(results, (k, v) => (k === 'lightbox' ? v.map((x) => `${x.i}:${x.thumb}->${x.lightbox}${x.match ? ' OK' : ' WRONG'}`) : v), 1));
})().catch((e) => { console.error(e); process.exit(1); });
