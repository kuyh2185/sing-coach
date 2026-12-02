// 귀로 비교할 음을 직접 만들어 낸다. 사인파보다 사람 "아—" 소리에 가까운 배음을 써서
// 목소리로 따라 내기 쉽게 했다(악기 소리를 목소리로 옮기는 걸 어려워하는 사람이 많다).
import { midiToHz } from './dsp.js';

let wave = null;
let live = [];
function vowelWave(ctx) {
  if (wave) return wave;
  const amps = [0, 1, 0.75, 0.55, 0.42, 0.3, 0.22, 0.15, 0.1, 0.07, 0.05, 0.035, 0.025];
  const real = new Float32Array(amps.length), imag = new Float32Array(amps);
  wave = ctx.createPeriodicWave(real, imag);
  return wave;
}

// notes: [{midi, cents?, dur?}] 를 차례로 들려준다. 반환: 끝나는 시각(오디오 시계)
export function playTones(ctx, notes, { gap = 0.18, gain = 0.22, at } = {}) {
  stopTones();
  let t = at ?? ctx.currentTime + 0.05;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 3200; lp.Q.value = 0.5;
  lp.connect(ctx.destination);
  for (const n of notes) {
    const dur = n.dur ?? 1.2;
    const o = ctx.createOscillator();
    o.setPeriodicWave(vowelWave(ctx));
    o.frequency.value = midiToHz(n.midi + (n.cents || 0) / 100);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.04);
    g.gain.setValueAtTime(gain, t + dur - 0.09);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(lp);
    o.start(t); o.stop(t + dur + 0.02);
    live.push(o);
    t += dur + gap;
  }
  return t - gap;
}
export function stopTones() {
  for (const o of live) { try { o.stop(); } catch (e) { /* 이미 끝남 */ } }
  live = [];
}

// 메트로놈처럼 짧게 "틱"
export function tick(ctx, at, hi = false) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = hi ? 1600 : 1100;
  g.gain.setValueAtTime(0.18, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.06);
  o.connect(g).connect(ctx.destination);
  o.start(at); o.stop(at + 0.07);
}
