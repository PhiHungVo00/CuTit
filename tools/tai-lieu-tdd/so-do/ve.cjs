// Vẽ hai sơ đồ của báo cáo từ HTML ra docs/bao-cao/*.png. Chạy: node tools/tai-lieu-tdd/so-do/ve.cjs (cần playwright)
const path = require('node:path');
const { chromium } = require('playwright');
const out = path.join(__dirname, '../../../docs/bao-cao');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 800 }, deviceScaleFactor: 2 });
  for (const [html, png] of [['kien-truc.html', 'so-do-kien-truc.png'], ['luong-the-ai.html', 'so-do-the-ai.png']]) {
    await page.goto('file://' + path.join(__dirname, html));
    await page.locator('body').screenshot({ path: path.join(out, png) });
  }
  await browser.close();
})();
