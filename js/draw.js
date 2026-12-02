// 음정 그림 두 가지: 부르는 동안의 실시간 그림, 끝난 뒤의 전체 그림.
import { noteName, hzToMidi, percentile } from './dsp.js';

export const C = {
  bg: '#12141b', grid: '#232736', gridC: '#343a50', text: '#8d93a8',
  voice: '#ffb454', ref: '#5fd4c4', near: '#ffd166', off: '#ff6b6b', missed: '#4a5068',
  chest: '#ff9f5a', mix: '#c79bff', falsetto: '#7cc4ff', cursor: '#ffffff',
};
// 퍼펙트 음정식 판정 색과 이름
export const GRADE = {
  perfect: { ko: '퍼펙트', color: '#5fd4c4' },
  great: { ko: '그레이트', color: '#8fb8ff' },
  good: { ko: '굿', color: '#ffd166' },
  miss: { ko: '미스', color: '#ff6b6b' },
};
const gradeFill = (gr, a = 0.62) => {
  const c = gr && GRADE[gr] ? GRADE[gr].color : '#4a5068';
  const v = parseInt(c.slice(1), 16);
  return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${gr ? a : 0.55})`;
};
// 그림에 그릴 막대 목록: 원곡이 있으면 원곡 음(내가 부른 옥타브로 옮긴 높이), 없으면 내 음을 반음 눈금에 맞춘 높이
export function barsOf(rep) {
  if (rep.mode === 'ref' && rep.refNotes) {
    const sh = rep.drawShiftSec || 0;
    return rep.refNotes.map((n) => ({ s: n.s + sh, e: n.e + sh, m: n.target ?? n.midi, grade: n.grade, dev: n.dev }));
  }
  const c0 = rep.pitch && rep.pitch.free ? rep.pitch.tuning / 100 : 0;
  return rep.userNotes.filter((n) => n.grade).map((n) => ({ s: n.s, e: n.e, m: Math.round(n.midi - c0) + c0, grade: n.grade, dev: n.gridDev }));
}
function heightRange(rep, bars) {
  const hs = rep.userNotes.map((n) => n.midi).concat(bars.filter((b) => b.grade).map((b) => b.m));
  if (!hs.length) return [55, 67];
  let lo = percentile(hs, 0.02), hi = percentile(hs, 0.98);
  if (hi - lo < 10) { const c = (lo + hi) / 2; lo = c - 5; hi = c + 5; }
  return [lo - 2.5, hi + 2.5];
}

function fit(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

function grid(g, w, h, lo, hi, left = 34) {
  g.fillStyle = C.bg; g.fillRect(0, 0, w, h);
  const y = (m) => h - ((m - lo) / (hi - lo)) * h;
  g.font = '11px Pretendard, sans-serif'; g.textBaseline = 'middle';
  for (let m = Math.ceil(lo); m <= Math.floor(hi); m++) {
    const isC = ((m % 12) + 12) % 12 === 0;
    const white = [0, 2, 4, 5, 7, 9, 11].includes(((m % 12) + 12) % 12);
    g.strokeStyle = isC ? C.gridC : C.grid; g.lineWidth = 1;
    g.beginPath(); g.moveTo(left, Math.round(y(m)) + 0.5); g.lineTo(w, Math.round(y(m)) + 0.5); g.stroke();
    if (white && (hi - lo <= 26 || isC)) { g.fillStyle = isC ? '#c3c8d8' : C.text; g.fillText(noteName(m), 4, y(m)); }
  }
  return y;
}

function roundRect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// 끝난 뒤 전체 그림. view: { start, span, cursor }
export function drawReport(canvas, rep, view) {
  const { g, w, h } = fit(canvas);
  const regH = 16, plotH = h - regH - 18;
  const bars = barsOf(rep);
  const [lo, hi] = heightRange(rep, bars);
  g.save();
  g.beginPath(); g.rect(0, 0, w, plotH); g.clip();
  const y = grid(g, w, plotH, lo, hi);
  const left = 34, pps = (w - left) / view.span;
  const x = (t) => left + (t - view.start) * pps;
  const noteH = Math.max(5, (plotH / (hi - lo)) * 0.72);
  // 음 막대: 판정 색
  const labels = view.span <= 14;
  g.font = '600 11px Pretendard, sans-serif'; g.textBaseline = 'bottom';
  for (const n of bars) {
    const x1 = x(n.s), x2 = x(n.e);
    if (x2 < left || x1 > w) continue;
    const bx = Math.max(left, x1), bw = Math.max(2, x2 - bx);
    g.fillStyle = gradeFill(n.grade);
    roundRect(g, bx, y(n.m) - noteH / 2, bw, noteH, 3);
    g.fill();
    if (labels && n.grade && bw >= 34) { g.fillStyle = GRADE[n.grade].color; g.fillText(GRADE[n.grade].ko, bx + 2, y(n.m) - noteH / 2 - 2); }
  }
  // 내 목소리 선
  const f0 = rep.userF0, hop = rep.hop;
  const i0 = Math.max(0, Math.floor(view.start / hop)), i1 = Math.min(f0.length, Math.ceil((view.start + view.span) / hop) + 1);
  g.strokeStyle = C.voice; g.lineWidth = 2; g.lineJoin = 'round';
  g.beginPath();
  let pen = false;
  for (let i = i0; i < i1; i++) {
    if (!(f0[i] > 0)) { pen = false; continue; }
    const xx = x(i * hop), yy = y(hzToMidi(f0[i]));
    if (xx < left) { pen = false; continue; }
    if (pen) g.lineTo(xx, yy); else { g.moveTo(xx, yy); pen = true; }
  }
  g.stroke();
  g.restore();
  // 진성·가성 띠
  g.fillStyle = '#0c0d12'; g.fillRect(0, plotH, w, regH + 18);
  for (const n of rep.userNotes) {
    if (n.chest == null) continue;
    const x1 = Math.max(left, x(n.s)), x2 = x(n.e);
    if (x2 < left || x1 > w) continue;
    g.fillStyle = n.chest >= 0.65 ? C.chest : n.chest <= 0.35 ? C.falsetto : C.mix;
    g.fillRect(x1, plotH + 2, Math.max(1, x2 - x1), regH - 4);
  }
  // 시간 눈금
  g.fillStyle = C.text; g.font = '11px Pretendard, sans-serif'; g.textBaseline = 'alphabetic';
  const step = view.span <= 12 ? 1 : view.span <= 30 ? 5 : 10;
  for (let t = Math.ceil(view.start / step) * step; t < view.start + view.span; t += step) {
    const xx = x(t);
    if (xx < left) continue;
    g.fillText(`${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, xx + 2, h - 4);
    g.fillStyle = C.gridC; g.fillRect(xx, plotH + regH, 1, 5); g.fillStyle = C.text;
  }
  if (view.cursor != null) {
    const xx = x(view.cursor);
    if (xx >= left && xx <= w) { g.fillStyle = C.cursor; g.fillRect(Math.round(xx), 0, 1.5, plotH + regH); }
  }
}

// 구간 띠(전체 길이를 한 줄로): 구간별 색
export function drawOverview(canvas, rep, view) {
  const { g, w, h } = fit(canvas);
  g.fillStyle = C.bg; g.fillRect(0, 0, w, h);
  const D = rep.durationSec || 1;
  for (const s of rep.sections) {
    const v = rep.mode === 'ref' ? s.okRate : s.absDev != null ? 1 - Math.min(1, s.absDev / 35) : null;
    g.fillStyle = v == null ? C.missed : v >= 0.8 ? C.ref : v >= 0.6 ? C.near : C.off;
    g.globalAlpha = 0.75;
    g.fillRect((s.s / D) * w, 4, Math.max(2, ((s.e - s.s) / D) * w), h - 8);
  }
  g.globalAlpha = 1;
  g.strokeStyle = '#fff'; g.lineWidth = 1.5;
  g.strokeRect((view.start / D) * w + 0.75, 1, Math.max(4, (view.span / D) * w - 1.5), h - 2);
}

// 퍼펙트 음정처럼 흘러가는 다시 보기. st: { t, center }
export function drawReplay(canvas, rep, st) {
  const { g, w, h } = fit(canvas);
  const span = 16, lo = st.center - span / 2, hi = st.center + span / 2;
  const y = grid(g, w, h, lo, hi);
  const left = 34, before = 3, after = 5, pps = (w - left) / (before + after);
  const nowX = left + before * pps;
  const x = (tt) => nowX + (tt - st.t) * pps;
  const noteH = Math.max(8, (h / span) * 0.72);
  const bars = barsOf(rep);
  for (const n of bars) {
    const x1 = x(n.s), x2 = x(n.e);
    if (x2 < left || x1 > w) continue;
    const yy = y(n.m) - noteH / 2;
    // 아직 안 온 부분: 옅은 막대
    g.fillStyle = 'rgba(200,206,224,0.28)';
    roundRect(g, Math.max(left, x1), yy, Math.max(3, x2 - Math.max(left, x1)), noteH, 4); g.fill();
    // 지나간 부분: 판정 색으로 채움
    if (x1 < nowX) {
      const fx2 = Math.min(x2, nowX);
      g.fillStyle = gradeFill(n.grade, 0.85);
      roundRect(g, Math.max(left, x1), yy, Math.max(2, fx2 - Math.max(left, x1)), noteH, 4); g.fill();
    }
  }
  // 지금 선
  g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(nowX, 0); g.lineTo(nowX, h); g.stroke();
  // 내 목소리(지금까지)
  const f0 = rep.userF0, hop = rep.hop;
  const i0 = Math.max(0, Math.floor((st.t - before) / hop)), i1 = Math.min(f0.length, Math.floor(st.t / hop));
  g.strokeStyle = C.voice; g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath();
  let pen = false, last = null;
  for (let i = i0; i < i1; i++) {
    if (!(f0[i] > 0)) { pen = false; continue; }
    const xx = x(i * hop), yy = y(hzToMidi(f0[i]));
    if (pen) g.lineTo(xx, yy); else { g.moveTo(xx, yy); pen = true; }
    last = { x: xx, y: yy, i };
  }
  g.stroke();
  if (last && i1 - last.i < 4) { g.fillStyle = C.voice; g.beginPath(); g.arc(last.x, last.y, 6, 0, Math.PI * 2); g.fill(); }
  // 판정 글자: 음이 끝난 직후 0.9초 동안 떠올랐다 사라짐
  g.textAlign = 'center'; g.textBaseline = 'bottom';
  for (const n of bars) {
    if (!n.grade) continue;
    const age = st.t - n.e;
    if (age < 0 || age > 0.9) continue;
    g.globalAlpha = 1 - age / 0.9;
    g.font = `800 ${n.grade === 'perfect' ? 18 : 15}px Pretendard, sans-serif`;
    g.fillStyle = GRADE[n.grade].color;
    g.fillText(GRADE[n.grade].ko, Math.max(left + 30, Math.min(w - 30, x(n.e))), y(n.m) - noteH / 2 - 4 - age * 18);
  }
  g.globalAlpha = 1; g.textAlign = 'left';
}

// 연습실 그림: 목표 음(가운데 띠)과 내 목소리 선. st: { now, trail:[{t, midi}], target, center, tol }
export function drawDrill(canvas, st) {
  const { g, w, h } = fit(canvas);
  const span = 8, lo = st.center - span / 2, hi = st.center + span / 2;
  const y = grid(g, w, h, lo, hi);
  const left = 34, pps = (w - left) / 6, nowX = left + (w - left) * 0.8;
  if (st.target != null) {
    const tol = (st.tol || 15) / 100;
    g.fillStyle = 'rgba(95,212,196,0.16)';
    g.fillRect(left, y(st.target + 0.35), w - left, y(st.target - 0.35) - y(st.target + 0.35));
    g.fillStyle = 'rgba(95,212,196,0.38)';
    g.fillRect(left, y(st.target + tol), w - left, y(st.target - tol) - y(st.target + tol));
    g.strokeStyle = C.ref; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(left, y(st.target)); g.lineTo(w, y(st.target)); g.stroke();
  }
  g.strokeStyle = C.voice; g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
  let prev = null;
  for (const p of st.trail) {
    const xx = nowX + (p.t - st.now) * pps;
    if (xx < left || p.midi == null) { prev = null; continue; }
    const yy = y(p.midi);
    if (prev && p.t - prev.t < 0.15 && Math.abs(p.midi - prev.midi) < 4) { g.beginPath(); g.moveTo(prev.x, prev.y); g.lineTo(xx, yy); g.stroke(); }
    prev = { x: xx, y: yy, t: p.t, midi: p.midi };
  }
  if (prev && st.now - prev.t < 0.2) { g.fillStyle = C.voice; g.beginPath(); g.arc(prev.x, prev.y, 6, 0, Math.PI * 2); g.fill(); }
}

// 부르는 동안(퍼펙트 음정처럼): 원곡 막대가 오른쪽에서 다가오고, 지금 선에 닿을 때 부르면 된다.
// st: { now, trail:[{x: 시각, midi}], notes:[{s,e,midi,grade,at}]|null, shift, lo, hi, combo }
export function drawStage(canvas, st) {
  const { g, w, h } = fit(canvas);
  const y = grid(g, w, h, st.lo, st.hi);
  const left = 34, before = 3, after = 4.5, pps = (w - left) / (before + after);
  const nowX = left + before * pps;
  const x = (t) => nowX + (t - st.now) * pps;
  const noteH = Math.max(7, (h / (st.hi - st.lo)) * 0.7);
  if (st.notes) {
    for (const n of st.notes) {
      const x1 = x(n.s), x2 = x(n.e);
      if (x2 < left || x1 > w) continue;
      const m = n.midi + st.shift, bx = Math.max(left, x1), bw = Math.max(3, x2 - bx);
      const judged = n.grade && n.grade !== 'skip';
      g.fillStyle = judged ? gradeFill(n.grade, 0.85) : n.s <= st.now ? 'rgba(220,226,240,0.55)' : 'rgba(170,176,196,0.42)';
      roundRect(g, bx, y(m) - noteH / 2, bw, noteH, 3); g.fill();
      if (!judged) { g.strokeStyle = 'rgba(230,234,245,0.35)'; g.lineWidth = 1; g.stroke(); }
    }
  }
  // 지금 선과 위쪽 점
  g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(nowX, 6); g.lineTo(nowX, h); g.stroke();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(nowX, 6, 4, 0, Math.PI * 2); g.fill();
  // 내 목소리 선
  g.strokeStyle = C.voice; g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
  let prev = null;
  for (const p of st.trail) {
    const xx = x(p.x);
    if (xx < left || p.midi == null) { prev = null; continue; }
    const yy = y(p.midi);
    if (prev && p.x - prev.t < 0.15 && Math.abs(p.midi - prev.midi) < 3) { g.beginPath(); g.moveTo(prev.x, prev.y); g.lineTo(xx, yy); g.stroke(); }
    prev = { x: xx, y: yy, t: p.x, midi: p.midi };
  }
  if (prev && st.now - prev.t < 0.25) { g.fillStyle = C.voice; g.beginPath(); g.arc(prev.x, prev.y, 6, 0, Math.PI * 2); g.fill(); }
  // 판정 글자
  if (st.notes) {
    g.textAlign = 'center'; g.textBaseline = 'bottom';
    for (const n of st.notes) {
      if (!n.grade || n.grade === 'skip' || n.at == null) continue;
      const age = st.now - n.at;
      if (age < 0 || age > 0.9) continue;
      g.globalAlpha = 1 - age / 0.9;
      g.font = `800 ${n.grade === 'perfect' ? 18 : 15}px Pretendard, sans-serif`;
      g.fillStyle = GRADE[n.grade].color;
      g.fillText(GRADE[n.grade].ko, Math.max(left + 30, Math.min(w - 30, x(n.e))), y(n.midi + st.shift) - noteH / 2 - 4 - age * 18);
    }
    g.globalAlpha = 1; g.textAlign = 'left';
  }
  if (st.combo >= 3) { g.font = '800 20px Pretendard, sans-serif'; g.fillStyle = C.voice; g.textBaseline = 'top'; g.fillText(`${st.combo} 콤보`, left + 10, 10); }
}
