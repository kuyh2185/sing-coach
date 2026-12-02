// 마이크·탭 소리·녹음·재생을 맡는다.
import { pitchConfig, livePitch } from './dsp.js';

export class AudioIO {
  constructor() {
    this.ctx = null; this.node = null;
    this.micStream = null; this.micSrc = null;
    this.tabStream = null; this.tabSrc = null;
    this.rec = null;
    this.ring = new Float32Array(4096);
    this.onLevel = null; // ({mic, tab, f0, t})
    this.onTabEnded = null;
    this.playing = null;
  }

  get sr() { return this.ctx.sampleRate; }

  async ensure() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      await this.ctx.audioWorklet.addModule('js/recorder-worklet.js');
      this.node = new AudioWorkletNode(this.ctx, 'recorder', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [1] });
      const mute = this.ctx.createGain();
      mute.gain.value = 0;
      this.node.connect(mute).connect(this.ctx.destination);
      this.cfg = pitchConfig(this.ctx.sampleRate);
      this.node.port.onmessage = (e) => this.chunk(e.data);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  chunk(c) {
    const rms = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / a.length); };
    this.ring.copyWithin(0, c.mic.length);
    this.ring.set(c.mic, this.ring.length - c.mic.length);
    const lp = this.micSrc ? livePitch(this.ring, this.cfg) : { f0: 0 };
    const micLevel = rms(c.mic), tabLevel = rms(c.tab);
    if (this.rec) {
      if (this.rec.startFrame == null) this.rec.startFrame = c.frame;
      this.rec.mic.push(c.mic); this.rec.tab.push(c.tab);
      this.rec.samples += c.mic.length;
      if (tabLevel > this.rec.tabPeak) this.rec.tabPeak = tabLevel;
      if (micLevel > this.rec.micPeak) this.rec.micPeak = micLevel;
    }
    if (this.onLevel) this.onLevel({ mic: micLevel, tab: tabLevel, f0: lp.f0 > 0 && micLevel > 0.004 ? lp.f0 : 0, ctxTime: (c.frame + c.mic.length) / this.sr });
  }

  async listMics() {
    const d = await navigator.mediaDevices.enumerateDevices();
    return d.filter((x) => x.kind === 'audioinput');
  }

  async openMic(deviceId) {
    await this.ensure();
    this.closeMic();
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
    if (deviceId) audio.deviceId = { exact: deviceId };
    this.micStream = await navigator.mediaDevices.getUserMedia({ audio });
    this.micSrc = this.ctx.createMediaStreamSource(this.micStream);
    this.micSrc.connect(this.node, 0, 0);
    return this.micStream.getAudioTracks()[0].getSettings();
  }
  closeMic() {
    if (this.micSrc) this.micSrc.disconnect();
    if (this.micStream) this.micStream.getTracks().forEach((t) => t.stop());
    this.micSrc = this.micStream = null;
  }
  useMicStream(stream) { // 시험용: 만들어 둔 소리를 마이크처럼 꽂는다
    this.closeMic();
    this.micStream = stream;
    this.micSrc = this.ctx.createMediaStreamSource(stream);
    this.micSrc.connect(this.node, 0, 0);
  }

  // 탭 소리 공유. current=true면 이 탭, 아니면 사용자가 다른 탭을 고른다. 버튼을 누른 직후에 불러야 한다.
  async openTab(current) {
    this.closeTab();
    const opts = {
      video: { displaySurface: 'browser', frameRate: 1, width: 320, height: 180 },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
      systemAudio: 'exclude', surfaceSwitching: 'exclude',
    };
    if (current) { opts.preferCurrentTab = true; opts.selfBrowserSurface = 'include'; }
    else opts.selfBrowserSurface = 'exclude';
    const stream = await navigator.mediaDevices.getDisplayMedia(opts);
    if (!stream.getAudioTracks().length) {
      stream.getTracks().forEach((t) => t.stop());
      const err = new Error('no-audio');
      err.code = 'no-audio';
      throw err;
    }
    await this.ensure();
    this.tabStream = stream;
    this.tabSrc = this.ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    this.tabSrc.connect(this.node, 0, 1);
    stream.getAudioTracks()[0].addEventListener('ended', () => { this.closeTab(); if (this.onTabEnded) this.onTabEnded(); });
    return stream;
  }
  closeTab() {
    if (this.tabSrc) this.tabSrc.disconnect();
    if (this.tabStream) this.tabStream.getTracks().forEach((t) => t.stop());
    this.tabSrc = this.tabStream = null;
  }
  get tabOn() { return !!this.tabStream; }
  get micOn() { return !!this.micStream; }

  startRec() { this.rec = { mic: [], tab: [], samples: 0, startFrame: null, tabPeak: 0, micPeak: 0 }; }
  get recSec() { return this.rec ? this.rec.samples / this.sr : 0; }
  // 녹음 시작 시각(오디오 시계, 초)
  get recStart() { return this.rec && this.rec.startFrame != null ? this.rec.startFrame / this.sr : null; }
  stopRec() {
    const r = this.rec;
    this.rec = null;
    if (!r) return null;
    const cat = (list) => { const o = new Float32Array(r.samples); let p = 0; for (const a of list) { o.set(a, p); p += a.length; } return o; };
    return { mic: cat(r.mic), tab: cat(r.tab), sr: this.sr, startSec: (r.startFrame || 0) / this.sr, tabPeak: r.tabPeak, micPeak: r.micPeak };
  }

  // 소리 조각 재생. when: 오디오 시계 기준 시작 시각(없으면 지금). 반환: 실제 시작 시각
  // extra: 같은 시각에 함께 틀 소리들 [{samples, gain}] (다시 보기에서 노래 소리를 같이 틀 때)
  play(samples, { offset = 0, duration, when, onEnd, gain = 1, extra = [] } = {}) {
    this.stopPlay();
    const toBuf = (x) => (x instanceof AudioBuffer ? x : (() => { const b = this.ctx.createBuffer(1, x.length, this.sr); b.copyToChannel(x, 0); return b; })());
    const t = when ?? this.ctx.currentTime + 0.06;
    const mk = (x, gn) => {
      const src = this.ctx.createBufferSource();
      src.buffer = toBuf(x);
      const g = this.ctx.createGain();
      g.gain.value = gn;
      src.connect(g).connect(this.ctx.destination);
      src.start(t, Math.max(0, offset), duration);
      return src;
    };
    const src = mk(samples, gain);
    const others = extra.map((e) => mk(e.samples, e.gain ?? 1));
    src.onended = () => { if (this.playing && this.playing.src === src) { for (const o of this.playing.others) { try { o.stop(); } catch (e) { /* 끝남 */ } } this.playing = null; } if (onEnd) onEnd(); };
    this.playing = { src, others, t, offset };
    return t;
  }
  stopPlay() {
    if (this.playing) {
      for (const s of [this.playing.src, ...(this.playing.others || [])]) { try { s.onended = null; s.stop(); } catch (e) { /* 이미 끝남 */ } }
      this.playing = null;
    }
  }
  // 지금 재생 중인 위치(초). 재생 중이 아니면 null
  get playPos() { return this.playing ? this.playing.offset + Math.max(0, this.ctx.currentTime - this.playing.t) : null; }

  async decodeFile(file) {
    await this.ensure();
    return this.ctx.decodeAudioData(await file.arrayBuffer());
  }
}

export function monoOf(buf) {
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels;
  }
  return out;
}

// ---------- 지연 맞추기 ----------
// 짧은 "딱" 소리를 여러 번 내고, 마이크와 탭 소리에 각각 언제 잡히는지 잰다.
export async function measureLatency(io, { count = 8, gap = 0.45, gain = 1, onStep } = {}) {
  const sr = io.sr;
  const click = new Float32Array(Math.round(sr * 0.006));
  let seed = 1234;
  for (let i = 0; i < click.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; click[i] = ((seed / 4294967296) * 2 - 1) * 0.7 * (1 - i / click.length); }
  const total = Math.round(sr * (count * gap + 0.8));
  const train = new Float32Array(total);
  const sched = [];
  for (let k = 0; k < count; k++) { const at = Math.round(sr * (0.3 + k * gap)); sched.push(at); train.set(click, at); }
  io.startRec();
  await new Promise((r) => setTimeout(r, 250));
  const t0 = io.play(train, { gain });
  if (onStep) onStep('딱 소리를 재는 중…');
  await new Promise((r) => setTimeout(r, (total / sr) * 1000 + 500));
  const rec = io.stopRec();
  const base = Math.round((t0 - rec.startSec) * sr); // 녹음 안에서 재생이 시작된 표본
  const find = (sig) => {
    const delays = [];
    let snrMin = Infinity;
    for (const at of sched) {
      const a = base + at - Math.round(sr * 0.02), b = Math.min(sig.length, base + at + Math.round(sr * 0.42));
      if (a < 0 || b <= a) continue;
      let peak = 0, sum = 0;
      for (let i = a; i < b; i++) { const v = Math.abs(sig[i]); if (v > peak) peak = v; sum += v; }
      const avg = sum / (b - a);
      snrMin = Math.min(snrMin, peak / (avg + 1e-9));
      let first = -1;
      for (let i = a; i < b; i++) if (Math.abs(sig[i]) >= peak * 0.5) { first = i; break; }
      delays.push(((first - (base + at)) / sr) * 1000);
    }
    if (delays.length < count - 2) return null;
    const s = delays.slice().sort((x, y) => x - y);
    const med = s[s.length >> 1];
    const dev = s.map((v) => Math.abs(v - med)).sort((x, y) => x - y)[s.length >> 1];
    return { ms: med, jitter: dev, snr: snrMin, ok: dev < 12 && snrMin > 8 };
  };
  return { mic: find(rec.mic), tab: rec.tabPeak > 0.001 ? find(rec.tab) : null };
}
