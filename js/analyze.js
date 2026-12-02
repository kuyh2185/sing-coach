// 한 번 부른 녹음을 통째로 분석해 리포트 숫자를 만든다. 화면과 무관(Node 시험에서도 그대로 씀).
import { HOP, hzToMidi, median, percentile, mean, stdev, clamp, foldCents, trackPitch, harmonicFeatures, segmentNotes } from './dsp.js';

const MS = HOP * 1000; // 프레임 하나 = 10ms

// ---------- 진성·가성 ----------
// 배음이 기음보다 얼마나 센지(richness, dB)로 본다. 기준을 잡았으면 그 사람의 진성·가성 가운데 값을 경계로 쓴다.
export function chestness(feat, model) {
  const thr = model && model.kind === 'cal' ? model.thr : 1.5;
  const slope = model && model.kind === 'cal' ? model.slope : 1 / 3;
  return 1 / (1 + Math.exp(-(feat.richness - thr) * slope));
}

// 진성 표본·가성 표본으로 사용자 전용 기준을 만든다.
export function fitRegisterModel(chest, falsetto) {
  const a = chest.map((f) => f.richness), b = falsetto.map((f) => f.richness);
  const ma = median(a), mb = median(b);
  const sd = Math.sqrt((stdev(a) ** 2 + stdev(b) ** 2) / 2) + 0.5;
  const diff = ma - mb;
  return {
    kind: 'cal', thr: (ma + mb) / 2, slope: clamp(5 / Math.max(diff, 0.1), 0.15, 1),
    sep: diff / sd, chestRich: ma, falsettoRich: mb,
    chestMidi: median(chest.map((f) => f.midi)), falsettoMidi: median(falsetto.map((f) => f.midi)),
  };
}

// 음높이 선에서 소리가 안정된 프레임마다 배음 모양을 읽는다.
export function registerFeatures(track, from = 0, to = track.f0.length, every = 2) {
  const out = [];
  const { f0, conf, xd, srd } = track;
  for (let i = Math.max(1, from); i < Math.min(to, f0.length - 1); i += every) {
    if (!(f0[i] > 0) || conf[i] < 0.6 || !(f0[i - 1] > 0) || !(f0[i + 1] > 0)) continue;
    const h = harmonicFeatures(xd, srd, i * HOP * srd, f0[i]);
    out.push({ i, midi: hzToMidi(f0[i]), richness: h.richness, h1h2: h.h1h2, aper: 1 - conf[i] });
  }
  return out;
}

// ---------- 작은 도구 ----------
function toMidi(f0, shift = 0, n = f0.length) {
  const m = new Float32Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const j = i - shift;
    if (j >= 0 && j < f0.length && f0[j] > 0) m[i] = hzToMidi(f0[j]);
  }
  return m;
}
const ramp = (v, full, zero) => clamp((zero - v) / (zero - full), 0, 1); // v<=full이면 1, v>=zero면 0
function wmean(vals, ws) {
  let s = 0, w = 0;
  for (let i = 0; i < vals.length; i++) { s += vals[i] * ws[i]; w += ws[i]; }
  return w ? s / w : NaN;
}

// 내 목소리가 원곡 멜로디보다 몇 프레임 뒤에 오는지(가장 잘 겹치는 밀림)
function bestLag(rMidi, uMidi, base, range) {
  const n = rMidi.length;
  const counts = [];
  for (let d = -range; d <= range; d++) {
    let c = 0;
    const sh = base + d;
    for (let i = 0; i < n; i++) {
      const r = rMidi[i];
      if (Number.isNaN(r)) continue;
      const j = i + sh;
      if (j < 0 || j >= n) continue;
      const u = uMidi[j];
      if (Number.isNaN(u)) continue;
      if (Math.abs(foldCents((u - r) * 100)) < 100) c++;
    }
    counts.push(c);
  }
  let best = -1, bi = range;
  for (let k = 0; k < counts.length; k++) {
    const sm = (counts[k - 1] ?? counts[k]) + counts[k] * 2 + (counts[k + 1] ?? counts[k]);
    const adj = sm * (1 - 0.0015 * Math.abs(k - range));
    if (adj > best) { best = adj; bi = k; }
  }
  return { delta: bi - range, agree: counts[bi] };
}

function sectionize(notes) {
  const out = [];
  let cur = null;
  notes.forEach((nt, k) => {
    if (!cur) { cur = { s: nt.s, e: nt.e, idx: [k] }; return; }
    const gap = nt.s - cur.e, len = nt.e - cur.s;
    if (gap >= 120 || (len > 1400 && gap >= 25) || len > 2200) { out.push(cur); cur = { s: nt.s, e: nt.e, idx: [k] }; }
    else { cur.e = nt.e; cur.idx.push(k); }
  });
  if (cur) out.push(cur);
  return out;
}

const KS_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KS_MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const KEY_KO = ['도(C)', '도#(C#)', '레(D)', '미♭(E♭)', '미(E)', '파(F)', '파#(F#)', '솔(G)', '라♭(A♭)', '라(A)', '시♭(B♭)', '시(B)'];
function corr(a, b) {
  const ma = mean(a), mb = mean(b);
  let n = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? n / Math.sqrt(da * db) : 0;
}

// 같은 높이(반음)끼리 묶어 음마다 얼마나 맞았는지. 약한 음을 콕 집어 말하려고 쓴다.
// items: [{m: 반음 번호, dev: 센트, w: 길이, s, e: 내 녹음 시각(초)}]
function noteStats(items, scoreOf, devTol = 25) {
  const groups = new Map();
  for (const it of items) { if (!groups.has(it.m)) groups.set(it.m, []); groups.get(it.m).push(it); }
  const byNote = [];
  for (const [m, g] of groups) {
    const w = g.map((x) => x.w);
    const gs = g.filter((x) => Math.abs(x.dev) <= 100);
    byNote.push({
      midi: m, n: g.length, w: w.reduce((a, b) => a + b, 0),
      meanDev: gs.length ? wmean(gs.map((x) => x.dev), gs.map((x) => x.w)) : 0,
      score: Math.round(100 * wmean(g.map((x) => scoreOf(x.dev)), w)),
      worst: g.slice().sort((a, b) => Math.abs(b.dev) - Math.abs(a.dev)).slice(0, 3).map((x) => ({ s: x.s, e: x.e, dev: x.dev })),
    });
  }
  byNote.sort((a, b) => a.midi - b.midi);
  const bad = (b) => (100 - b.score) * Math.sqrt(b.w);
  const weakNotes = byNote.filter((b) => b.n >= 2 && (b.score < 70 || Math.abs(b.meanDev) >= devTol)).sort((a, b) => bad(b) - bad(a)).slice(0, 4);
  return { byNote, weakNotes };
}

export const GRADES = ['perfect', 'great', 'good', 'miss'];
// 판정 모음: 개수, 가장 길게 이어진 콤보, 퍼펙트 비율
function judgeSummary(list) {
  const out = { perfect: 0, great: 0, good: 0, miss: 0, total: 0, maxCombo: 0 };
  let combo = 0;
  for (const x of list) {
    if (!x.grade) continue;
    out[x.grade]++; out.total++;
    if (x.grade === 'miss') combo = 0; else { combo++; if (combo > out.maxCombo) out.maxCombo = combo; }
  }
  out.rate = out.total ? (out.perfect + 0.8 * out.great + 0.5 * out.good) / out.total : 0;
  return out.total >= 5 ? out : null;
}

// ---------- 호흡 ----------
// 쉬지 않고 이어 부른 덩어리(프레이즈)를 찾고, 끝이 무너지는지·멜로디 중간에서 숨을 쉬는지 본다.
function breathStats({ track, uMidi, userNotes, refNotes, rMidi, S, mode }) {
  const n = uMidi.length;
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) db[i] = 20 * Math.log10(track.rms[i] + 1e-9);
  const phrases = [];
  let ps = -1, last = -1;
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(uMidi[i])) continue;
    if (ps < 0) ps = i;
    else if (i - last >= 25) { phrases.push({ s: ps, e: last + 1 }); ps = i; }
    last = i;
  }
  if (ps >= 0) phrases.push({ s: ps, e: last + 1 });
  const ph = phrases.filter((x) => x.e - x.s >= 60);
  if (ph.length < 3) return null;
  const lens = ph.map((x) => (x.e - x.s) * HOP);
  const out = { phrases: ph.length, longestSec: Math.max(...lens), medianSec: median(lens), weakEnds: [], longPhrases: 0 };

  // 긴 프레이즈의 끝: 마지막 0.4초가 앞부분보다 많이 작아지고 숨소리가 섞이거나, 마지막 음이 처지면 "숨이 모자라 무너진 끝"
  for (const p of ph) {
    if (p.e - p.s < 250) continue;
    out.longPhrases++;
    const body = [], tail = [], cb = [], ct = [];
    const cut = p.s + Math.floor((p.e - p.s) * 0.7);
    for (let i = p.s; i < p.e; i++) {
      if (Number.isNaN(uMidi[i])) continue;
      if (i < cut) { body.push(db[i]); cb.push(track.conf[i]); } else if (i >= p.e - 40) { tail.push(db[i]); ct.push(track.conf[i]); }
    }
    if (body.length < 30 || tail.length < 10) continue;
    const drop = median(body) - median(tail), confDrop = mean(cb) - mean(ct);
    const lastNote = userNotes.filter((u) => u.e <= p.e + 2 && u.e > p.s).pop();
    const droop = !!(lastNote && lastNote.droop);
    if (droop || (drop > 9 && confDrop > 0.1)) out.weakEnds.push({ s: p.s * HOP, e: p.e * HOP, droop, dropDb: drop });
  }
  out.weakEndRate = out.longPhrases >= 3 ? out.weakEnds.length / out.longPhrases : null;

  // 프레이즈 앞쪽과 뒤쪽의 음정 차이: 뒤로 갈수록 낮아지면 숨이 빠지면서 처지는 것
  const early = [], late = [];
  const inPhrase = (t) => ph.find((p) => t >= p.s && t < p.e);
  const place = (t, dev, w) => {
    const p = inPhrase(t);
    if (!p || p.e - p.s < 200 || Math.abs(dev) > 100) return;
    ((t - p.s) / (p.e - p.s) < 0.6 ? early : late).push({ dev, w });
  };
  if (mode === 'ref') { for (const x of refNotes) if (x.status && x.status !== 'missed') place(Math.round((x.s + x.e) / 2) + S, x.dev, x.e - x.s); }
  else for (const x of userNotes) if (x.gridDev != null) place(Math.round((x.s + x.e) / 2), x.gridDev, x.e - x.s);
  if (early.length >= 6 && late.length >= 6) out.lateDrop = wmean(late.map((x) => x.dev), late.map((x) => x.w)) - wmean(early.map((x) => x.dev), early.map((x) => x.w));

  // 긴 음에서 소리 크기가 출렁이는 정도(dB, 크레셴도처럼 고르게 바뀌는 건 빼고)
  const lw = [];
  for (const u of userNotes) {
    if (u.e - u.s < 60) continue;
    const xs = [], ys = [];
    for (let i = u.s + 8; i < u.e - 8; i++) if (!Number.isNaN(uMidi[i])) { xs.push(i); ys.push(db[i]); }
    if (ys.length < 30) continue;
    const mx = mean(xs), my = mean(ys);
    let sxy = 0, sxx = 0;
    for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
    const sl = sxx ? sxy / sxx : 0;
    lw.push(stdev(ys.map((y, i) => y - my - sl * (xs[i] - mx))));
  }
  out.loudWobble = lw.length >= 3 ? median(lw) : null;

  if (mode === 'ref') {
    // 원곡은 이어지는데 내가 끊고 숨을 쉰 곳
    out.midBreaths = [];
    for (let k = 1; k < phrases.length; k++) {
      const gs = phrases[k - 1].e, ge = phrases[k].s;
      if (ge - gs < 20 || ge - gs > 120) continue;
      let v = 0, t = 0;
      for (let i = gs; i < ge; i++) { const j = i - S; if (j < 0 || j >= n) continue; t++; if (!Number.isNaN(rMidi[j])) v++; }
      if (t && v / t >= 0.8) out.midBreaths.push({ t: gs * HOP, len: (ge - gs) * HOP });
    }
    // 긴 음을 끝까지 못 채우고 먼저 끊은 곳
    out.cutShort = [];
    let longSung = 0;
    for (const x of refNotes) {
      if (x.e - x.s < 60 || !x.status || x.status === 'missed') continue;
      longSung++;
      if (x.lastV >= 0 && x.e + S - x.lastV > 25) out.cutShort.push({ s: (x.s + S) * HOP, e: (x.e + S) * HOP, midi: x.target, shortSec: (x.e + S - x.lastV) * HOP });
    }
    out.longRef = longSung;
    out.cutRate = longSung >= 4 ? out.cutShort.length / longSung : null;
  }
  return out;
}

// ---------- 본 분석 ----------
// inp: { mic, sr, ref?, refF0?, refOffsetSec?, latencyMs?, registerModel?, extractMelody?, progress? }
export async function analyzeSession(inp) {
  const { mic, sr, ref = null, refOffsetSec = 0, latencyMs = null, registerModel = null, extractMelody = null } = inp;
  const progress = inp.progress || (() => {});

  progress('내 목소리 음높이를 읽고 있어요', 0.03);
  const track = trackPitch(mic, sr, { progress: (p) => progress('내 목소리 음높이를 읽고 있어요', 0.03 + 0.37 * p) });
  const n = track.f0.length;
  const uMidi = toMidi(track.f0);
  const userNotes = segmentNotes(uMidi, { minFrames: 8 });

  let refF0 = inp.refF0 || null;
  if (!refF0 && ref && extractMelody) {
    progress('노래에서 멜로디를 뽑고 있어요', 0.42);
    refF0 = await extractMelody(ref, sr);
  }
  progress('음정·박자를 비교하고 있어요', 0.8);

  const calibrated = latencyMs != null;
  const L0 = Math.round((latencyMs || 0) / MS);
  const rep = { hop: HOP, durationSec: n * HOP, mode: 'free', calibrated, latencyMs: latencyMs ?? null };
  rep.userF0 = track.f0;

  // ----- 원곡 멜로디와 비교 -----
  let refNotes = null, rMidi = null, S = 0;
  if (refF0) {
    rMidi = toMidi(refF0, Math.round(refOffsetSec / HOP), n);
    refNotes = segmentNotes(rMidi, { minFrames: 10 });
    const lag = bestLag(rMidi, uMidi, L0, calibrated ? 30 : 50);
    let refVoiced = 0;
    for (let i = 0; i < n; i++) if (!Number.isNaN(rMidi[i])) refVoiced++;
    rep.refVoicedSec = refVoiced * HOP;
    if (refNotes.length >= 5 && lag.agree >= 80) {
      rep.mode = 'ref';
      S = L0 + lag.delta;
      rep.biasFrames = lag.delta;
    } else {
      rep.refFailed = refNotes.length < 5 ? 'no-melody' : 'no-match';
    }
    const rf = new Float32Array(n);
    for (let i = 0; i < n; i++) rf[i] = Number.isNaN(rMidi[i]) ? 0 : 440 * Math.pow(2, (rMidi[i] - 69) / 12);
    rep.refF0 = rf;
  }

  // ----- 사용자 음마다: 흔들림·비브라토·끝 처짐·끌어올림 -----
  for (let k = 0; k < userNotes.length; k++) {
    const nt = userNotes[k];
    const len = nt.e - nt.s;
    const prevEnd = k ? userNotes[k - 1].e : -999;
    nt.afterGap = nt.s - prevEnd >= 5;
    if (nt.afterGap && len >= 15) {
      const head = [];
      for (let i = nt.s; i < nt.s + 6; i++) if (!Number.isNaN(uMidi[i])) head.push(uMidi[i]);
      if (head.length >= 3 && median(head) - nt.midi < -0.6) nt.scoop = true;
    }
    if (len < 45) continue;
    const xs = [], ys = [];
    for (let i = nt.s + 8; i < nt.e - 5; i++) if (!Number.isNaN(uMidi[i])) { xs.push(i); ys.push((uMidi[i] - nt.midi) * 100); }
    if (ys.length < 25) continue;
    const mx = mean(xs), my = mean(ys);
    let sxy = 0, sxx = 0;
    for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
    const slope = sxx ? sxy / sxx : 0;
    const resid = ys.map((y, i) => y - my - slope * (xs[i] - mx));
    const sm = resid.map((v, i) => (resid[i - 1] ?? v) / 4 + v / 2 + (resid[i + 1] ?? v) / 4);
    const cross = [];
    for (let i = 1; i < sm.length; i++) if ((sm[i - 1] < 0) !== (sm[i] < 0)) cross.push(xs[i]);
    const halves = [];
    for (let i = 1; i < cross.length; i++) halves.push(cross[i] - cross[i - 1]);
    const dur = (xs[xs.length - 1] - xs[0]) * HOP;
    const rate = cross.length >= 2 ? (cross.length - 1) / 2 / ((cross[cross.length - 1] - cross[0]) * HOP) : 0;
    const sd = stdev(resid);
    const regular = halves.length >= 3 ? stdev(halves) / mean(halves) : 9;
    nt.long = true;
    nt.trend = slope * (xs[xs.length - 1] - xs[0]);
    if (cross.length >= 4 && rate >= 4 && rate <= 8.5 && sd * 1.414 >= 12 && regular < 0.5) { nt.vib = true; nt.vibHz = rate; nt.vibExtent = sd * 1.414; }
    else nt.wobble = sd;
    if (len >= 60 && nt.trend < -30) nt.droop = true;
  }

  // ----- 진성·가성 -----
  const feats = registerFeatures(track);
  {
    let p = 0;
    for (const nt of userNotes) {
      const cs = [];
      while (p < feats.length && feats[p].i < nt.s + 2) p++;
      let q = p;
      while (q < feats.length && feats[q].i < nt.e - 2) { cs.push(chestness(feats[q], registerModel)); q++; }
      if (cs.length >= 2) nt.chest = median(cs);
    }
  }

  // ----- 원곡 음마다: 맞음/살짝/틀림/안 부름 + 시작 시각 차이 -----
  if (rep.mode === 'ref') {
    const onsets = userNotes.map((u) => u.s);
    const octs = [];
    for (let k = 0; k < refNotes.length; k++) {
      const nt = refNotes[k];
      const len = nt.e - nt.s;
      const trim = Math.min(3, Math.floor(len * 0.15));
      const a = nt.s + S + trim, b = nt.e + S - trim;
      const devs = [], raw = [];
      let tot = 0, lastV = -1;
      for (let i = a; i < b; i++) {
        if (i < 0 || i >= n) continue;
        tot++;
        if (!Number.isNaN(uMidi[i])) { devs.push(foldCents((uMidi[i] - nt.midi) * 100)); octs.push(Math.round((uMidi[i] - nt.midi) / 12)); raw.push(uMidi[i]); lastV = i; }
      }
      nt.cov = tot ? devs.length / tot : 0;
      nt.lastV = lastV;
      nt.gapBefore = k ? nt.s - refNotes[k - 1].e : 999;
      if (nt.cov < 0.35) { nt.status = 'missed'; continue; }
      nt.dev = median(devs);
      // 이 음을 내가 실제로 낸 옥타브로 옮긴 목표음. 원곡 추출이 옥타브를 잘못 잡아도 이름이 엉뚱해지지 않는다.
      nt.sungMidi = median(raw);
      nt.target = nt.midi + 12 * Math.round((nt.sungMidi - nt.midi) / 12);
      const ad = Math.abs(nt.dev);
      nt.status = ad <= 35 ? 'ok' : ad <= 70 ? 'near' : 'off';
      // 박자: 이 음에 해당하는 내 음의 시작을 찾는다
      let bu = -1, bd = 26;
      for (let j = 0; j < onsets.length; j++) {
        const d = Math.abs(onsets[j] - (nt.s + S));
        if (d < bd && Math.abs(foldCents((userNotes[j].midi - nt.midi) * 100)) < 150) { bd = d; bu = j; }
      }
      if (bu >= 0) nt.onsetRaw = (onsets[bu] - nt.s - L0) * MS;
    }
    rep.octaveShift = octs.length ? median(octs) : 0;
    for (const nt of refNotes) if (nt.target == null) nt.target = nt.midi + 12 * rep.octaveShift;
    // 내가 부르던 동안(앞뒤 1.5초 안에 내 목소리가 있던 곳)의 음만 판정 대상. 전주·간주는 뺀다.
    const near = new Uint8Array(n);
    {
      let lastOn = -1e9;
      for (let i = 0; i < n; i++) { if (!Number.isNaN(uMidi[i])) lastOn = i; if (i - lastOn <= 150) near[i] = 1; }
      lastOn = 1e9;
      for (let i = n - 1; i >= 0; i--) { if (!Number.isNaN(uMidi[i])) lastOn = i; if (lastOn - i <= 150) near[i] = 1; }
    }
    for (const nt of refNotes) {
      const m = Math.round((nt.s + nt.e) / 2) + S;
      nt.inSong = nt.status !== 'missed' || (m >= 0 && m < n && near[m] === 1);
    }
  }

  // ----- 구간 -----
  const anchor = rep.mode === 'ref' ? refNotes : userNotes;
  const sections = sectionize(anchor);

  // ----- 점수: 음정 -----
  if (rep.mode === 'ref') {
    const sung = refNotes.filter((x) => x.status !== 'missed');
    const w = sung.map((x) => x.e - x.s);
    const scoreOf = (d) => { const a = Math.abs(d); return a <= 25 ? 1 : a <= 60 ? 1 - (0.5 * (a - 25)) / 35 : a <= 110 ? 0.5 - (0.5 * (a - 60)) / 50 : 0; };
    const totalRef = refNotes.reduce((s, x) => s + (x.e - x.s), 0) || 1;
    const share = (st) => wmean(sung.map((x) => (x.status === st ? 1 : 0)), w);
    const small = sung.filter((x) => Math.abs(x.dev) <= 100);
    const p = {
      score: Math.round(100 * wmean(sung.map((x) => scoreOf(x.dev)), w)),
      okRate: share('ok'), nearRate: share('near'), offRate: share('off'),
      coverage: w.reduce((s, v) => s + v, 0) / totalRef,
      meanDev: small.length ? wmean(small.map((x) => x.dev), small.map((x) => x.e - x.s)) : 0,
      flatRate: wmean(sung.map((x) => (x.dev < -35 ? 1 : 0)), w),
      sharpRate: wmean(sung.map((x) => (x.dev > 35 ? 1 : 0)), w),
      notes: sung.length, missed: refNotes.length - sung.length,
    };
    // 음역별(내가 낸 옥타브 기준의 목표음으로 아래·가운데·위)
    const heights = sung.map((x) => x.target);
    if (sung.length >= 12) {
      const t1 = percentile(heights, 1 / 3), t2 = percentile(heights, 2 / 3);
      const band = (lo, hi) => {
        const g = sung.filter((x) => x.target >= lo && x.target < hi);
        const gw = g.map((x) => x.e - x.s);
        const gs = g.filter((x) => Math.abs(x.dev) <= 100);
        if (!g.length) return null;
        const hs = g.map((x) => x.target);
        return { notes: g.length, score: Math.round(100 * wmean(g.map((x) => scoreOf(x.dev)), gw)), meanDev: gs.length ? wmean(gs.map((x) => x.dev), gs.map((x) => x.e - x.s)) : 0, from: Math.round(percentile(hs, 0.1)), to: Math.round(percentile(hs, 0.9)) };
      };
      p.bands = { low: band(-Infinity, t1), mid: band(t1, t2), high: band(t2, Infinity), cutHigh: Math.round(t2), cutLow: Math.round(t1) };
    }
    if (heights.length >= 4) p.songRange = { low: Math.round(percentile(heights, 0.05)), high: Math.round(percentile(heights, 0.95)) };
    Object.assign(p, noteStats(sung.map((x) => ({ m: Math.round(x.target), dev: x.dev, w: x.e - x.s, s: (x.s + S) * HOP, e: (x.e + S) * HOP })), scoreOf));
    rep.pitch = p;

    // ----- 점수: 박자 -----
    const on = refNotes.filter((x) => x.onsetRaw != null);
    if (on.length >= 8) {
      const raw = on.map((x) => x.onsetRaw);
      const med = median(raw);
      on.forEach((x) => { x.onsetDev = calibrated ? x.onsetRaw : x.onsetRaw - med; });
      const dv = on.map((x) => x.onsetDev);
      const rel = raw.map((v) => v - med);
      const spread = 1.4826 * median(rel.map((v) => Math.abs(v)));
      const ph = on.filter((x) => x.gapBefore >= 40);
      rep.rhythm = {
        score: Math.round(100 * mean(dv.map((v) => ramp(Math.abs(v), 50, 200)))),
        biasMs: calibrated ? med : null,
        spreadMs: spread,
        lateRate: dv.filter((v) => v > 80).length / dv.length,
        earlyRate: dv.filter((v) => v < -80).length / dv.length,
        phraseStartMs: ph.length >= 4 ? median(ph.map((x) => x.onsetDev)) : null,
        n: on.length,
      };
    } else rep.rhythm = null;

    // ----- 음마다 판정(퍼펙트·그레이트·굿·미스) -----
    for (const nt of refNotes) {
      if (!nt.inSong) { nt.grade = null; continue; }
      if (nt.status === 'missed') { nt.grade = 'miss'; continue; }
      const ad = Math.abs(nt.dev);
      let gi = ad <= 20 && nt.cov >= 0.6 ? 0 : ad <= 35 ? 1 : ad <= 60 ? 2 : 3;
      if (gi < 3 && nt.onsetDev != null && Math.abs(nt.onsetDev) > 150) gi = Math.min(2, gi + 1); // 많이 늦거나 빠르면 한 단계 내림
      nt.grade = GRADES[gi];
    }
    rep.judge = judgeSummary(refNotes);
  } else {
    // ----- 원곡 없이: 내 음들이 반음 눈금에 얼마나 잘 앉는지 -----
    const ns = userNotes.filter((x) => x.e - x.s >= 12);
    if (ns.length >= 6) {
      const w = ns.map((x) => x.e - x.s);
      const circ = (list, ws) => {
        let sx = 0, sy = 0;
        list.forEach((x, i) => { const a = ((x.midi - Math.round(x.midi)) * 100 / 100) * 2 * Math.PI; sx += Math.cos(a) * ws[i]; sy += Math.sin(a) * ws[i]; });
        return (Math.atan2(sy, sx) / (2 * Math.PI)) * 100;
      };
      const c0 = circ(ns, w);
      const fold100 = (c) => ((((c + 50) % 100) + 100) % 100) - 50;
      ns.forEach((x) => { x.gridDev = fold100((x.midi - Math.round(x.midi)) * 100 - c0); });
      const absDev = wmean(ns.map((x) => Math.abs(x.gridDev)), w);
      // 키 찾기
      const hist = new Array(12).fill(0);
      ns.forEach((x) => { hist[(((Math.round(x.midi - c0 / 100)) % 12) + 12) % 12] += x.e - x.s; });
      let bk = { r: -2 };
      for (let k = 0; k < 12; k++) {
        const rot = hist.map((_, i) => hist[(i + k) % 12]);
        const a = corr(rot, KS_MAJ), b = corr(rot, KS_MIN);
        if (a > bk.r) bk = { r: a, k, minor: false };
        if (b > bk.r) bk = { r: b, k, minor: true };
      }
      // 뒤로 갈수록 전체 음이 내려가거나 올라가는지
      let drift = null;
      const secs = sections.filter((s) => s.idx.length >= 4);
      if (secs.length >= 3) {
        let prev = null;
        const offs = [];
        for (const s of secs) {
          const g = s.idx.map((i) => userNotes[i]).filter((x) => x.e - x.s >= 12);
          if (g.length < 3) continue;
          let o = circ(g, g.map((x) => x.e - x.s));
          if (prev != null) { while (o - prev > 50) o -= 100; while (o - prev < -50) o += 100; }
          offs.push(o); prev = o;
        }
        if (offs.length >= 3) drift = offs[offs.length - 1] - offs[0];
      }
      rep.pitch = { free: true, score: Math.round(100 * ramp(absDev, 9, 30)), absDev, tuning: c0, drift, key: `${KEY_KO[bk.k]} ${bk.minor ? '단조' : '장조'}`, keyConf: bk.r, notes: ns.length };
      const freeScore = (d) => { const a = Math.abs(d); return a <= 10 ? 1 : a <= 30 ? 1 - (a - 10) / 20 : 0; };
      Object.assign(rep.pitch, noteStats(ns.map((x) => ({ m: Math.round(x.midi - c0 / 100), dev: x.gridDev, w: x.e - x.s, s: x.s * HOP, e: x.e * HOP })), freeScore, 18));
      const hs = ns.map((x) => Math.round(x.midi - c0 / 100));
      rep.pitch.songRange = { low: Math.round(percentile(hs, 0.05)), high: Math.round(percentile(hs, 0.95)) };
      for (const x of ns) { const a = Math.abs(x.gridDev); x.grade = a <= 10 ? 'perfect' : a <= 18 ? 'great' : a <= 30 ? 'good' : 'miss'; }
      rep.judge = judgeSummary(userNotes);
    } else rep.pitch = null;
    rep.rhythm = null;
  }

  // ----- 점수: 안정성 -----
  const longs = userNotes.filter((x) => x.long);
  if (longs.length >= 3) {
    const wob = longs.filter((x) => !x.vib).map((x) => x.wobble);
    const vibs = longs.filter((x) => x.vib);
    const droopRate = longs.filter((x) => x.droop).length / longs.length;
    const wm = wob.length ? median(wob) : null;
    rep.stability = {
      score: Math.round(clamp(100 * (wm == null ? 1 : ramp(wm, 8, 40)) - 25 * droopRate, 0, 100)),
      wobble: wm, longNotes: longs.length,
      vibRate: vibs.length / longs.length,
      vibHz: vibs.length ? median(vibs.map((x) => x.vibHz)) : null,
      vibExtent: vibs.length ? median(vibs.map((x) => x.vibExtent)) : null,
      droopRate,
    };
  } else rep.stability = null;
  const starts = userNotes.filter((x) => x.afterGap && x.e - x.s >= 15);
  rep.scoopRate = starts.length >= 6 ? starts.filter((x) => x.scoop).length / starts.length : null;
  rep.breath = breathStats({ track, uMidi, userNotes, refNotes, rMidi, S, mode: rep.mode });

  // ----- 진성·가성 요약 -----
  const rn = userNotes.filter((x) => x.chest != null);
  if (rn.length >= 5) {
    const tot = rn.reduce((s, x) => s + (x.e - x.s), 0);
    const part = (f) => rn.filter(f).reduce((s, x) => s + (x.e - x.s), 0) / tot;
    const chestN = rn.filter((x) => x.chest >= 0.65), falN = rn.filter((x) => x.chest <= 0.35);
    const r = {
      calibrated: !!(registerModel && registerModel.kind === 'cal'),
      chest: part((x) => x.chest >= 0.65), falsetto: part((x) => x.chest <= 0.35),
      highestChest: chestN.length ? percentile(chestN.map((x) => x.midi), 0.95) : null,
      lowestFalsetto: falN.length ? percentile(falN.map((x) => x.midi), 0.05) : null,
    };
    r.mix = Math.max(0, 1 - r.chest - r.falsetto);
    // 어느 높이부터 가성으로 넘어가는지
    if (r.chest >= 0.08 && r.falsetto >= 0.08) {
      const cand = [...new Set(rn.map((x) => Math.round(x.midi)))].sort((a, b) => a - b);
      let be = Infinity, bp = null;
      for (const p of cand) {
        const err = chestN.filter((x) => x.midi >= p).reduce((s, x) => s + (x.e - x.s), 0) + falN.filter((x) => x.midi < p).reduce((s, x) => s + (x.e - x.s), 0);
        if (err < be) { be = err; bp = p; }
      }
      const base = chestN.concat(falN).reduce((s, x) => s + (x.e - x.s), 0);
      if (bp != null && be / base < 0.25) r.flipMidi = bp;
      let flips = 0;
      for (let k = 1; k < rn.length; k++) {
        if (rn[k].s - rn[k - 1].e > 30) continue;
        const a = rn[k - 1].chest, b = rn[k].chest;
        if ((a >= 0.65 && b <= 0.35) || (a <= 0.35 && b >= 0.65)) flips++;
      }
      r.flips = flips;
    }
    rep.register = r;
  } else rep.register = null;

  // ----- 음역 -----
  if (userNotes.length >= 4) {
    const ms = userNotes.map((x) => x.midi);
    rep.range = { low: percentile(ms, 0.03), high: percentile(ms, 0.97) };
  }

  // ----- 구간별 -----
  rep.sections = sections.map((s) => {
    const o = { s: s.s * HOP, e: s.e * HOP };
    if (rep.mode === 'ref') {
      const g = s.idx.map((i) => refNotes[i]);
      const sung = g.filter((x) => x.status !== 'missed');
      const w = sung.map((x) => x.e - x.s);
      o.notes = g.length; o.sung = sung.length;
      o.okRate = sung.length ? wmean(sung.map((x) => (x.status === 'ok' ? 1 : x.status === 'near' ? 0.5 : 0)), w) : null;
      const sm = sung.filter((x) => Math.abs(x.dev) <= 100);
      o.meanDev = sm.length ? wmean(sm.map((x) => x.dev), sm.map((x) => x.e - x.s)) : null;
      const od = g.filter((x) => x.onsetDev != null).map((x) => x.onsetDev);
      o.onsetMs = od.length >= 2 ? median(od) : null;
    } else {
      const g = s.idx.map((i) => userNotes[i]).filter((x) => x.gridDev != null);
      o.notes = s.idx.length;
      o.absDev = g.length ? mean(g.map((x) => Math.abs(x.gridDev))) : null;
    }
    const un = userNotes.filter((x) => x.chest != null && x.s < s.e + S && x.e > s.s + S);
    const ut = un.reduce((a, x) => a + (x.e - x.s), 0);
    o.chest = ut ? un.reduce((a, x) => a + x.chest * (x.e - x.s), 0) / ut : null;
    return o;
  });

  rep.shiftSec = S * HOP; // 원곡 시각 → 내 녹음 시각으로 옮길 때 더하는 값
  rep.drawShiftSec = (calibrated ? L0 : S) * HOP; // 그림에서 원곡 막대를 옮기는 값(지연을 맞췄으면 늦게 부른 것이 그대로 보이게)
  rep.userNotes = userNotes.map((x) => ({ s: x.s * HOP, e: x.e * HOP, midi: x.midi, chest: x.chest ?? null, vib: !!x.vib, droop: !!x.droop, scoop: !!x.scoop, wobble: x.wobble ?? null, grade: x.grade ?? null, gridDev: x.gridDev ?? null }));
  rep.refNotes = refNotes ? refNotes.map((x) => ({ s: x.s * HOP, e: x.e * HOP, midi: x.midi, target: rep.mode === 'ref' ? x.target : x.midi, status: rep.mode === 'ref' ? x.status : null, grade: rep.mode === 'ref' ? x.grade ?? null : null, dev: x.dev ?? null, onsetDev: x.onsetDev ?? null })) : null;
  let sungSec = 0;
  for (const x of userNotes) sungSec += (x.e - x.s) * HOP;
  rep.sungSec = sungSec;
  progress('마무리하고 있어요', 0.98);
  return rep;
}
