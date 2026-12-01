// 시험용 합성 소리: 반주가 섞인 "노래"와, 일부러 틀리게 부르는 "사용자 목소리"를 만든다.
// 정답(음높이·시작 시각·진성/가성)을 알고 있으므로 분석 결과와 숫자로 비교할 수 있다.

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// 100 BPM 4/4, C장조 안에서 걷는 멜로디. 반환: [{start, dur, midi}]
export function makeMelody({ seed = 7, bars = 16, bpm = 100, low = 57, high = 72 } = {}) {
  const r = rng(seed);
  const beat = 60 / bpm;
  const scale = [0, 2, 4, 5, 7, 9, 11];
  const pitches = [];
  for (let m = low; m <= high; m++) if (scale.includes(m % 12)) pitches.push(m);
  let idx = Math.floor(pitches.length / 2);
  const notes = [];
  let t = 2 * beat; // 전주 두 박
  const end = bars * 4 * beat;
  while (t < end - 2 * beat) {
    const x = r();
    const len = x < 0.45 ? 0.5 : x < 0.8 ? 1 : x < 0.93 ? 2 : 3; // 박 단위
    if (r() < 0.14) { t += len * beat; continue; } // 쉼
    let step = Math.floor(r() * 5) - 2;
    if (r() < 0.12) step *= 2;
    if (step === 0 && r() < 0.6) step = r() < 0.5 ? 1 : -1;
    idx = Math.max(0, Math.min(pitches.length - 1, idx + step));
    notes.push({ start: t, dur: len * beat * 0.92, midi: pitches[idx] });
    t += len * beat;
  }
  return notes;
}

// 사람 목소리 비슷한 소리. tilt가 클수록 배음이 빨리 줄어든다(가성 쪽).
// notes: [{start, dur, midi, cents?, tilt?, breath?}]
export function renderVoice(notes, sr, totalSec, { seed = 3, gain = 0.25, vibrato = true, formants = [[700, 110, 1], [1150, 120, 0.6], [2700, 180, 0.35]] } = {}) {
  const r = rng(seed);
  const out = new Float32Array(Math.ceil(totalSec * sr));
  for (const n of notes) {
    const f0base = midiToHz(n.midi + (n.cents || 0) / 100);
    const tilt = n.tilt ?? 1.0;
    const breath = n.breath ?? 0.01;
    const s0 = Math.floor(n.start * sr);
    const len = Math.floor(n.dur * sr);
    let phase = r() * Math.PI * 2;
    const vibRate = 5.3 + r() * 0.6;
    const vibDepth = vibrato && n.dur > 0.55 ? (n.vib ?? 28) : 0; // 센트
    const maxH = Math.max(1, Math.min(40, Math.floor((sr * 0.45) / f0base)));
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const vibOn = Math.min(1, Math.max(0, (t - 0.25) / 0.2));
      const cents = vibDepth * vibOn * Math.sin(2 * Math.PI * vibRate * t) + (n.slide ? n.slide * Math.max(0, 1 - t / 0.12) : 0) + (n.droop ? n.droop * Math.max(0, (t - n.dur * 0.6) / (n.dur * 0.4)) : 0);
      const f0 = f0base * Math.pow(2, cents / 1200);
      phase += (2 * Math.PI * f0) / sr;
      let v = 0;
      for (let k = 1; k <= maxH; k++) {
        const fk = k * f0;
        let fg = 0.05;
        for (const [fc, bw, g] of formants) fg += g / (1 + Math.pow((fk - fc) / bw, 2));
        v += Math.pow(k, -tilt) * fg * Math.sin(k * phase);
      }
      const att = Math.min(1, t / 0.03);
      const rel = Math.min(1, (n.dur - t) / 0.05);
      const env = Math.max(0, Math.min(att, rel));
      const j = s0 + i;
      if (j >= 0 && j < out.length) out[j] += gain * env * (v + breath * (r() * 2 - 1) * 3);
    }
  }
  return out;
}

// 피아노 비슷한 화음 + 베이스 + 드럼
export function renderBacking(sr, totalSec, { seed = 11, bpm = 100, gain = 0.5 } = {}) {
  const r = rng(seed);
  const out = new Float32Array(Math.ceil(totalSec * sr));
  const beat = 60 / bpm;
  const prog = [[48, 52, 55], [43, 47, 50], [45, 48, 52], [41, 45, 48]]; // C G Am F
  const bars = Math.ceil(totalSec / (4 * beat));
  const pluck = (startSec, midi, dur, g, harm = 6, decay = 3) => {
    const f = midiToHz(midi);
    const s0 = Math.floor(startSec * sr);
    const len = Math.floor(dur * sr);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let v = 0;
      for (let k = 1; k <= harm; k++) v += Math.sin(2 * Math.PI * f * k * t) / (k * k) * Math.exp(-t * decay * (1 + k * 0.3));
      const j = s0 + i;
      if (j < out.length) out[j] += g * v * Math.min(1, t / 0.004);
    }
  };
  for (let b = 0; b < bars; b++) {
    const ch = prog[b % prog.length];
    const t0 = b * 4 * beat;
    for (let q = 0; q < 4; q++) {
      for (const m of ch) pluck(t0 + q * beat, m + 12, beat * 0.95, gain * 0.16);
      pluck(t0 + q * beat, ch[0] - 12, beat * 0.9, gain * 0.3, 4, 2);
      // 킥(1·3박)과 하이햇(8분)
      if (q % 2 === 0) {
        const s0 = Math.floor((t0 + q * beat) * sr);
        for (let i = 0; i < sr * 0.12; i++) {
          const t = i / sr;
          const j = s0 + i;
          if (j < out.length) out[j] += gain * 0.5 * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-t * 40)) * t) * Math.exp(-t * 30);
        }
      }
      for (let h = 0; h < 2; h++) {
        const s0 = Math.floor((t0 + (q + h * 0.5) * beat) * sr);
        let prev = 0;
        for (let i = 0; i < sr * 0.04; i++) {
          const w = r() * 2 - 1;
          const hp = w - prev; prev = w;
          const j = s0 + i;
          if (j < out.length) out[j] += gain * 0.08 * hp * Math.exp(-(i / sr) * 90);
        }
      }
    }
  }
  return out;
}

export function mix(a, b, gb = 1) {
  const n = Math.max(a.length, b.length);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = (a[i] || 0) + gb * (b[i] || 0);
  return o;
}

export function addNoise(x, level = 0.002, seed = 5) {
  const r = rng(seed);
  const o = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) o[i] = x[i] + level * (r() * 2 - 1);
  return o;
}

// 16비트 모노 WAV 바이트
export function wavBytes(x, sr) {
  const buf = Buffer.alloc(44 + x.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + x.length * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  return buf;
}
