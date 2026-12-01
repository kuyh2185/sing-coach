// 소리 분석의 바닥 계산들. 브라우저와 Node 양쪽에서 그대로 쓴다(화면·마이크에 기대지 않음).

export const HOP = 0.01; // 음높이 선의 시간 간격(초)

export const hzToMidi = (f) => 69 + 12 * Math.log2(f / 440);
export const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const KO = ['도', '도#', '레', '레#', '미', '파', '파#', '솔', '솔#', '라', '라#', '시'];
export function noteName(midi) {
  const m = Math.round(midi);
  return NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
}
// 노래방식 표기: C4 = 2옥타브 도
export function noteKo(midi) {
  const m = Math.round(midi);
  return `${Math.floor(m / 12) - 3}옥타브 ${KO[((m % 12) + 12) % 12]}`;
}

export function median(arr) {
  if (!arr.length) return NaN;
  const a = Array.from(arr).sort((x, y) => x - y);
  const h = a.length >> 1;
  return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
}
export function percentile(arr, p) {
  if (!arr.length) return NaN;
  const a = Array.from(arr).sort((x, y) => x - y);
  const i = Math.min(a.length - 1, Math.max(0, (a.length - 1) * p));
  const lo = Math.floor(i), hi = Math.ceil(i);
  return a[lo] + (a[hi] - a[lo]) * (i - lo);
}
export const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
export function stdev(a) {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / (a.length - 1));
}
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// 센트 차이를 옥타브 안(-600~+600)으로 접는다. 한 옥타브 낮춰 부른 것은 틀린 게 아니므로.
export const foldCents = (c) => ((((c + 600) % 1200) + 1200) % 1200) - 600;

// ---------- FFT ----------
const fftTables = new Map();
function table(n) {
  let t = fftTables.get(n);
  if (t) return t;
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = Math.sin((2 * Math.PI * i) / n); }
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  t = { cos, sin, rev };
  fftTables.set(n, t);
  return t;
}
// 제자리 복소 FFT. re, im 길이는 2의 거듭제곱.
export function fft(re, im, inverse = false) {
  const n = re.length;
  const { cos, sin, rev } = table(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const wr = cos[k], wi = inverse ? sin[k] : -sin[k];
        const a = i + j, b = a + half;
        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

// 저역 통과 뒤 솎아내기
export function decimate(x, factor) {
  if (factor <= 1) return x;
  const taps = 24 * factor + 1, mid = (taps - 1) / 2, fc = 0.45 / factor;
  const h = new Float32Array(taps);
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const k = i - mid;
    const s = k === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * k) / (Math.PI * k);
    h[i] = s * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1)));
    sum += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  const n = Math.floor(x.length / factor);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const c = i * factor;
    let v = 0;
    const lo = Math.max(0, c - mid), hi = Math.min(x.length - 1, c + mid);
    for (let j = lo; j <= hi; j++) v += x[j] * h[j - c + mid];
    out[i] = v;
  }
  return out;
}

// ---------- 음높이 (YIN + 경로 고르기) ----------
export function pitchConfig(sr, { fmin = 65, fmax = 1100 } = {}) {
  const factor = Math.max(1, Math.floor(sr / 22000));
  const srd = sr / factor;
  const tauMax = Math.ceil(srd / fmin), tauMin = Math.max(2, Math.floor(srd / fmax));
  const W = Math.round(0.025 * srd);
  const N = W + tauMax;
  let size = 1; while (size < N) size <<= 1;
  return { factor, srd, tauMax, tauMin, W, N, size, re: new Float64Array(size), im: new Float64Array(size), re2: new Float64Array(size), im2: new Float64Array(size), dp: new Float64Array(tauMax + 2), cum: new Float64Array(N + 1) };
}

// xd[start .. start+N)에서 후보 주기들을 찾는다. 반환: {rms, cands:[{f, c}]} (c는 0에 가까울수록 주기가 뚜렷함)
export function yinFrame(xd, start, cfg, maxCands = 5) {
  const { W, N, size, tauMax, tauMin, re, im, re2, im2, dp, cum, srd } = cfg;
  re.fill(0); im.fill(0); re2.fill(0); im2.fill(0);
  let e = 0;
  cum[0] = 0;
  for (let i = 0; i < N; i++) {
    const j = start + i;
    const v = j >= 0 && j < xd.length ? xd[j] : 0;
    re2[i] = v;
    if (i < W) { re[i] = v; e += v * v; }
    cum[i + 1] = cum[i] + v * v;
  }
  const rms = Math.sqrt(e / W);
  if (rms < 1e-5) return { rms, cands: [] };
  fft(re, im); fft(re2, im2);
  for (let i = 0; i < size; i++) { // conj(A) * B
    const ar = re[i], ai = -im[i], br = re2[i], bi = im2[i];
    re[i] = ar * br - ai * bi; im[i] = ar * bi + ai * br;
  }
  fft(re, im, true); // re[tau] = sum_j x[j] x[j+tau]
  let run = 0;
  dp[0] = 1;
  for (let tau = 1; tau <= tauMax; tau++) {
    const d = Math.max(0, cum[W] + (cum[tau + W] - cum[tau]) - 2 * re[tau]);
    run += d;
    dp[tau] = run > 0 ? (d * tau) / run : 1;
  }
  const cands = [];
  for (let tau = Math.max(tauMin, 2); tau < tauMax; tau++) {
    const v = dp[tau];
    if (v < 0.6 && v <= dp[tau - 1] && v < dp[tau + 1]) {
      const a = dp[tau - 1], b = v, c2 = dp[tau + 1];
      const den = a - 2 * b + c2;
      const off = den > 1e-12 ? clamp((0.5 * (a - c2)) / den, -0.5, 0.5) : 0;
      cands.push({ tau: tau + off, c: Math.max(0, b - 0.25 * (a - c2) * off) });
    }
  }
  if (!cands.length) return { rms, cands };
  // 가장 짧은 주기의 뚜렷한 골을 기준으로, 그보다 긴 주기(한 옥타브 아래 등)에는 작은 벌점
  let base = null;
  for (const k of cands) if (k.c < 0.3) { base = k.tau; break; }
  for (const k of cands) {
    k.f = srd / k.tau;
    if (base && k.tau > base) k.c += 0.05 * Math.log2(k.tau / base);
  }
  cands.sort((p, q) => p.c - q.c);
  return { rms, cands: cands.slice(0, maxCands) };
}

// 녹음 전체의 음높이 선. 반환 f0[i]: i*HOP초의 Hz(소리 없으면 0), conf[i]: 0~1
export function trackPitch(x, sr, opts = {}) {
  const cfg = pitchConfig(sr, opts);
  const xd = decimate(x, cfg.factor);
  const n = Math.floor((x.length / sr) / HOP);
  const frames = new Array(n);
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const start = Math.round(i * HOP * cfg.srd) - (cfg.N >> 1);
    const fr = yinFrame(xd, start, cfg);
    frames[i] = fr.cands;
    rms[i] = fr.rms;
    if (opts.progress && i % 2000 === 0) opts.progress(i / n);
  }
  let maxRms = 0;
  for (let i = 0; i < n; i++) if (rms[i] > maxRms) maxRms = rms[i];
  const noise = n ? percentile(rms, 0.1) : 0;
  // 조용한 구간의 2.5배를 문턱으로 쓰되, 쉬지 않고 계속 부른 녹음에서는 문턱이 목소리까지 올라가지 않게 막는다
  const gate = Math.max(Math.min(noise * 2.5, maxRms * 0.1), maxRms * 0.012, 2e-4);

  // 비터비: 상태 = 후보들 + 무성(-1)
  const UNV = 0.22, SW = 0.08, K = 6;
  const cost = new Float32Array(n * K).fill(Infinity);
  const back = new Int8Array(n * K).fill(-1);
  for (let i = 0; i < n; i++) {
    const cs = frames[i];
    const quiet = rms[i] < gate ? 1 : 0;
    for (let s = 0; s < K; s++) {
      const isU = s === K - 1;
      if (!isU && s >= cs.length) continue;
      const emit = isU ? UNV : cs[s].c + quiet;
      if (i === 0) { cost[s] = emit; continue; }
      const prev = frames[i - 1];
      let best = Infinity, bi = -1;
      for (let p = 0; p < K; p++) {
        const pc = cost[(i - 1) * K + p];
        if (pc === Infinity) continue;
        const pU = p === K - 1;
        let tr;
        if (isU && pU) tr = 0;
        else if (isU !== pU) tr = SW;
        else tr = 0.04 * Math.min(12, Math.abs(12 * Math.log2(cs[s].f / prev[p].f)));
        if (pc + tr < best) { best = pc + tr; bi = p; }
      }
      cost[i * K + s] = best + emit;
      back[i * K + s] = bi;
    }
  }
  const f0 = new Float32Array(n), conf = new Float32Array(n);
  if (n) {
    let s = 0, b = Infinity;
    for (let k = 0; k < K; k++) if (cost[(n - 1) * K + k] < b) { b = cost[(n - 1) * K + k]; s = k; }
    for (let i = n - 1; i >= 0; i--) {
      if (s !== K - 1 && s < frames[i].length) { f0[i] = frames[i][s].f; conf[i] = clamp(1 - frames[i][s].c, 0, 1); }
      s = back[i * K + s];
      if (s < 0) s = K - 1;
    }
  }
  return { f0, conf, rms, xd, srd: cfg.srd, gate };
}

// 실시간용: 가장 최근 소리 조각 하나의 음높이
export function livePitch(buf, cfg) {
  const xd = cfg.factor > 1 ? decimate(buf, cfg.factor) : buf;
  const fr = yinFrame(xd, xd.length - cfg.N, cfg, 2);
  if (!fr.cands.length || fr.cands[0].c > 0.2) return { f0: 0, rms: fr.rms };
  return { f0: fr.cands[0].f, rms: fr.rms, conf: 1 - fr.cands[0].c };
}

// ---------- 배음 모양 (진성·가성 추정용) ----------
const hann = new Map();
function hannWin(n) {
  let w = hann.get(n);
  if (!w) { w = new Float64Array(n); for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)); hann.set(n, w); }
  return w;
}
const hfRe = new Float64Array(2048), hfIm = new Float64Array(2048);
// center 표본 주변의 스펙트럼에서 배음 세기를 읽는다.
// richness: 2~6배음 에너지 / 기음 에너지(dB). 클수록 배음이 풍부(진성 쪽).
// h1h2: 기음 - 2배음(dB). 클수록 기음만 두드러짐(가성 쪽).
export function harmonicFeatures(xd, srd, center, f0) {
  const n = 2048, w = hannWin(n);
  const start = Math.round(center) - (n >> 1);
  for (let i = 0; i < n; i++) {
    const j = start + i;
    hfRe[i] = (j >= 0 && j < xd.length ? xd[j] : 0) * w[i];
    hfIm[i] = 0;
  }
  fft(hfRe, hfIm);
  const bin = srd / n;
  const amp2 = (k) => {
    const c = (k * f0) / bin;
    const half = Math.max(2, 0.03 * c);
    const lo = Math.max(1, Math.floor(c - half)), hi = Math.min(n / 2 - 1, Math.ceil(c + half));
    let m = 0;
    for (let b = lo; b <= hi; b++) { const p = hfRe[b] * hfRe[b] + hfIm[b] * hfIm[b]; if (p > m) m = p; }
    return m;
  };
  const a1 = amp2(1) + 1e-18;
  let upper = 0;
  for (let k = 2; k <= 6; k++) if (k * f0 < srd * 0.48) upper += amp2(k);
  const a2 = amp2(2) + 1e-18;
  return { richness: 10 * Math.log10((upper + 1e-18) / a1), h1h2: 10 * Math.log10(a1 / a2) };
}

// ---------- 음 나누기 ----------
// midi[i]: 프레임별 음높이(반음 단위, 소리 없으면 NaN). 반환: [{s, e, midi}] (s, e는 프레임 번호, e는 끝 다음)
export function segmentNotes(midi, { minFrames = 8, maxGap = 5, split = 0.8, splitFrames = 4 } = {}) {
  const notes = [];
  let cur = null, gap = 0, pend = [];
  const close = (endIdx) => {
    if (!cur) return;
    cur.e = endIdx;
    if (cur.vals.length >= minFrames) {
      const v = cur.vals;
      const a = Math.floor(v.length * 0.15), b = Math.max(a + 1, Math.ceil(v.length * 0.85));
      notes.push({ s: cur.s, e: cur.e, midi: median(v.slice(a, b)) });
    }
    cur = null; pend = [];
  };
  const refOf = (c) => median(c.vals.slice(-15));
  for (let i = 0; i < midi.length; i++) {
    const m = midi[i];
    if (Number.isNaN(m)) {
      gap++;
      if (cur && gap > maxGap) close(i - gap + 1);
      continue;
    }
    gap = 0;
    if (!cur) { cur = { s: i, vals: [m], last: i }; continue; }
    if (Math.abs(m - refOf(cur)) > split) {
      pend.push({ i, m });
      const spread = pend.length >= splitFrames ? Math.max(...pend.map((p) => p.m)) - Math.min(...pend.map((p) => p.m)) : Infinity;
      if (pend.length >= splitFrames && spread < split * 1.5) {
        const first = pend[0].i, keep = pend;
        close(first);
        cur = { s: first, vals: keep.map((p) => p.m), last: i };
        pend = [];
      } else if (pend.length > 14) { // 계속 미끄러지는 소리: 새 음으로 다시 시작
        const first = pend[0].i, keep = pend;
        close(first);
        cur = { s: first, vals: keep.map((p) => p.m), last: i };
        pend = [];
      }
    } else {
      if (pend.length) { for (const p of pend) cur.vals.push(p.m); pend = []; }
      cur.vals.push(m);
      cur.last = i;
    }
  }
  close(midi.length - gap);
  return notes;
}
