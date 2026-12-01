// 정답을 아는 합성 노래로 분석 엔진을 검사한다.  실행: node test/engine.test.mjs
import { createRequire } from 'module';
import { makeMelody, renderVoice, renderBacking, mix, addNoise, midiToHz, rng } from './synth.mjs';
import { trackPitch, HOP } from '../js/dsp.js';
import { analyzeSession, registerFeatures, fitRegisterModel } from '../js/analyze.js';
import { makeMelodyExtractor } from '../js/melody.js';

const require = createRequire(import.meta.url);
const { Essentia, EssentiaWASM } = require('essentia.js');
const extractMelody = makeMelodyExtractor(new Essentia(EssentiaWASM));

let fails = 0;
const check = (name, ok, detail = '') => { console.log((ok ? '  통과 ' : '  실패 ') + name + (detail ? '  → ' + detail : '')); if (!ok) fails++; };

const sr = 48000, bars = 24, beat = 0.6, total = bars * 4 * beat;
const melody = makeMelody({ bars, seed: 21 });
const song = mix(renderVoice(melody, sr, total, { seed: 1 }), renderBacking(sr, total));

// ---- 1. 혼자 부른 깨끗한 목소리의 음높이 ----
{
  const v = addNoise(renderVoice(melody, sr, total, { seed: 2 }), 0.001);
  const t0 = Date.now();
  const tr = trackPitch(v, sr);
  let truth = 0, hit = 0, fv = 0, unv = 0, errs = [];
  for (let i = 0; i < tr.f0.length; i++) {
    const t = i * HOP;
    const nt = melody.find((m) => t >= m.start + 0.05 && t <= m.start + m.dur - 0.07);
    const any = melody.some((m) => t >= m.start - 0.04 && t <= m.start + m.dur + 0.04);
    if (nt) { truth++; if (tr.f0[i] > 0) { const c = 1200 * Math.log2(tr.f0[i] / midiToHz(nt.midi)); if (Math.abs(c) < 50) { hit++; errs.push(Math.abs(c)); } } }
    else if (!any) { unv++; if (tr.f0[i] > 0) fv++; }
  }
  console.log(`[음높이] ${(total).toFixed(0)}초 처리 ${Date.now() - t0}ms`);
  check('음 있는 구간 95% 이상 맞음', hit / truth > 0.95, (100 * hit / truth).toFixed(1) + '%');
  check('쉬는 구간 오검출 3% 미만', fv / unv < 0.03, (100 * fv / unv).toFixed(1) + '%');
}

// ---- 2. 따라 부르기: 일부러 틀린 사용자 ----
const r = rng(99);
const sysLatency = 0.12; // 기기 지연
const third = total / 3;
const userNotes = [];
const truth = { flatHigh: 0, skipped: 0 };
for (const m of melody) {
  if (m.start > third * 2 && r() < 0.25) { truth.skipped++; continue; } // 마지막 1/3은 가끔 안 부름
  const u = { ...m, start: m.start + sysLatency + 0.07 + (r() - 0.5) * 0.04 }; // 평균 70ms 늦음
  if (m.start > third && m.start < third * 2 && m.midi >= 66) { u.cents = -55; truth.flatHigh++; } // 가운데 구간 고음은 55센트 낮게
  else u.cents = (r() - 0.5) * 16;
  if (m.midi >= 69) { u.tilt = 2.6; u.breath = 0.04; } // 라4 이상은 가성
  u.midi = m.midi - 12; // 한 옥타브 낮춰 부름
  if (u.tilt) u.midi = m.midi - 12; // (가성도 같은 옥타브)
  userNotes.push(u);
}
const mic = addNoise(renderVoice(userNotes, sr, total, { seed: 5 }), 0.0015);
const t1 = Date.now();
const rep = await analyzeSession({ mic, sr, ref: song, latencyMs: sysLatency * 1000, extractMelody });
console.log(`[따라 부르기] 분석 ${Date.now() - t1}ms, 모드 ${rep.mode}, 원곡 음 ${rep.refNotes.length}개(정답 ${melody.length}개), 밀림 ${rep.biasFrames * 10}ms`);
check('원곡 비교 모드로 들어감', rep.mode === 'ref');
check('옥타브 낮춰 부른 것을 알아챔', rep.octaveShift === -1, 'octaveShift ' + rep.octaveShift);
check('부른 비율 80~100%', rep.pitch.coverage > 0.8 && rep.pitch.coverage <= 1, (100 * rep.pitch.coverage).toFixed(0) + '%');
check('음정 점수 60~95 사이(일부만 틀림)', rep.pitch.score > 60 && rep.pitch.score < 95, '점수 ' + rep.pitch.score);
check('낮게 부른 음이 있다고 나옴', rep.pitch.flatRate > 0.05 && rep.pitch.sharpRate < 0.05, `낮음 ${(100 * rep.pitch.flatRate).toFixed(0)}% 높음 ${(100 * rep.pitch.sharpRate).toFixed(0)}%`);
check('고음대가 저음대보다 낮게 나옴', rep.pitch.bands.high.meanDev < rep.pitch.bands.low.meanDev - 5, `위 ${rep.pitch.bands.high.meanDev.toFixed(0)}c 아래 ${rep.pitch.bands.low.meanDev.toFixed(0)}c`);
check('박자: 평균 70ms 늦음을 ±30ms 안으로 맞힘', rep.rhythm && Math.abs(rep.rhythm.biasMs - 70) < 30, rep.rhythm ? `치우침 ${rep.rhythm.biasMs.toFixed(0)}ms 퍼짐 ${rep.rhythm.spreadMs.toFixed(0)}ms 점수 ${rep.rhythm.score} (${rep.rhythm.n}개)` : '없음');
// 가운데 구간이 가장 나쁜 구간으로 나오는지
const mids = rep.sections.filter((s) => s.s > third && s.e < third * 2 && s.okRate != null);
const others = rep.sections.filter((s) => (s.e < third || s.s > third * 2) && s.okRate != null);
const avg = (a) => a.reduce((s, x) => s + x.okRate, 0) / a.length;
check('틀리게 부른 가운데 구간 점수가 더 낮음', mids.length && avg(mids) < avg(others) - 0.08, `가운데 ${avg(mids).toFixed(2)} 나머지 ${avg(others).toFixed(2)}`);
check('진성·가성이 둘 다 나옴', rep.register && rep.register.chest > 0.3 && rep.register.falsetto > 0.05, rep.register ? `진성 ${(100 * rep.register.chest).toFixed(0)}% 중간 ${(100 * rep.register.mix).toFixed(0)}% 가성 ${(100 * rep.register.falsetto).toFixed(0)}%` : '없음');
check('가성으로 넘어가는 높이가 라3(57) 근처', rep.register && Math.abs(rep.register.flipMidi - 57) <= 2, 'flip ' + rep.register?.flipMidi);
check('안정성 값이 나옴', rep.stability != null, rep.stability ? `점수 ${rep.stability.score} 비브라토 ${(100 * rep.stability.vibRate).toFixed(0)}% ${rep.stability.vibHz?.toFixed(1)}Hz` : '');

// ---- 3. 기기 지연을 모를 때(보정 안 함) ----
{
  const rep2 = await analyzeSession({ mic, sr, ref: song, latencyMs: null, refF0: null, extractMelody });
  check('보정 없이도 비교가 됨', rep2.mode === 'ref' && Math.abs(rep2.pitch.score - rep.pitch.score) <= 4, `점수 ${rep2.pitch.score}, 밀림 ${rep2.biasFrames * 10}ms`);
  check('보정 없으면 평균 치우침은 말하지 않음', rep2.rhythm && rep2.rhythm.biasMs === null);
}

// ---- 4. 원곡 없이 부르기 ----
{
  const free = melody.map((m, i) => ({ ...m, cents: -i * 0.6 + (r() - 0.5) * 14 })); // 뒤로 갈수록 처짐
  const v = addNoise(renderVoice(free, sr, total, { seed: 8 }), 0.001);
  const rep3 = await analyzeSession({ mic: v, sr });
  check('원곡 없이 모드', rep3.mode === 'free' && rep3.pitch && rep3.pitch.free);
  check('키를 도(C) 장조로 찾음', rep3.pitch.key.startsWith('도(C) 장조') || rep3.pitch.key.startsWith('라(A) 단조'), rep3.pitch.key);
  check('뒤로 갈수록 음이 내려감을 알아챔', rep3.pitch.drift != null && rep3.pitch.drift < -20, 'drift ' + rep3.pitch.drift?.toFixed(0));
}

// ---- 5. 진성·가성 기준 잡기 ----
{
  const mk = (tilt, breath, seed) => renderVoice([{ start: 0.3, dur: 2.5, midi: 62, tilt, breath }], sr, 3.2, { seed, vibrato: false });
  const fc = registerFeatures(trackPitch(addNoise(mk(1.0, 0.01, 1), 0.001), sr));
  const ff = registerFeatures(trackPitch(addNoise(mk(2.4, 0.04, 2), 0.001), sr));
  const model = fitRegisterModel(fc, ff);
  check('두 소리를 구분할 수 있다고 나옴', model.sep > 2, 'sep ' + model.sep.toFixed(1));
  const rep4 = await analyzeSession({ mic, sr, ref: song, latencyMs: sysLatency * 1000, extractMelody, registerModel: model });
  check('기준을 쓴 결과도 가성이 나옴', rep4.register.calibrated && rep4.register.falsetto > 0.05 && rep4.register.chest > 0.3, `진성 ${(100 * rep4.register.chest).toFixed(0)}% 가성 ${(100 * rep4.register.falsetto).toFixed(0)}%`);
}

// ---- 6. 쉬지 않고 한 음을 계속 낼 때(기준 잡기 녹음처럼) ----
{
  const v = addNoise(renderVoice([{ start: 0, dur: 4, midi: 60 }], sr, 4, { seed: 3, vibrato: false }), 0.001);
  const tr = trackPitch(v, sr);
  let voiced = 0;
  for (const f of tr.f0) if (f > 0) voiced++;
  check('쉼 없는 녹음에서도 목소리를 잡음', voiced / tr.f0.length > 0.9, (100 * voiced / tr.f0.length).toFixed(0) + '%');
}

console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과');
process.exit(fails ? 1 : 0);
