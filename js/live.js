// 부르는 동안의 실시간 판정. 원곡 막대(guide: [{s, e, midi}] 노래 시각)를 알고 있을 때,
// 마이크 음높이가 들어올 때마다 그 시각의 막대에 담아 두었다가, 막대가 끝나면 바로 판정한다.
// 기준은 끝난 뒤 리포트와 같다: 퍼펙트 ±20, 그레이트 ±35, 굿 ±60센트, 많이 늦으면 한 단계 내림.
import { median, mean, foldCents } from './dsp.js';

const scoreOf = (d) => { const a = Math.abs(d); return a <= 25 ? 1 : a <= 60 ? 1 - (0.5 * (a - 25)) / 35 : a <= 110 ? 0.5 - (0.5 * (a - 60)) / 50 : 0; };
const ramp = (v, full, zero) => Math.max(0, Math.min(1, (zero - v) / (zero - full)));

export function makeLiveJudge(guide) {
  const notes = guide.map((n) => ({ s: n.s, e: n.e, midi: n.midi, devs: [], tot: 0, onset: null, grade: null, at: null }));
  const voiced = []; // 목소리가 난 노래 시각들(최근 것만)
  let k0 = 0; // 아직 판정 안 된 첫 막대
  const st = { perfect: 0, great: 0, good: 0, miss: 0, judged: 0, total: notes.length, combo: 0, maxCombo: 0, pitch: null, rhythm: null, overall: null };
  const pScores = [], rScores = [];

  // t: 내가 부른 소리가 해당하는 노래 시각(지연을 뺀 값), midi: 음높이(없으면 null)
  function push(t, midi) {
    if (midi != null) { voiced.push(t); if (voiced.length > 400) voiced.shift(); }
    for (let k = k0; k < notes.length; k++) {
      const n = notes[k];
      if (n.s - 0.25 > t) break;
      if (t > n.e) continue;
      const len = n.e - n.s;
      const inBody = t >= n.s + Math.min(0.06, len * 0.15) && t <= n.e - Math.min(0.04, len * 0.1);
      if (inBody) { n.tot++; if (midi != null) n.devs.push(foldCents((midi - n.midi) * 100)); }
      if (midi != null && n.onset == null && t <= n.s + 0.5 && Math.abs(foldCents((midi - n.midi) * 100)) < 150) n.onset = t - n.s;
    }
  }

  // 노래 시각 t까지 끝난 막대를 판정한다. 반환: 새로 판정된 막대들
  function update(t) {
    const out = [];
    while (k0 < notes.length && notes[k0].e + 0.08 < t) {
      const n = notes[k0++];
      const active = voiced.some((v) => v >= n.s - 1.5 && v <= n.e + 0.05);
      if (!active) { n.grade = 'skip'; continue; } // 안 부르던 때(전주·간주)는 세지 않는다
      st.judged++;
      const cov = n.tot ? n.devs.length / n.tot : 0;
      if (cov < 0.35 || n.devs.length < 1) n.grade = 'miss';
      else {
        n.dev = median(n.devs);
        const ad = Math.abs(n.dev);
        let gi = ad <= 20 && cov >= 0.6 ? 0 : ad <= 35 ? 1 : ad <= 60 ? 2 : 3;
        if (gi < 3 && n.onset != null && Math.abs(n.onset) > 0.15 && n.e - n.s > 0.3) gi = Math.min(2, gi + 1);
        n.grade = ['perfect', 'great', 'good', 'miss'][gi];
        pScores.push(scoreOf(n.dev));
        if (n.onset != null) rScores.push(ramp(Math.abs(n.onset * 1000), 60, 220));
      }
      st[n.grade]++;
      if (n.grade === 'miss') st.combo = 0; else { st.combo++; st.maxCombo = Math.max(st.maxCombo, st.combo); }
      n.at = t;
      out.push(n);
    }
    if (pScores.length) st.pitch = Math.round(100 * mean(pScores));
    if (rScores.length >= 3) st.rhythm = Math.round(100 * mean(rScores));
    if (st.pitch != null) st.overall = Math.round(st.rhythm != null ? 0.7 * st.pitch + 0.3 * st.rhythm : st.pitch);
    return out;
  }

  return { notes, stats: st, push, update };
}
