// 지연 맞추기 검사: 탭 소리를 0.1초 늦춰 마이크 자리에 꽂고, 잰 값이 100ms 근처인지 본다. (작은 소리가 실제로 남)
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url'; import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css' };
const server = http.createServer((req, res) => { const p = path.join(root, req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0]); if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res); }).listen(8768);
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--autoplay-policy=no-user-gesture-required', '--auto-accept-this-tab-capture'] });
const page = await browser.newPage();
await page.goto('http://localhost:8768/');
await page.evaluate(() => {
  const { io, S } = window.__app;
  S.hooks.latGain = 0.03;
  const orig = io.openTab.bind(io);
  io.openTab = async (cur) => { // 공유가 열리면 탭 소리를 0.1초 늦춰 마이크로 쓴다
    const st = await orig(cur);
    const d = io.ctx.createDelay(1); d.delayTime.value = 0.1;
    const dest = io.ctx.createMediaStreamDestination();
    io.tabSrc.connect(d).connect(dest);
    io.useMicStream(dest.stream);
    return st;
  };
});
await page.click('#latBtn');
await page.click('#modalBtns button');
await page.waitForFunction(() => window.__app.lastLatency, null, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(500);
const out = await page.evaluate(() => ({ res: window.__app.lastLatency, saved: window.__app.data.latency, title: document.getElementById('modalTitle').textContent, body: document.getElementById('modalBody').textContent }));
console.log(JSON.stringify(out, null, 1));
const ok = out.saved && Math.abs(out.saved.tab - 100) < 25;
console.log(ok ? '통과: 유튜브 방식 보정값이 100ms 근처' : '실패');
await page.screenshot({ path: path.join(root, 'test/fixtures/latency.png') });
await browser.close(); server.close();
process.exit(ok ? 0 : 1);
