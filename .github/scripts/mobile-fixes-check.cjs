// Before/after screenshots and checks for the five-page mobile pass (PR #19).
// Read-only: every request that could submit anything is blocked; only the
// casting-call read (casting_public_call) is let through so the popup shows
// its real roles. Output: viewport tiles (stitched later) + checks.json.
const { chromium, webkit, devices } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || 'shots';
const SITES = JSON.parse(process.env.SITES);
const PAGES = ['/about/', '/visuals/', '/casting/', '/films/the-final-hand/', '/contact/'];
const WIDTHS = (process.env.WIDTHS || '320,375,390,430,768,1440').split(',').map(Number);
const VH = { 320: 568, 375: 667, 390: 844, 430: 932, 768: 1024, 1440: 900 };
const checks = {};
fs.mkdirSync(OUT, { recursive: true });

async function guard(ctx) {
  await ctx.route('**/*', (route) => {
    const req = route.request(); const url = req.url();
    if (url.includes('/rest/v1/rpc/casting_public_call')) return route.continue();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.abort();
    return route.continue();
  });
}
const scroller = () => { const s = [document.scrollingElement, document.body].find((e) => e.scrollHeight > e.clientHeight + 5) || document.scrollingElement; window.__sc = s; return s.scrollHeight; };

async function tiles(page, base) {
  // trigger scroll reveals
  await page.evaluate(async () => { const s = [document.scrollingElement, document.body].find((e) => e.scrollHeight > e.clientHeight + 5) || document.scrollingElement; for (let y = 0; y < s.scrollHeight; y += 250) { s.scrollTop = y; await new Promise((r) => setTimeout(r, 40)); } s.scrollTop = 0; });
  await page.waitForTimeout(600);
  const H = await page.evaluate(scroller); const vh = page.viewportSize().height;
  let y = 0, i = 0;
  while (y < H && i < 40) {
    const at = await page.evaluate((y) => { window.__sc.scrollTop = y; return window.__sc.scrollTop; }, y);
    if (i === 1) await page.addStyleTag({ content: '.navbar,#channelsBtn,#cartPopupBtn{visibility:hidden!important}' });
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${base}__${String(i).padStart(2, '0')}_${at}.png` });
    if (at < y) break; y += vh; i++;
  }
}

async function pageChecks(page) {
  return page.evaluate(() => {
    const vw = innerWidth; const over = [];
    document.querySelectorAll('body *').forEach((el) => { const r = el.getBoundingClientRect(); if (r.width && r.right > vw + 1 && getComputedStyle(el).position !== 'fixed' && !el.closest('.modal-overlay,.lightbox,#channelsPopup,#cartPopup,.navbar-collapse')) over.push((el.className || el.tagName).toString().slice(0, 40)); });
    const ch = document.getElementById('channelsBtn'); const cr = ch && ch.getBoundingClientRect();
    return { scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), vw, overflowing: [...new Set(over)].slice(0, 8),
      channels: cr && [Math.round(cr.left), Math.round(cr.top), Math.round(cr.width), Math.round(cr.height)],
      links: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => !h.startsWith('#')).length,
      forms: [...document.querySelectorAll('form')].map((f) => (f.id || '?') + ':' + [...f.elements].map((e) => e.name || e.id).filter(Boolean).join(',')) };
  });
}

async function modal(page, base, site) {
  await page.evaluate(() => { const s = [document.scrollingElement, document.body].find((e) => e.scrollHeight > e.clientHeight + 5) || document.scrollingElement; s.scrollTop = 900; });
  await page.waitForFunction(() => document.querySelectorAll('#modal-love-me-like-this .modal-tab').length >= 3, null, { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => window.openModal('love-me-like-this'));
  await page.waitForTimeout(700);
  const info = await page.evaluate(() => {
    const q = (s) => document.querySelector('#modal-love-me-like-this ' + s); const vh = innerHeight;
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= vh && r.height > 0; };
    const box = q('.modal-box').getBoundingClientRect();
    return { tabs: [...document.querySelectorAll('#modal-love-me-like-this .modal-tab')].map((t) => t.textContent.trim() + (vis(t) ? ' (visible)' : ' (HIDDEN)')),
      close: vis(q('.modal-close')) ? 'visible' : 'HIDDEN', box: [Math.round(box.top), Math.round(box.bottom), Math.round(box.width)], vh };
  });
  await page.screenshot({ path: `${base}__modal-1-open.png` });
  // scroll the content, tabs must stay
  await page.evaluate(() => { const els = [...document.querySelectorAll('#modal-love-me-like-this *')].filter((e) => e.scrollHeight > e.clientHeight + 5 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)); (els[0] || {}).scrollTop = 800; });
  await page.waitForTimeout(300);
  info.afterScroll = await page.evaluate(() => [...document.querySelectorAll('#modal-love-me-like-this .modal-tab')].map((t) => { const r = t.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight ? 'visible' : 'HIDDEN'; }));
  await page.screenshot({ path: `${base}__modal-2-scrolled.png` });
  const tabs = page.locator('#modal-love-me-like-this .modal-tab');
  if (await tabs.count() >= 3) {
    await tabs.nth(1).click(); await page.waitForTimeout(400);
    await page.screenshot({ path: `${base}__modal-3-apply.png` });
    info.applyForm = await page.evaluate(() => { const f = document.querySelector('#love-me-like-this-subscribe form'); return f && { id: f.id, fields: [...f.elements].map((e) => e.name + (e.type === 'file' ? '[file ' + (e.accept || '') + ']' : '')).filter((x) => x && x !== 'undefined') }; });
    // validation still works (no network: submit is blocked anyway)
    await page.evaluate(() => { const f = document.querySelector('#love-me-like-this-subscribe form'); const b = f && f.querySelector('[type=submit]'); if (b) b.click(); });
    await page.waitForTimeout(400);
    info.applyValidation = await page.evaluate(() => { const e = [...document.querySelectorAll('#love-me-like-this-subscribe .form-error, #love-me-like-this-subscribe [class*=error], #love-me-like-this-subscribe [role=alert]')].map((x) => x.textContent.trim()).filter(Boolean); return e.join(' | ').slice(0, 160); });
    await tabs.nth(2).click(); await page.waitForTimeout(400);
    await page.screenshot({ path: `${base}__modal-4-crew.png` });
    info.crewForm = await page.evaluate(() => { const f = document.querySelector('#love-me-like-this-crew form'); return f && [...f.elements].map((e) => e.name).filter(Boolean); });
  }
  await page.evaluate(() => window.closeModal('love-me-like-this'));
  info.closed = await page.evaluate(() => getComputedStyle(document.getElementById('modal-love-me-like-this')).display);
  return info;
}

async function lightbox(page) {
  await page.evaluate(() => document.querySelectorAll('.gal-item')[3].scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  await page.locator('.gal-item').nth(3).click();
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => ({ open: document.getElementById('lightbox').classList.contains('open'), src: (document.getElementById('lightboxImg').getAttribute('src') || '').split('/').pop(), clicked: document.querySelectorAll('.gal-item')[3].querySelector('img').getAttribute('src').split('/').pop() }));
  await page.evaluate(() => window.closeLightbox && window.closeLightbox());
  return r;
}

async function order(page) {
  return page.evaluate(() => [...document.querySelectorAll('.back-to-films, section')].map((e) => ({ k: e.id || e.className.split(' ')[0], y: Math.round(e.getBoundingClientRect().top) })).sort((a, b) => a.y - b.y).map((e) => e.k));
}

(async () => {
  for (const [label, site] of Object.entries(SITES)) {
    for (const engine of (process.env.ENGINES || 'chromium,webkit').split(',')) {
      let browser;
      try { browser = await (engine === 'webkit' ? webkit : chromium).launch(); } catch (e) { checks[`${label}|${engine}`] = { error: String(e).slice(0, 200) }; continue; }
      const widths = engine === 'webkit' ? [390] : WIDTHS;
      for (const w of widths) {
        const ctx = engine === 'webkit'
          ? await browser.newContext({ ...devices['iPhone 13'] })
          : await browser.newContext({ viewport: { width: w, height: VH[w] }, deviceScaleFactor: 1, isMobile: w < 1000, hasTouch: w < 1000 });
        await guard(ctx);
        for (const p of PAGES) {
          if (engine === 'webkit' && !['/casting/', '/films/the-final-hand/', '/contact/', '/about/'].includes(p)) continue;
          const page = await ctx.newPage();
          const key = `${label}|${engine}|${w}|${p}`;
          try {
            await page.goto(site + p, { waitUntil: 'networkidle', timeout: 45000 });
            await page.waitForTimeout(800);
            const base = `${OUT}/${label}__${engine}-${w}__${p.replace(/\//g, '_').replace(/^_|_$/g, '')}`;
            const c = await pageChecks(page);
            if (p === '/films/the-final-hand/') { c.order = await order(page); if (w < 1000) c.lightbox = await lightbox(page); }
            if (engine === 'chromium' || p !== '/casting/') await tiles(page, base);
            if (p === '/casting/' && w !== 1440) c.modal = await modal(page, base, site);
            if (p === '/casting/' && w === 1440) c.modal = await modal(page, base, site);
            checks[key] = c;
          } catch (e) { checks[key] = { error: String(e).slice(0, 300) }; }
          await page.close();
        }
        await ctx.close();
      }
      await browser.close();
      fs.writeFileSync(`${OUT}/checks.json`, JSON.stringify(checks, null, 1));
    }
  }
  fs.writeFileSync(`${OUT}/checks.json`, JSON.stringify(checks, null, 1));
  console.log(JSON.stringify(checks, null, 1).slice(0, 60000));
})().catch((e) => { console.error(e); process.exit(1); });
