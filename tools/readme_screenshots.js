#!/usr/bin/env node
// Retake the README screenshots in docs/screenshots/.
//
//   python3 tools/radio_sim.py --tcp 5055 --busy &
//   HOME=$(mktemp -d) cargo run --release -- --bind 127.0.0.1:8876 &
//   curl -X POST -H 'Origin: http://127.0.0.1:8876' -H 'Content-Type: application/json' \
//        -d '{"op":"connect","transport":"tcp","endpoint":"127.0.0.1:5055"}' http://127.0.0.1:8876/api/action
//   node tools/readme_screenshots.js
//
// Needs Playwright with Chromium. Each page starts from a fresh browser profile, so it shows Farscape's
// default look (Leaf with Field Notes · Dark) unless a shot sets another.
const { chromium } = require('playwright');
const path = require('path');

const BASE = process.env.FARSCAPE_URL || 'http://127.0.0.1:8876';
const OUT = path.join(__dirname, '..', 'docs', 'screenshots');
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
const PHONE = { viewport: { width: 390, height: 664 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true };

async function setLook(page, style, scheme) {
  await page.evaluate(([t, s]) => {
    for (const [id, v] of [['themeStyle', t], ['colorScheme', s]]) {
      const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, [style, scheme]);
}

async function shot(browser, name, options, steps) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await page.goto(BASE + (steps.path || '/'));
  await page.waitForTimeout(3000);
  if (steps.run) await steps.run(page);
  await page.mouse.move(2, options.viewport.height - 2).catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, name) });
  await context.close();
  console.log('wrote', name);
}

(async () => {
  const browser = await chromium.launch();
  await shot(browser, 'web-timeline.png', DESKTOP, {});
  await shot(browser, 'web-timeline-light.png', DESKTOP, { run: page => setLook(page, 'capsule', 'field-light') });
  await shot(browser, 'web-chat.png', DESKTOP, { run: async page => { await page.click('#chatTab'); await page.waitForTimeout(1000); } });
  await shot(browser, 'web-settings-display.png', DESKTOP, {
    run: async page => { await page.click('#radioButton'); await page.waitForTimeout(800); await page.click('[data-settings-tab="appearance"]'); }
  });
  await shot(browser, 'web-mobile.png', PHONE, {
    run: async page => {
      await page.click('#chatTab'); await page.waitForTimeout(1000);
      const pub = page.locator('text=Public').first();
      if (await pub.isVisible()) { await pub.click(); await page.waitForTimeout(800); }
    }
  });
  await shot(browser, 'kindle.png', { viewport: { width: 758, height: 1024 } }, { path: '/eink' });
  await browser.close();
})();
