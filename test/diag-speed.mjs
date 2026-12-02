// 빠르게 재생한 노래(음높이 유지)에서도 멜로디가 제대로 뽑히는지 본다.
// 유튜브 "멜로디 미리 받기"가 2배속으로 틀어서 듣기 때문. 실행: node test/diag-speed.mjs
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { makeMelody, renderVoice, renderBacking, mix, wavBytes, midiToHz } from './synth.mjs';
import { makeMelodyExtractor } from '../js/melody.js';
import { HOP } from '../js/dsp.js';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const { Essentia, EssentiaWASM } = require('essentia.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const sr = 48000, bars = 12, total = bars * 2.4;
const melody = makeMelody({ bars, seed: 21 });
fs.writeFileSync(path.join(root, 'test/fixtures/speed.wav'), wavBytes(mix(renderVoice(melody, sr, total, { seed: 1 }), renderBacking(sr, total)), sr));
const server = http.createServer((req, res) => {
  const p = path.join(root, req.url.split('?')[0]);
  if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': p.endsWith('.wav') ? 'audio/wav' : 'text/html' });
  fs.createReadStream(p).pipe(res);
}).listen(8767);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.goto('http://localhost:8767/test/fixtures/speed.wav');
const ex = { std: makeMelodyExtractor(new Essentia(EssentiaWASM)) };

for (const rate of [1, 1.5, 2]) {
  const b64 = await page.evaluate(async (rate) => {
    const ctx = new AudioContext({ sampleRate: 48000 });
    const a = new Audio('/test/fixtures/speed.wav');
    a.preservesPitch = true; a.playbackRate = rate;
    const src = ctx.createMediaElementSource(a);
    const sp = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    sp.onaudioprocess = (e) => { if (!a.paused) chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
    const mute = ctx.createGain(); mute.gain.value = 0;
    src.connect(sp); sp.connect(mute).connect(ctx.destination);
    await ctx.resume(); await a.play();
    await new Promise((r) => { a.onended = r; });
    const n = chunks.reduce((s, c) => s + c.length, 0), out = new Float32Array(n);
    let p = 0; for (const c of chunks) { out.set(c, p); p += c.length; }
    let s = ''; const u = new Uint8Array(out.buffer);
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
    return btoa(s);
  }, rate);
  const buf = Buffer.from(b64, 'base64');
  const sig = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  for (const [name, opts] of [['기본', {}], ['짧은 음 허용', { minDuration: Math.round(100 / rate), timeContinuity: Math.round(100 / rate) }]]) {
    const f0 = await ex.std(sig, sr, opts);
    // 녹음 시작이 조금 늦을 수 있으니 0~300ms 밀림 중 가장 잘 맞는 것으로 본다
    let best = 0;
    for (let lagMs = 0; lagMs <= 400; lagMs += 10) {
      let truth = 0, hit = 0;
      for (let i = 0; i < f0.length; i++) {
        const t = i * HOP * rate - lagMs / 1000 * rate;
        const nt = melody.find((m) => t >= m.start + 0.05 && t <= m.start + m.dur - 0.05);
        if (!nt) continue;
        truth++;
        if (f0[i] > 0) { const c = 1200 * Math.log2(f0[i] / midiToHz(nt.midi)); const fc = ((((c + 600) % 1200) + 1200) % 1200) - 600; if (Math.abs(fc) < 50) hit++; }
      }
      if (truth && hit / truth > best) best = hit / truth;
    }
    console.log(`${rate}배속 ${name}: 멜로디 맞은 비율 ${(best * 100).toFixed(1)}%`);
  }
}
await browser.close();
server.close();
