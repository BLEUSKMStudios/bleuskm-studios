// Before/after check for the dark dropdown fix in the casting popup forms.
// Read-only: every non-GET request is blocked except the casting-call read
// (casting_public_call), so nothing is ever submitted.
const { chromium, webkit, devices } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || 'shots';
const SITES = JSON.parse(process.env.SITES);
const checks = {};
fs.mkdirSync(OUT, { recursive: true });

const RUNS = [
  { name: 'iphone', engine: 'webkit', ctx: { ...devices['iPhone 13'] } },
  { name: 'chrome-390', engine: 'chromium', ctx: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  { name: 'desktop-1440', engine: 'chromium', ctx: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
];

async function guard(ctx) {
  await ctx.route('**/*', (route) => {
    const req = route.request();
    if (req.url().includes('/rest/v1/rpc/casting_public_call')) return route.continue();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.abort();
    return route.continue();
  });
}

const styleOf = (sel) => {
  const el = document.querySelector(sel); if (!el) return null;
  const c = getComputedStyle(el);
  return { appearance: c.webkitAppearance || c.appearance, bg: c.backgroundColor, bgImage: c.backgroundImage.slice(0, 40), color: c.color, border: c.borderColor, height: Math.round(el.getBoundingClientRect().height),
    options: [...el.options].map((o) => o.text) };
};

async function trySelect(page, sel) {
  // pick the first real option, read it back, then put it back to empty
  return page.evaluate((sel) => {
    const el = document.querySelector(sel); if (!el || el.options.length < 2) return 'no options';
    el.selectedIndex = 1; el.dispatchEvent(new Event('change', { bubbles: true }));
    const got = el.value && el.options[el.selectedIndex].text; const valid = el.checkValidity();
    el.selectedIndex = 0; el.dispatchEvent(new Event('change', { bubbles: true }));
    return { picked: got, validWhenPicked: valid, validWhenEmpty: el.checkValidity() };
  }, sel);
}

async function shotAround(page, sel, path) {
  await page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: 'center' }), sel);
  await page.waitForTimeout(350);
  await page.screenshot({ path });
}

(async () => {
  for (const [label, site] of Object.entries(SITES)) {
    for (const run of RUNS) {
      let browser;
      try { browser = await (run.engine === 'webkit' ? webkit : chromium).launch(); } catch (e) { checks[`${label}|${run.name}`] = { error: String(e).slice(0, 200) }; continue; }
      const ctx = await browser.newContext(run.ctx); await guard(ctx);
      const page = await ctx.newPage(); const key = `${label}|${run.name}`; const c = {};
      try {
        await page.goto(site + '/casting/', { waitUntil: 'networkidle', timeout: 45000 });
        await page.waitForFunction(() => document.querySelectorAll('#modal-love-me-like-this .modal-tab').length >= 3, null, { timeout: 20000 }).catch(() => {});
        await page.evaluate(() => window.openModal('love-me-like-this'));
        await page.waitForTimeout(700);
        const tabs = page.locator('#modal-love-me-like-this .modal-tab');
        await tabs.nth(1).click(); await page.waitForTimeout(500);
        const castSel = '#love-me-like-this-subscribe select';
        c.cast = await page.evaluate(styleOf, castSel);
        await shotAround(page, castSel, `${OUT}/${label}__${run.name}__1-cast.png`);
        await page.focus(castSel); await page.waitForTimeout(200);
        await page.screenshot({ path: `${OUT}/${label}__${run.name}__2-cast-focus.png` });
        c.castPick = await trySelect(page, castSel);
        c.castForm = await page.evaluate(() => { const f = document.querySelector('#love-me-like-this-subscribe form'); return f && [...f.elements].map((e) => e.name).filter(Boolean); });
        await tabs.nth(2).click(); await page.waitForTimeout(500);
        const crewSel = '#love-me-like-this-crew select';
        c.crew = await page.evaluate(styleOf, crewSel);
        await shotAround(page, crewSel, `${OUT}/${label}__${run.name}__3-crew.png`);
        c.crewPick = await trySelect(page, crewSel);
        c.crewForm = await page.evaluate(() => { const f = document.querySelector('#love-me-like-this-crew form'); return f && [...f.elements].map((e) => e.name).filter(Boolean); });
        const ch = await page.evaluate(() => { const b = document.getElementById('channelsBtn'); const r = b && b.getBoundingClientRect(); return r && [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; });
        c.channels = ch;
        // general crew application page
        await page.goto(site + '/crew-application/', { waitUntil: 'networkidle', timeout: 45000 });
        c.generalCrew = await page.evaluate(styleOf, '#crew-role');
        await shotAround(page, '#crew-role', `${OUT}/${label}__${run.name}__4-general-crew.png`);
      } catch (e) { c.error = String(e).slice(0, 300); }
      checks[key] = c;
      fs.writeFileSync(`${OUT}/checks-${label}.json`, JSON.stringify(checks, null, 1));
      await browser.close();
    }
  }
})();
