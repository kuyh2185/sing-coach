// 실제 유튜브 영상으로 "사이트 안 재생 + 이 탭 소리 공유 + 멜로디 추출"이 되는지 본다.
// 실행: node test/e2e-yt.mjs [검색어 또는 영상ID] [초] [headed]
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const query = process.argv[2] || 'TJ노래방 밤편지 아이유';
const secs = Number(process.argv[3] || 40);
const headed = process.argv[4] === 'headed';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.wav': 'audio/wav' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}).listen(8766);
const browser = await chromium.launch({ channel: 'chrome', headless: !headed, args: ['--autoplay-policy=no-user-gesture-required', '--auto-accept-this-tab-capture', ...(process.env.MUTE === '0' ? [] : ['--mute-audio']), '--lang=ko-KR'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 900 }, locale: 'ko-KR' });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
try {
  let ids = [];
  if (/^[\w-]{11}$/.test(query)) ids = [query];
  else {
    await page.goto('https://www.youtube.com/results?search_query=' + encodeURIComponent(query));
    await page.waitForTimeout(2500);
    const html = await page.content();
    ids = [...new Set([...html.matchAll(/"videoId":"([\w-]{11})"/g)].map((m) => m[1]))].slice(0, 4);
  }
  console.log('후보 영상', ids.join(', '));
  for (const id of ids) {
    await page.goto('http://localhost:8766/');
    // 진짜 마이크 대신 조용한 가짜 마이크를 꽂는다(여기서는 노래 소리 쪽만 본다)
    await page.evaluate(async () => { const { io } = window.__app; await io.ensure(); const d = io.ctx.createMediaStreamDestination(); const o = io.ctx.createOscillator(); const g = io.ctx.createGain(); g.gain.value = 0.05; o.frequency.value = 220; o.connect(g).connect(d); o.start(); io.useMicStream(d.stream); });
    await page.fill('#ytUrl', 'https://www.youtube.com/watch?v=' + id);
    await page.click('#goStage');
    await page.waitForSelector('#v-stage:not([hidden])', { timeout: 20000 });
    await page.waitForTimeout(3500);
    const err = await page.evaluate(() => window.__app.S.yt.error);
    if (err) { console.log(id, '→ 삽입 불가(' + err + '), 다음 후보'); continue; }
    if (process.env.VOL) await page.evaluate((v) => window.__app.S.yt.player.setVolume(Number(v)), process.env.VOL);
    // 멜로디 미리 받기(2배속): 앞 PRE초만
    const preSec = Number(process.env.PRE || 0);
    if (preSec) {
      await page.evaluate((s) => { window.__app.S.hooks.prefetchLimit = s; }, preSec);
      const t0p = Date.now();
      await page.click('#btnPrefetch');
      await page.waitForFunction(() => (window.__app.S.yt.guide || []).length > 0 || /못했|들어오지|문제/.test(document.getElementById('stageMsg').textContent), null, { timeout: (preSec / 2 + 60) * 1000 });
      const pre = await page.evaluate(() => ({ n: (window.__app.S.yt.guide || []).length, msg: document.getElementById('stageMsg').textContent, total: window.__app.S.live ? window.__app.S.live.stats.total : 0 }));
      console.log('미리 받기', Date.now() - t0p, 'ms', JSON.stringify(pre));
      await page.evaluate(() => { window.__preGuide = (window.__app.S.yt.guide || []).map((n) => ({ ...n })); });
      await page.screenshot({ path: path.join(root, 'test/fixtures/yt-prefetch.png') });
    }
    await page.click('#btnStart');
    await page.waitForTimeout(4000);
    const st = await page.evaluate(() => ({ rec: window.__app.S.rec, tab: window.__app.io.tabOn, msg: document.getElementById('stageMsg').textContent, title: window.__app.S.yt.title, state: window.__app.S.yt.player.getPlayerState(), vt: window.__app.S.yt.player.getCurrentTime() }));
    console.log('시작 뒤 상태', JSON.stringify(st));
    if (!st.rec) { console.log('녹음이 시작되지 않음'); break; }
    await page.waitForTimeout(secs * 1000);
    console.log('재생기', JSON.stringify(await page.evaluate(() => ({ err: window.__app.S.yt.error, code: window.__app.S.yt.errorCode, rec: window.__app.S.rec, msg: document.getElementById('stageMsg').textContent }))));
    const lv = await page.evaluate(() => ({ tabPeak: window.__app.io.rec.tabPeak, recSec: window.__app.io.recSec, vt: window.__app.S.yt.player.getCurrentTime(), map: window.__app.S.yt.map.length }));
    console.log('녹음 중', JSON.stringify(lv));
    await page.screenshot({ path: path.join(root, 'test/fixtures/yt-stage.png') });
    const t0 = Date.now();
    await page.click('#btnFinish');
    await page.waitForSelector('#v-report:not([hidden])', { timeout: 120000 });
    const out = await page.evaluate(() => {
      const r = window.__app.S.rep;
      const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
      const notes = (r.refNotes || []).map((n) => ({ s: +n.s.toFixed(2), d: +(n.e - n.s).toFixed(2), m: +n.midi.toFixed(2) }));
      const hist = new Array(12).fill(0);
      notes.forEach((n) => { hist[((Math.round(n.m) % 12) + 12) % 12] += n.d; });
      const off = notes.map((n) => Math.abs(n.m - Math.round(n.m)) * 100);
      return { mode: r.mode, refFailed: r.refFailed, refVoicedSec: r.refVoicedSec, dur: r.durationSec, nNotes: notes.length, meanOffGrid: off.reduce((a, b) => a + b, 0) / (off.length || 1), hist: hist.map((v, i) => names[i] + ':' + v.toFixed(1)).join(' '), first: notes.slice(0, 40).map((n) => `${n.s}s ${names[((Math.round(n.m) % 12) + 12) % 12]}${Math.floor(Math.round(n.m) / 12) - 1}(${n.d})`).join(', '), caveats: [...document.querySelectorAll('#caveats li')].map((e) => e.textContent), guide: (window.__app.S.yt.guide || []).length };
    });
    console.log('분석 시간', Date.now() - t0, 'ms');
    if (preSec) {
      // 2배속으로 받은 막대와 1배속(실제로 부른 동안 들은 소리)에서 뽑은 막대가 얼마나 겹치는지
      const cmp = await page.evaluate((lim) => {
        const A = window.__preGuide.filter((n) => n.e < lim - 1), B = window.__app.S.yt.guide || [];
        const at = (sh) => {
          let tot = 0, agree = 0, same = 0;
          for (const a of A) {
            const len = a.e - a.s; tot += len;
            for (const b of B) {
              const ov = Math.min(a.e + sh, b.e) - Math.max(a.s + sh, b.s);
              if (ov <= 0) continue;
              const d = ((((a.midi - b.midi) % 12) + 18) % 12) - 6;
              if (Math.abs(d) < 0.5) { agree += ov; if (Math.abs(a.midi - b.midi) < 0.5) same += ov; }
            }
          }
          return { sh, agree: +(agree / tot).toFixed(2), sameOct: +(same / tot).toFixed(2) };
        };
        const scan = [];
        for (let sh = -0.5; sh <= 0.51; sh += 0.05) scan.push(at(+sh.toFixed(2)));
        scan.sort((x, y) => y.agree - x.agree);
        return { pre: A.length, after: B.length, at0: at(0), best: scan.slice(0, 3) };
      }, Math.min(preSec, secs));
      console.log('2배속 막대 vs 1배속 막대', JSON.stringify(cmp));
    }
    console.log(JSON.stringify(out, null, 1));
    await page.screenshot({ path: path.join(root, 'test/fixtures/yt-report.png'), fullPage: true });
    break;
  }
} catch (e) { console.log('오류:', e.message); await page.screenshot({ path: path.join(root, 'test/fixtures/yt-error.png') }).catch(() => {}); }
if (logs.length) console.log('콘솔 오류:\n' + logs.slice(0, 10).join('\n'));
await browser.close();
server.close();
