// 음정 그림 두 가지: 부르는 동안의 실시간 그림, 끝난 뒤의 전체 그림.
import { noteName, hzToMidi } from './dsp.js';

export const C = {
  bg: '#12141b', grid: '#232736', gridC: '#343a50', text: '#8d93a8',
  voice: '#ffb454', ref: '#5fd4c4', near: '#ffd166', off: '#ff6b6b', missed: '#4a5068',
  chest: '#ff9f5a', mix: '#c79bff', falsetto: '#7cc4ff', cursor: '#ffffff',
};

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

// 부르는 동안. st: { now, trail:[{t, midi, hit}], guide:[{s,e,midi}]|null, guideNow, center }
export function drawLive(canvas, st) {
  const { g, w, h } = fit(canvas);
  const span = 20, lo = st.center - span / 2, hi = st.center + span / 2;
  const y = grid(g, w, h, lo, hi);
  const pps = (w - 34) / 8, nowX = 34 + (w - 34) * 0.38;
  // 저장된 멜로디(노래방 음정 막대)
  if (st.guide) {
    const noteH = Math.max(6, (h / span) * 0.7);
    for (const n of st.guide) {
      const x1 = nowX + (n.s - st.guideNow) * pps, x2 = nowX + (n.e - st.guideNow) * pps;
      if (x2 < 34 || x1 > w) continue;
      const m = n.midi + st.guideShift;
      g.fillStyle = x2 < nowX ? 'rgba(95,212,196,0.28)' : 'rgba(95,212,196,0.6)';
      roundRect(g, Math.max(34, x1), y(m) - noteH / 2, Math.max(3, x2 - Math.max(34, x1)), noteH, 4);
      g.fill();
    }
  }
  // 지금 선
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(nowX + 0.5, 0); g.lineTo(nowX + 0.5, h); g.stroke();
  // 내 목소리
  g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
  let prev = null;
  for (const p of st.trail) {
    const x = nowX + (p.t - st.now) * pps;
    if (x < 30) { prev = null; continue; }
    if (p.midi == null) { prev = null; continue; }
    const yy = y(p.midi);
    if (prev && p.t - prev.t < 0.12 && Math.abs(p.midi - prev.midi) < 3) {
      g.strokeStyle = p.hit === false ? C.off : p.hit === true ? C.ref : C.voice;
      g.beginPath(); g.moveTo(prev.x, prev.y); g.lineTo(x, yy); g.stroke();
    }
    prev = { x, y: yy, t: p.t, midi: p.midi };
  }
  if (prev && st.now - prev.t < 0.15) { g.fillStyle = C.voice; g.beginPath(); g.arc(prev.x, prev.y, 6, 0, Math.PI * 2); g.fill(); }
}

function roundRect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// 끝난 뒤 전체 그림. view: { start, span, cursor }
export function drawReport(canvas, rep, view) {
  const { g, w, h } = fit(canvas);
  const regH = 16, plotH = h - regH - 18;
  const oct = 12 * (rep.octaveShift || 0);
  let lo = 200, hi = 0;
  for (const n of rep.userNotes) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); }
  if (rep.refNotes && rep.mode === 'ref') for (const n of rep.refNotes) { lo = Math.min(lo, n.midi + oct); hi = Math.max(hi, n.midi + oct); }
  if (lo > hi) { lo = 55; hi = 67; }
  lo -= 2.5; hi += 2.5;
  g.save();
  g.beginPath(); g.rect(0, 0, w, plotH); g.clip();
  const y = grid(g, w, plotH, lo, hi);
  const left = 34, pps = (w - left) / view.span;
  const x = (t) => left + (t - view.start) * pps;
  const noteH = Math.max(5, (plotH / (hi - lo)) * 0.72);
  // 원곡 멜로디 막대
  if (rep.refNotes && rep.mode === 'ref') {
    const sh = rep.drawShiftSec || 0;
    for (const n of rep.refNotes) {
      const x1 = x(n.s + sh), x2 = x(n.e + sh);
      if (x2 < left || x1 > w) continue;
      g.fillStyle = n.status === 'ok' ? 'rgba(95,212,196,0.55)' : n.status === 'near' ? 'rgba(255,209,102,0.6)' : n.status === 'off' ? 'rgba(255,107,107,0.6)' : 'rgba(74,80,104,0.7)';
      roundRect(g, Math.max(left, x1), y(n.midi + oct) - noteH / 2, Math.max(2, x2 - Math.max(left, x1)), noteH, 3);
      g.fill();
    }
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
