// 작은 떠 있는 창(Document PiP) 확인: 창이 열리고, 원래 탭이 가려져도 음정 그림이 계속 그려지는지.  실행: node test/diag-pip.mjs
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.SHOTS || path.join(root, 'test', 'fixtures');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}).listen(8766);
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--mute-audio'] });
const ctx = await browser.newContext({ viewport: null });
const page = await ctx.newPage();
const logs = [];
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
let fails = 0;
const check = (name, ok, detail = '') => { console.log((ok ? '  통과 ' : '  실패 ') + name + (detail ? '  → ' + detail : '')); if (!ok) fails++; };
try {
  await page.goto('http://localhost:8766/');
  await page.click('#micBtn');
  await page.waitForFunction(() => window.__app.io.micOn, null, { timeout: 10000 });
  await page.click('[data-src=free]');
  await page.click('#goStage');
  await page.waitForSelector('#btnPip:not([hidden])', { timeout: 5000 });
  await page.click('#btnPip');
  await page.waitForFunction(() => window.documentPictureInPicture.window, null, { timeout: 5000 });
  await page.waitForTimeout(500);
  console.log('    열린 뒤', await page.evaluate(() => { const w = window.__app.pip(); return JSON.stringify({ pip: !!w, same: w === documentPictureInPicture.window, title: w && w.document.getElementById('pipTitle').textContent, vis: w && w.document.visibilityState }); }));
  const pp = ctx.pages().find((x) => x !== page && x.url() !== 'about:blank') || ctx.pages().find((x) => x !== page);
  check('작은 창이 열림', true);
  check('음정 그림이 작은 창으로 옮겨감', await page.evaluate(() => !document.querySelector('.stagecard') && !!documentPictureInPicture.window.document.querySelector('.stagecard #roll')));
  check('원래 자리에 안내가 뜸', await page.evaluate(() => !document.getElementById('pipHolder').hidden));
  // 다른 탭에 가 있는 상황 흉내: 원래 탭의 requestAnimationFrame을 멈춘다
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; const w = documentPictureInPicture.window; w.__frames = 0; const r = w.requestAnimationFrame.bind(w); w.requestAnimationFrame = (f) => { w.__frames++; return r(f); }; });
  await page.waitForTimeout(1000);
  const frames = await page.evaluate(() => documentPictureInPicture.window.__frames);
  const hz = await page.evaluate(() => new Promise((r) => { const w = documentPictureInPicture.window; let n = 0; const t0 = performance.now(); const raf = w.requestAnimationFrame; w.__frames = 0; const f = () => { n++; performance.now() - t0 < 1000 ? raf.call(w, f) : r({ n, loop: w.__frames - n }); }; raf.call(w, f); }));
  check('원래 탭 그리기가 멈춰도 작은 창 쪽 시계로 계속 그림', frames > 20, frames + '번/초');
  check('그리기 고리가 하나만 돎', hz.loop <= hz.n * 1.15, `화면 ${hz.n}번/초, 그림 ${hz.loop}번/초`);
  check('목소리 기록이 쌓임', (await page.evaluate(() => window.__app.S.trail.length)) > 0);
  const size = await page.evaluate(() => { const c = documentPictureInPicture.window.document.getElementById('roll'); return c.clientWidth + 'x' + c.clientHeight; });
  check('그림이 창을 채움', parseInt(size.split('x')[1]) > 120, size);
  if (pp) await pp.screenshot({ path: path.join(shots, 'pip.png') });
  await page.click('#btnPipBack');
  await page.waitForTimeout(800);
  console.log('    닫은 뒤 상태', await page.evaluate(() => JSON.stringify({ w: !!documentPictureInPicture.window, closed: documentPictureInPicture.window && documentPictureInPicture.window.closed, holder: document.getElementById('pipHolder').hidden })));
  check('닫으면 원래 자리로 돌아옴', await page.evaluate(() => !!document.querySelector('#v-stage .stagecard #roll') && document.getElementById('pipHolder').hidden));
  check('돌아온 뒤에도 그림이 그려짐', (await page.evaluate(() => document.getElementById('roll').clientHeight)) > 100);
  await page.screenshot({ path: path.join(shots, 'pip-back.png') });
  check('페이지 오류 없음', logs.length === 0, logs.join(' | '));
} catch (e) { console.log('  실패 ' + e.message); fails++; }
await browser.close(); server.close();
console.log(fails ? `실패 ${fails}개` : '모두 통과');
process.exit(fails ? 1 : 0);
