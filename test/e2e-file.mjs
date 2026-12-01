// 실제 브라우저에서 "오디오 파일" 방식으로 처음부터 리포트까지 돌려 본다.  실행: node test/e2e-file.mjs
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { makeMelody, renderVoice, renderBacking, mix, addNoise, wavBytes, rng } from './synth.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.SHOTS || path.join(root, 'test', 'fixtures');

// 합성 노래와 "사용자 목소리"
const sr = 48000, bars = 14, total = bars * 2.4;
const melody = makeMelody({ bars, seed: 21 });
const r = rng(4);
const user = melody.filter(() => r() > 0.08).map((m) => ({ ...m, start: m.start + 0.06 + (r() - 0.5) * 0.04, midi: m.midi - 12, cents: m.midi >= 67 ? -50 : (r() - 0.5) * 14, tilt: m.midi >= 69 ? 2.6 : 1.0, breath: m.midi >= 69 ? 0.04 : 0.01 }));
fs.writeFileSync(path.join(root, 'test/fixtures/song.wav'), wavBytes(mix(renderVoice(melody, sr, total, { seed: 1 }), renderBacking(sr, total)), sr));
fs.writeFileSync(path.join(root, 'test/fixtures/user.wav'), wavBytes(addNoise(renderVoice(user, sr, total, { seed: 5 }), 0.0015), sr));

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.css': 'text/css', '.wav': 'audio/wav', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}).listen(8765);

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
let fails = 0;
const check = (name, ok, detail = '') => { console.log((ok ? '  통과 ' : '  실패 ') + name + (detail ? '  → ' + detail : '')); if (!ok) fails++; };
try {
  await page.goto('http://localhost:8765/');
  await page.screenshot({ path: path.join(shots, 'home.png'), fullPage: true });
  await page.click('#micBtn');
  await page.waitForFunction(() => window.__app.io.micOn, null, { timeout: 10000 });
  await page.click('[data-src="file"]');
  await page.setInputFiles('#fileIn', path.join(root, 'test/fixtures/song.wav'));
  await page.waitForFunction(() => !!window.__app.S.file.buffer, null, { timeout: 15000 });
  // 마이크 자리에 합성 목소리를 꽂는다(재생 시작 0.12초 뒤 = 기기 지연 흉내)
  await page.evaluate(async () => {
    const { io, S, data } = window.__app;
    data.latency = { mic: 120, tab: null, at: Date.now() };
    const buf = await io.ctx.decodeAudioData(await (await fetch('test/fixtures/user.wav')).arrayBuffer());
    S.hooks.onFileStart = (t0) => {
      const dest = io.ctx.createMediaStreamDestination();
      const src = io.ctx.createBufferSource();
      src.buffer = buf; src.connect(dest);
      io.useMicStream(dest.stream);
      src.start(t0 + 0.12);
    };
  });
  await page.click('#goStage');
  await page.waitForSelector('#v-stage:not([hidden])');
  await page.click('#btnStart');
  await page.waitForTimeout(9000);
  await page.screenshot({ path: path.join(shots, 'stage.png'), fullPage: true });
  const live = await page.evaluate(() => ({ trail: window.__app.S.trail.filter((p) => p.midi != null).length, name: document.getElementById('nowName').textContent, rec: window.__app.io.recSec }));
  check('부르는 동안 실시간 음높이가 그려짐', live.trail > 20, `점 ${live.trail}개, 녹음 ${live.rec.toFixed(1)}초, 표시 "${live.name}"`);
  await page.waitForSelector('#v-report:not([hidden])', { timeout: 90000 });
  await page.waitForTimeout(500);
  const rep = await page.evaluate(() => { const r = window.__app.S.rep; return { mode: r.mode, pitch: r.pitch, rhythm: r.rhythm, stability: r.stability, register: r.register, octaveShift: r.octaveShift, sung: r.sungSec, headline: document.getElementById('repHeadline').textContent, findings: [...document.querySelectorAll('.finding h4')].map((e) => e.textContent), sessions: window.__app.data.sessions.length }; });
  console.log(JSON.stringify(rep, null, 1));
  check('원곡 비교 모드', rep.mode === 'ref');
  check('옥타브 낮춤 인식', rep.octaveShift === -1);
  check('음정 점수 범위', rep.pitch && rep.pitch.score > 50 && rep.pitch.score < 97, '점수 ' + rep.pitch?.score);
  check('박자: 60ms 늦음 근처', rep.rhythm && Math.abs(rep.rhythm.biasMs - 60) < 35, rep.rhythm ? Math.round(rep.rhythm.biasMs) + 'ms' : '없음');
  check('진성·가성 나옴', rep.register && rep.register.falsetto > 0.03 && rep.register.chest > 0.3);
  check('코칭 문장 있음', rep.findings.length >= 2, rep.findings.length + '개');
  check('기록에 저장됨', rep.sessions === 1);
  await page.screenshot({ path: path.join(shots, 'report.png'), fullPage: true });
  await page.click('#repPlayMine');
  await page.waitForTimeout(700);
  const pos = await page.evaluate(() => window.__app.io.playPos);
  check('내 녹음 다시 듣기', pos != null && pos > 0, 'pos ' + pos);
  await page.click('#repStop');
  await page.click('.navbtn[data-view="history"]');
  await page.screenshot({ path: path.join(shots, 'history.png'), fullPage: true });
  check('기록 화면에 한 줄', (await page.locator('.hist').count()) === 1);
  // 좁은 화면(폰)
  await page.setViewportSize({ width: 390, height: 800 });
  await page.click('.navbtn[data-view="home"]');
  await page.screenshot({ path: path.join(shots, 'home-phone.png'), fullPage: true });
  const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('폰 너비에서 가로로 넘치지 않음', !over);
} catch (e) {
  console.log('오류:', e.message);
  fails++;
  await page.screenshot({ path: path.join(shots, 'error.png'), fullPage: true }).catch(() => {});
}
if (logs.length) console.log('콘솔:\n' + logs.join('\n'));
await browser.close();
server.close();
console.log(fails ? `실패 ${fails}개` : '모두 통과');
process.exit(fails ? 1 : 0);
