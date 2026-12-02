// 화면 흐름: 처음 → 부르기 → 분석 → 리포트, 그리고 기록·보정 창.
import { AudioIO, monoOf, measureLatency } from './audio.js';
import { HOP, hzToMidi, noteKo, noteName, segmentNotes, median } from './dsp.js';
import { fitRegisterModel } from './analyze.js';
import { coach, mmss } from './coach.js';
import { drawLive, drawReport, drawOverview, drawReplay, barsOf, GRADE } from './draw.js';
import { data, save, getMelody, putMelody } from './store.js';
import { makePractice, DRILLS, THEORY } from './practice.js';
import { playTones, stopTones } from './tone.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const io = new AudioIO();
const canCapture = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) && !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

// ---------- 분석 워커 ----------
const worker = new Worker('js/worker.js', { type: 'module' });
let rpcId = 0;
const pending = new Map();
worker.onmessage = (e) => {
  const m = e.data, p = pending.get(m.id);
  if (!p) return;
  if (m.progress != null) { if (p.onProgress) p.onProgress(m.text, m.progress); return; }
  pending.delete(m.id);
  if (m.error) p.rej(new Error(m.error)); else p.res(m);
};
worker.onerror = (e) => { for (const p of pending.values()) p.rej(new Error(e.message || '분석 워커 오류')); pending.clear(); };
function call(msg, transfer = [], onProgress) {
  return new Promise((res, rej) => { const id = ++rpcId; pending.set(id, { res, rej, onProgress }); worker.postMessage({ ...msg, id }, transfer); });
}

// ---------- 상태 ----------
const S = {
  view: 'home', src: 'yt', rec: false, starting: false,
  yt: { player: null, videoId: null, title: '', map: [], guide: null, error: null, last: null },
  file: { buffer: null, mono: null, name: '', t0: 0 },
  trail: [], center: 60, guideShift: 0, silentTab: 0,
  rep: null, mic: null, advice: null, session: null,
  rv: { start: 0, span: 20, cursor: null },
  song: null, loop: null, rp: null,
  hooks: {},
};
window.__app = { io, S, call, data };
queueMicrotask(() => { window.__app.practice = practice; });

// ---------- 화면 바꾸기 ----------
function show(view) {
  if (S.view === 'stage' && view !== 'stage' && S.rec) cancelRec();
  if (view === 'home' || view === 'history' || view === 'practice') { stopAllSound(); io.closeTab(); }
  if (S.view === 'practice' && view !== 'practice') practice.stop();
  S.view = view;
  for (const v of ['home', 'stage', 'report', 'history', 'practice']) $('v-' + v).hidden = v !== view;
  document.querySelectorAll('.navbtn').forEach((b) => b.classList.toggle('on', b.dataset.view === (view === 'history' || view === 'practice' ? view : 'home')));
  const dock = $('playerDock');
  dock.hidden = !(S.src === 'yt' && S.yt.videoId && (view === 'stage' || view === 'report'));
  dock.classList.toggle('small', view === 'report');
  if (view === 'home') renderHome();
  if (view === 'history') renderHistory();
  if (view === 'practice') renderPractice();
  if (view === 'stage') requestAnimationFrame(stageLoop);
  window.scrollTo(0, 0);
}
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

function stopAllSound() {
  io.stopPlay();
  stopTones();
  stopLoop();
  if (S.rp && S.rp.playing) { S.rp.playing = false; $('rpStop').hidden = true; $('rpPlay').hidden = false; }
  try { if (S.yt.player && S.yt.player.pauseVideo) S.yt.player.pauseVideo(); } catch (e) { /* 재생기 준비 전 */ }
}

// ---------- 처음 화면 ----------
function renderHome() {
  const on = $('srcSeg').querySelector('button.on');
  if (on) S.src = on.dataset.src;
  $('noCapture').hidden = canCapture;
  // 최근 부른 유튜브 노래
  const seen = new Set(), rec = [];
  for (let i = data.sessions.length - 1; i >= 0 && rec.length < 6; i--) {
    const s = data.sessions[i];
    if (s.src === 'yt' && s.videoId && !seen.has(s.videoId)) { seen.add(s.videoId); rec.push(s); }
  }
  $('recent').innerHTML = rec.map((s) => `<button data-id="${esc(s.videoId)}" title="${esc(s.title)}">${esc(s.title || s.videoId)}</button>`).join('');
  $('recent').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { $('ytUrl').value = 'https://youtu.be/' + b.dataset.id; }));
  const lat = data.latency;
  $('latState').textContent = lat ? `맞춤: 이어폰→마이크 ${Math.round(lat.mic)}ms${lat.tab != null ? `, 유튜브 방식 보정 ${Math.round(lat.tab)}ms` : ' (유튜브 방식은 아직)'}` : '아직 안 했어요 (안 해도 분석은 돼요)';
  $('latState').classList.toggle('ok', !!lat);
  const rg = data.register;
  $('regState').textContent = rg ? `잡음: ${noteKo(rg.chestMidi)} 근처에서 (${rg.sep >= 3 ? '구분 뚜렷함' : rg.sep >= 1.5 ? '구분 보통' : '구분 약함'})` : '아직 안 했어요 (일반 기준으로 추정해요)';
  $('regState').classList.toggle('ok', !!rg);
  $('homeErr').hidden = true;
}

$('srcSeg').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
  S.src = b.dataset.src;
  $('srcSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.srcpane').forEach((p) => { p.hidden = p.dataset.pane !== S.src; });
  $('homeErr').hidden = true;
}));

async function turnMicOn() {
  try {
    const set = await io.openMic(data.micId || undefined);
    const mics = await io.listMics();
    const sel = $('micSel');
    sel.innerHTML = mics.map((m, i) => `<option value="${esc(m.deviceId)}">${esc(m.label || '마이크 ' + (i + 1))}</option>`).join('');
    if (set.deviceId) sel.value = set.deviceId;
    sel.hidden = mics.length < 2;
    $('micBtn').hidden = true;
    const label = (mics.find((m) => m.deviceId === set.deviceId) || {}).label || '마이크';
    $('micState').textContent = '켜졌어요: ' + label;
    $('micState').classList.add('ok');
    return true;
  } catch (e) {
    if (data.micId) { data.micId = ''; save(); return turnMicOn(); }
    $('micState').textContent = e.name === 'NotAllowedError' ? '마이크 사용을 허용해 주세요 (주소창 왼쪽 자물쇠)' : '마이크를 열지 못했어요: ' + (e.message || e.name);
    $('micState').classList.remove('ok');
    return false;
  }
}
$('micBtn').addEventListener('click', turnMicOn);
$('micSel').addEventListener('change', async () => { data.micId = $('micSel').value; save(); await turnMicOn(); });

$('fileIn').addEventListener('change', async () => {
  const f = $('fileIn').files[0];
  if (!f) return;
  homeErr('');
  try {
    const buf = await io.decodeFile(f);
    S.file = { buffer: buf, mono: monoOf(buf), name: f.name.replace(/\.[^.]+$/, ''), t0: 0 };
  } catch (e) { S.file = { buffer: null, mono: null, name: '', t0: 0 }; homeErr('이 파일은 읽지 못했어요. mp3, m4a, wav 같은 소리 파일인지 확인해 주세요.'); }
});

function homeErr(t) { $('homeErr').textContent = t; $('homeErr').hidden = !t; }
function parseYt(s) {
  s = s.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/);
  return m ? m[1] : null;
}

$('goStage').addEventListener('click', async () => {
  homeErr('');
  let videoId = null;
  if (S.src === 'yt') {
    if (!canCapture) return homeErr('이 브라우저에서는 유튜브 방식을 쓸 수 없어요. PC 크롬·엣지에서 열어 주세요.');
    videoId = parseYt($('ytUrl').value);
    if (!videoId) return homeErr('유튜브 주소를 붙여 넣어 주세요. 예: https://www.youtube.com/watch?v=…');
  }
  if (S.src === 'tab' && !canCapture) return homeErr('이 브라우저에서는 탭 소리 공유를 쓸 수 없어요. PC 크롬·엣지에서 열어 주세요.');
  if (S.src === 'file' && !S.file.buffer) return homeErr('노래 파일을 먼저 골라 주세요.');
  if (!io.micOn && !(await turnMicOn())) return homeErr('마이크가 켜져야 시작할 수 있어요.');
  enterStage(videoId);
});

// ---------- 유튜브 재생기 ----------
let ytApi = null;
function loadYT() {
  if (!ytApi) {
    ytApi = new Promise((res) => {
      window.onYouTubeIframeAPIReady = () => res(window.YT);
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(s);
    });
  }
  return ytApi;
}
async function setupPlayer(videoId) {
  const Y = S.yt;
  Y.error = null; Y.title = ''; Y.videoId = videoId; Y.guide = null;
  const YT = await loadYT();
  if (Y.player && Y.player.cueVideoById) { Y.player.cueVideoById(videoId); return; }
  Y.player = new YT.Player('yt', {
    videoId, width: '100%', height: '100%',
    playerVars: { playsinline: 1, rel: 0, origin: location.origin },
    events: {
      onReady: () => { readTitle(); stageMsg(); },
      onStateChange: (e) => {
        readTitle();
        mapSample();
        if (e.data === 0 && S.rec) finish();
        if (e.data === 1 && !S.rec && S.view === 'stage') stageMsg('지금은 듣기만 하는 중이에요. 녹음하려면 아래 시작 버튼을 눌러 주세요.');
      },
      onError: (e) => {
        Y.error = e.data === 101 || e.data === 150 ? 'embed' : 'other';
        Y.errorCode = e.data;
        if (S.rec) cancelRec();
        stageMsg();
      },
    },
  });
}
function readTitle() {
  try { const d = S.yt.player.getVideoData(); if (d && d.title) { S.yt.title = d.title; if (S.src === 'yt') $('stageTitle').textContent = d.title; } } catch (e) { /* 아직 없음 */ }
}
// 녹음 시각 ↔ 영상 시각 짝을 모아 둔다
function mapSample() {
  const p = S.yt.player;
  if (!p || !p.getCurrentTime || !io.ctx) return null;
  const smp = { ct: io.ctx.currentTime, vt: p.getCurrentTime(), playing: p.getPlayerState() === 1, at: performance.now() / 1000 };
  S.yt.last = smp;
  if (S.rec && io.recStart != null) S.yt.map.push({ rt: smp.ct - io.recStart, vt: smp.vt, playing: smp.playing });
  return smp;
}
function videoTimeAt(rt) {
  const m = S.yt.map;
  if (!m.length) return null;
  let lo = 0, hi = m.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (m[mid].rt <= rt) lo = mid; else hi = mid - 1; }
  const s = m[lo];
  if (s.rt > rt) return s.vt;
  return s.playing ? s.vt + Math.min(rt - s.rt, 1) : s.vt;
}
function videoNow() {
  const l = S.yt.last;
  if (!l) return 0;
  return l.playing ? l.vt + (performance.now() / 1000 - l.at) : l.vt;
}
function guideNotes(f0) {
  const midi = new Float32Array(f0.length);
  for (let i = 0; i < f0.length; i++) midi[i] = f0[i] > 0 ? hzToMidi(f0[i]) : NaN;
  return segmentNotes(midi, { minFrames: 10 }).map((n) => ({ s: n.s * HOP, e: n.e * HOP, midi: n.midi }));
}

// ---------- 부르는 화면 ----------
const TIPS = {
  yt: ['이어폰으로 들으면서 불러 주세요. 스피커로 틀면 반주가 마이크에 섞여요.', '시작을 누르면 "이 탭 공유" 창이 떠요. "탭 오디오도 공유"가 켜진 채로 허용해 주세요.', '부르고 싶은 부분부터 재생해도 돼요. 끝까지 안 불러도 부른 만큼만 분석해요.', '같은 영상을 두 번째 부를 때부터는 지난번에 뽑아 둔 멜로디가 음정 막대로 미리 보여요.'],
  file: ['이어폰으로 들으면서 불러 주세요.', '시작을 누르면 노래가 처음부터 재생돼요.'],
  tab: ['시작을 누른 뒤 노래를 틀 탭을 고르고, "탭 오디오도 공유"를 켜 주세요.', '그 탭에서 노래를 틀고 이어폰으로 들으면서 부른 다음, 여기로 돌아와 끝내기를 눌러 주세요.'],
  free: ['조용한 곳에서, 마이크와 한 뼘쯤 떨어져 불러 주세요.', '15초 넘게 불러야 분석할 수 있어요.'],
};
async function enterStage(videoId) {
  S.trail = []; S.rec = false; S.starting = false; S.silentTab = 0;
  if (videoId) { S.src = 'yt'; }
  $('stageTitle').textContent = S.src === 'yt' ? '영상 불러오는 중…' : S.src === 'file' ? S.file.name : S.src === 'tab' ? ($('tabTitle').value.trim() || '다른 탭의 노래') : ($('freeTitle').value.trim() || '반주 없이 부르기');
  $('stageTips').innerHTML = TIPS[S.src].map((t) => `<li>${t}</li>`).join('');
  $('tabMeterRow').style.visibility = S.src === 'yt' || S.src === 'tab' ? 'visible' : 'hidden';
  $('legGuide').hidden = true;
  setRecUi(false);
  if (S.src === 'yt') {
    await setupPlayer(videoId);
    const mel = await getMelody(videoId);
    if (mel && mel.f0 && S.yt.videoId === videoId) { S.yt.guide = guideNotes(mel.f0); $('legGuide').hidden = !S.yt.guide.length; }
  }
  show('stage');
  stageMsg();
}
function setRecUi(on) {
  $('btnStart').hidden = on; $('btnFinish').hidden = !on;
  $('btnCancel').textContent = on ? '그만두기(분석 안 함)' : '나가기';
  $('stageChip').textContent = on ? '녹음 중' : '준비';
  $('stageChip').classList.toggle('rec', on);
  $('btnStart').textContent = S.src === 'yt' ? (io.tabOn ? '재생하고 녹음 시작' : '소리 공유하고 시작') : S.src === 'tab' ? (io.tabOn ? '녹음 시작' : '탭 고르고 시작') : S.src === 'file' ? '재생하고 녹음 시작' : '녹음 시작';
}
function stageMsg(text, bad = false) {
  const el = $('stageMsg');
  $('btnOtherTab').hidden = !(S.src === 'yt' && S.yt.error === 'embed');
  if (text == null) {
    if (S.src === 'yt' && S.yt.error === 'embed') { text = '이 영상은 올린 곳에서 다른 사이트 안 재생을 막아 뒀어요(TJ 노래방 영상이 그래요). 아래 버튼으로 새 탭에서 열어 부를 수 있어요.'; bad = true; }
    else if (S.src === 'yt' && S.yt.error) { text = '이 영상을 불러오지 못했어요. 주소를 확인해 주세요.'; bad = true; }
    else text = S.rec ? '녹음 중이에요. 다 부르면 "끝내고 분석하기"를 눌러 주세요.' : '';
  }
  el.textContent = text; el.classList.toggle('bad', bad);
}

$('btnStart').addEventListener('click', async () => {
  if (S.rec || S.starting) return;
  S.starting = true;
  try {
    if (S.src === 'yt' || S.src === 'tab') {
      if (S.src === 'yt' && S.yt.error) { stageMsg(); return; }
      if (!io.tabOn) {
        try { await (S.hooks.openTab ? S.hooks.openTab() : io.openTab(S.src === 'yt')); }
        catch (e) {
          stageMsg(e.code === 'no-audio' ? '소리가 같이 공유되지 않았어요. 다시 눌러서 "탭 오디오도 공유"를 켠 채로 허용해 주세요.' : '소리 공유를 허용해야 노래를 들을 수 있어요. 다시 눌러 주세요.', true);
          return;
        }
      }
    }
    await io.ensure();
    io.startRec();
    S.rec = true; S.yt.map = []; S.silentTab = 0; S.trail = [];
    if (S.src === 'yt') { S.yt.player.playVideo(); }
    if (S.src === 'file') {
      S.file.t0 = io.play(S.file.buffer, { onEnd: () => { if (S.rec) finish(); } });
      if (S.hooks.onFileStart) S.hooks.onFileStart(S.file.t0);
    }
    setRecUi(true);
    stageMsg();
  } finally { S.starting = false; }
});
$('btnFinish').addEventListener('click', () => finish());
// 사이트 안 재생이 막힌 영상: 새 탭에서 열고, 그 탭의 소리를 공유받는 방식으로 바꾼다
$('btnOtherTab').addEventListener('click', () => {
  const id = S.yt.videoId;
  window.open('https://www.youtube.com/watch?v=' + id, '_blank', 'noopener');
  S.src = 'tab';
  S.yt.error = null;
  $('playerDock').hidden = true;
  $('stageTitle').textContent = S.yt.title || '새 탭의 노래';
  $('stageTips').innerHTML = TIPS.tab.map((t) => `<li>${t}</li>`).join('');
  setRecUi(false);
  stageMsg('새 탭에 영상을 열었어요. 여기서 "탭 고르고 시작"을 누르고, 목록에서 그 유튜브 탭을 고른 뒤 "탭 오디오도 공유"를 켜 주세요.');
});
$('btnCancel').addEventListener('click', () => { if (S.rec) { cancelRec(); stageMsg('녹음을 그만뒀어요.'); } else show('home'); });
io.onTabEnded = () => { if (S.rec && (S.src === 'yt' || S.src === 'tab')) finish(); else if (S.view === 'stage') setRecUi(false); };

function cancelRec() {
  S.rec = false;
  io.stopRec();
  stopAllSound();
  setRecUi(false);
}

io.onLevel = (l) => {
  if (S.view === 'practice') { practice.onLevel(l); return; }
  const w = (v) => Math.min(100, Math.round(Math.sqrt(v) * 190)) + '%';
  if (S.view === 'home') $('homeMicBar').style.width = w(l.mic);
  if (S.calMeter) S.calMeter.style.width = w(l.mic);
  if (S.view !== 'stage') return;
  $('micBar').style.width = w(l.mic);
  $('tabBar').style.width = w(l.tab);
  const t = performance.now() / 1000;
  const midi = l.f0 > 0 ? hzToMidi(l.f0) : null;
  let hit;
  if (midi != null && S.yt.guide && S.src === 'yt') {
    const vt = videoNow() - 0.08;
    const g = S.yt.guide.find((n) => vt >= n.s && vt <= n.e);
    if (g) { const d = ((((midi - g.midi) * 100 + 600) % 1200) + 1200) % 1200 - 600; hit = Math.abs(d) <= 50; }
  }
  S.trail.push({ t, midi, hit });
  while (S.trail.length && S.trail[0].t < t - 6) S.trail.shift();
  if (S.rec && (S.src === 'yt' || S.src === 'tab')) {
    S.silentTab = l.tab < 0.00005 ? S.silentTab + 1 : 0;
    if (S.silentTab === 200) stageMsg('노래 소리가 들어오지 않고 있어요. 영상이 재생 중인지, 공유할 때 "탭 오디오도 공유"를 켰는지 확인해 주세요.', true);
    else if (S.silentTab === 0 && $('stageMsg').classList.contains('bad')) stageMsg();
  }
};

let lastMap = 0;
function stageLoop() {
  if (S.view !== 'stage') return;
  const now = performance.now() / 1000;
  if (S.src === 'yt' && now - lastMap > 0.2) { lastMap = now; mapSample(); }
  const recent = S.trail.filter((p) => p.midi != null && p.t > now - 2.5).map((p) => p.midi);
  const gNow = S.src === 'yt' ? videoNow() : 0;
  let target = null;
  const gNear = S.yt.guide && S.src === 'yt' ? S.yt.guide.filter((n) => n.e > gNow - 2 && n.s < gNow + 4).map((n) => n.midi) : [];
  if (recent.length >= 5) {
    target = median(recent);
    if (gNear.length >= 2) S.guideShift = 12 * Math.round((target - median(gNear)) / 12);
  } else if (gNear.length) target = median(gNear) + S.guideShift;
  if (target != null) S.center += (Math.max(45, Math.min(84, target)) - S.center) * 0.06;
  drawLive($('roll'), { now, trail: S.trail, guide: S.src === 'yt' ? S.yt.guide : null, guideNow: gNow, guideShift: S.guideShift, center: S.center });
  const last = S.trail[S.trail.length - 1];
  if (last && last.midi != null && now - last.t < 0.2) {
    const c = Math.round((last.midi - Math.round(last.midi)) * 100);
    $('nowName').textContent = noteKo(last.midi);
    $('nowCents').textContent = `${noteName(last.midi)} ${c > 0 ? '+' : ''}${c}센트`;
  } else if (!last || now - last.t > 0.6 || last.midi == null) { $('nowName').textContent = '–'; $('nowCents').textContent = ''; }
  $('recTime').textContent = mmss(S.rec ? io.recSec : 0);
  if (S.rec && io.recSec > 720) finish();
  requestAnimationFrame(stageLoop);
}

// ---------- 끝내고 분석 ----------
function busy(text, p) {
  $('busy').hidden = text == null;
  if (text != null) { $('busyText').textContent = text; $('busyBar').style.width = Math.round((p || 0) * 100) + '%'; }
}
async function finish() {
  if (!S.rec) return;
  S.rec = false;
  mapSample();
  stopAllSound();
  const rec = io.stopRec();
  setRecUi(false);
  const dur = rec.mic.length / rec.sr;
  if (dur < 15) { stageMsg('15초 넘게 불러야 분석할 수 있어요. 다시 시작해 주세요.', true); return; }
  if (rec.micPeak < 0.003) { stageMsg('마이크에 소리가 거의 들어오지 않았어요. 마이크를 맞게 골랐는지 확인해 주세요.', true); return; }
  busy('분석을 시작해요', 0.01);
  const lat = data.latency;
  const msg = { cmd: 'analyze', mic: rec.mic, sr: rec.sr, registerModel: data.register || null, latencyMs: null };
  const transfer = [rec.mic.buffer];
  let noSong = false;
  S.song = null;
  if (S.src === 'yt' || S.src === 'tab') {
    if (rec.tabPeak > 0.0002) { S.song = rec.tab.slice(); msg.ref = rec.tab; transfer.push(rec.tab.buffer); } else noSong = true;
    if (lat && lat.tab != null) msg.latencyMs = lat.tab;
  } else if (S.src === 'file') {
    const off = S.file.t0 - rec.startSec;
    const need = Math.min(S.file.mono.length, Math.max(0, Math.ceil((dur - off + 1) * rec.sr)));
    msg.ref = S.file.mono.slice(0, need); transfer.push(msg.ref.buffer);
    msg.refOffsetSec = off;
    // 다시 듣기용: 내 녹음과 같은 시간축의 노래
    const song = new Float32Array(rec.mic.length), sh = Math.round(off * rec.sr);
    for (let i = Math.max(0, sh); i < song.length && i - sh < S.file.mono.length; i++) song[i] = S.file.mono[i - sh];
    S.song = song;
    S.file.off = off;
    if (lat) msg.latencyMs = lat.mic;
  }
  try {
    const out = await call(msg, transfer, (text, p) => busy(text, p));
    S.rep = out.rep; S.mic = out.mic;
    S.rep.noSong = noSong;
    await afterAnalysis();
    busy(null);
    show('report');
    renderReport();
  } catch (e) {
    busy(null);
    console.error(e);
    stageMsg('분석하다가 문제가 생겼어요: ' + (e.message || e).toString().split('\n')[0], true);
  }
}

function sessionKey() {
  if (S.src === 'yt') return 'yt:' + S.yt.videoId;
  if (S.src === 'file') return 'file:' + S.file.name;
  return S.src + ':' + $('stageTitle').textContent;
}
async function afterAnalysis() {
  const rep = S.rep;
  const key = sessionKey();
  let prev = null;
  for (let i = data.sessions.length - 1; i >= 0; i--) if (data.sessions[i].key === key) { prev = data.sessions[i]; break; }
  S.advice = coach(rep, prev);
  if (rep.noSong) S.advice.caveats.unshift('노래 소리가 공유되지 않아 원곡과 비교하지 못했어요. 내 목소리만 분석했어요. 다음에는 공유 창에서 "탭 오디오도 공유"를 켜 주세요.');
  const ses = {
    id: Date.now(), at: new Date().toISOString(), src: S.src, key, mode: rep.mode,
    title: $('stageTitle').textContent, videoId: S.src === 'yt' ? S.yt.videoId : null,
    sungSec: Math.round(rep.sungSec),
    scores: { pitch: rep.pitch ? rep.pitch.score : null, rhythm: rep.rhythm ? rep.rhythm.score : null, stability: rep.stability ? rep.stability.score : null },
    reg: rep.register ? { chest: rep.register.chest, mix: rep.register.mix, falsetto: rep.register.falsetto } : null,
    perfect: rep.judge ? Math.round((rep.judge.perfect / rep.judge.total) * 100) : null,
    judge: rep.judge ? { perfect: rep.judge.perfect, great: rep.judge.great, good: rep.judge.good, miss: rep.judge.miss } : null,
    headline: S.advice.headline,
  };
  if (rep.range && rep.sungSec >= 15) { data.voice = { low: rep.range.low, high: rep.range.high, at: Date.now() }; }
  data.lastPlan = S.advice.plan || null;
  S.session = ses;
  if (rep.sungSec >= 8) { data.sessions.push(ses); save(); }
  // 유튜브: 뽑은 멜로디를 영상 시각 기준으로 저장해 다음에 음정 막대로 쓴다
  if (S.src === 'yt' && rep.refF0 && S.yt.map.length && rep.refVoicedSec > 5) {
    try {
      const durV = S.yt.player.getDuration() || 0;
      const n = Math.ceil(durV / HOP) + 2;
      if (n > 10 && n < 200000) {
        const old = await getMelody(S.yt.videoId);
        const f0 = old && old.f0 && old.f0.length === n ? old.f0 : new Float32Array(n).fill(-1);
        const cap = ((data.latency && data.latency.cap) || 110) / 1000; // 탭 소리가 녹음에 늦게 들어오는 만큼
        for (let i = 0; i < rep.refF0.length; i++) {
          const vt = videoTimeAt(i * HOP - cap);
          if (vt == null) continue;
          const j = Math.round(vt / HOP);
          if (j >= 0 && j < n) f0[j] = rep.refF0[i];
        }
        await putMelody(S.yt.videoId, { f0, title: S.yt.title, at: Date.now() });
        S.yt.guide = guideNotes(f0);
        $('legGuide').hidden = !S.yt.guide.length;
      }
    } catch (e) { console.warn('멜로디 저장 실패', e); }
  }
}

// ---------- 리포트 ----------
function scoreCard(name, v, sub) {
  return v == null ? `<div class="score na"><span>${name}</span><b>판정 못 함</b><p>${sub || ''}</p></div>` : `<div class="score"><span>${name}</span><b>${v}<small>점</small></b><p>${sub || ''}</p></div>`;
}
function renderReport() {
  const rep = S.rep, adv = S.advice;
  $('repTitle').textContent = S.session.title;
  $('repMeta').textContent = `부른 시간 ${mmss(rep.sungSec)}`;
  $('repHeadline').textContent = adv.headline;
  const p = rep.pitch, r = rep.rhythm, st = rep.stability;
  $('repScores').innerHTML =
    scoreCard('음정', p ? p.score : null, p ? (p.free ? `눈금에서 평균 ${Math.round(p.absDev)}센트` : `맞은 음 ${Math.round(p.okRate * 100)}% · 평균 ${p.meanDev > 0 ? '+' : ''}${Math.round(p.meanDev)}센트`) : '음이 너무 적어요') +
    scoreCard('박자', r ? r.score : null, r ? (r.biasMs != null ? `평균 ${Math.abs(Math.round(r.biasMs))}ms ${r.biasMs >= 0 ? '늦음' : '빠름'} · 흔들림 ±${Math.round(r.spreadMs)}ms` : `흔들림 ±${Math.round(r.spreadMs)}ms`) : rep.mode === 'ref' ? '음 시작이 적게 잡혔어요' : '원곡이 있어야 잴 수 있어요') +
    scoreCard('안정', st ? st.score : null, st ? (st.wobble != null ? `긴 음 흔들림 ±${Math.round(st.wobble)}센트` : '긴 음 대부분 비브라토') : '긴 음이 적어요');
  const g = rep.register;
  $('regCard').hidden = !g;
  if (g) {
    const pc = (v) => Math.round(v * 100);
    $('regBar').innerHTML = `<i style="width:${g.chest * 100}%;background:var(--chest)"></i><i style="width:${g.mix * 100}%;background:var(--mix)"></i><i style="width:${g.falsetto * 100}%;background:var(--fal)"></i>`;
    $('regChest').textContent = pc(g.chest) + '%'; $('regMix').textContent = pc(g.mix) + '%'; $('regFal').textContent = pc(g.falsetto) + '%';
    $('regNote').textContent = (g.flipMidi != null ? `대략 ${noteKo(g.flipMidi)}(${noteName(g.flipMidi)})부터 가성으로 넘어가요. ` : '') + (g.calibrated ? '내 목소리 기준으로 추정했어요.' : '일반 기준으로 추정한 값이라 참고만 해 주세요.');
  }
  $('findings').innerHTML = adv.findings.length ? adv.findings.map(findingHtml).join('') : '<p class="empty">특별히 짚을 점이 없어요.</p>';
  bindActions($('findings'), adv.findings);
  renderJudge();
  renderPlan($('plan'), adv.plan);
  $('planCard').hidden = !(adv.plan && adv.plan.length);
  $('worstCard').hidden = !adv.worst.length;
  $('worst').innerHTML = adv.worst.map((w, i) => `<div class="worstrow"><span class="when">${mmss(w.s)}~${mmss(w.e)}</span><span class="why">${esc(w.why)}</span><span class="wbtns">${S.src === 'yt' ? `<button class="ghost sm" data-slow="${i}">느리게 반복</button>` : ''}<button class="ghost sm" data-i="${i}">보기</button></span></div>`).join('');
  $('worst').querySelectorAll('[data-slow]').forEach((b) => b.addEventListener('click', () => slowLoop(adv.worst[+b.dataset.slow])));
  $('worst').querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => {
    const w = adv.worst[+b.dataset.i];
    S.rv.span = Math.max(8, Math.min(30, w.e - w.s + 4));
    S.rv.start = Math.max(0, w.s - 2); S.rv.cursor = w.s;
    paintReport();
    $('repCanvas').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));
  $('caveatCard').hidden = !adv.caveats.length;
  $('caveats').innerHTML = adv.caveats.map((c) => `<li>${esc(c)}</li>`).join('');
  document.querySelectorAll('.refonly').forEach((el) => { el.hidden = rep.mode !== 'ref'; });
  $('repPlayRef').hidden = !(S.src === 'yt' || S.src === 'file');
  S.rv = { start: 0, span: Math.min(20, Math.max(8, rep.durationSec)), cursor: null };
  const first = rep.userNotes[0];
  if (first) S.rv.start = Math.max(0, Math.min(first.s - 1, rep.durationSec - S.rv.span));
  paintReport();
}
function paintReport() {
  if (!S.rep || S.view !== 'report') return;
  const D = S.rep.durationSec;
  S.rv.span = Math.max(5, Math.min(D, S.rv.span));
  S.rv.start = Math.max(0, Math.min(D - S.rv.span, S.rv.start));
  drawReport($('repCanvas'), S.rep, S.rv);
  drawOverview($('repOver'), S.rep, S.rv);
}
window.addEventListener('resize', () => { paintReport(); paintReplay(); });
const canvasTime = (ev) => { const r = $('repCanvas').getBoundingClientRect(); return S.rv.start + (Math.max(0, ev.clientX - r.left - 34) / (r.width - 34)) * S.rv.span; };
$('repCanvas').addEventListener('click', (ev) => { S.rv.cursor = canvasTime(ev); if (io.playing) playMine(); else paintReport(); });
$('repCanvas').addEventListener('wheel', (ev) => {
  if (Math.abs(ev.deltaX) < Math.abs(ev.deltaY) && !ev.shiftKey) return;
  ev.preventDefault();
  S.rv.start += ((ev.deltaX || ev.deltaY) / 600) * S.rv.span;
  paintReport();
}, { passive: false });
let drag = null;
$('repOver').addEventListener('pointerdown', (ev) => { drag = true; $('repOver').setPointerCapture(ev.pointerId); overMove(ev); });
$('repOver').addEventListener('pointermove', (ev) => { if (drag) overMove(ev); });
$('repOver').addEventListener('pointerup', () => { drag = null; });
function overMove(ev) {
  const r = $('repOver').getBoundingClientRect();
  S.rv.start = ((ev.clientX - r.left) / r.width) * S.rep.durationSec - S.rv.span / 2;
  paintReport();
}
$('zoomIn').addEventListener('click', () => { const c = S.rv.start + S.rv.span / 2; S.rv.span /= 1.6; S.rv.start = c - S.rv.span / 2; paintReport(); });
$('zoomOut').addEventListener('click', () => { const c = S.rv.start + S.rv.span / 2; S.rv.span *= 1.6; S.rv.start = c - S.rv.span / 2; paintReport(); });

function playMine() {
  stopAllSound();
  const from = S.rv.cursor != null ? S.rv.cursor : S.rv.start;
  io.play(S.mic, { offset: from, onEnd: () => { $('repStop').hidden = true; } });
  $('repStop').hidden = false;
  const tick = () => {
    const pos = io.playPos;
    if (pos == null || S.view !== 'report') return;
    S.rv.cursor = pos;
    if (pos > S.rv.start + S.rv.span * 0.92) S.rv.start = pos - S.rv.span * 0.1;
    paintReport();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
$('repPlayMine').addEventListener('click', playMine);
$('repPlayRef').addEventListener('click', () => {
  stopAllSound();
  const from = S.rv.cursor != null ? S.rv.cursor : S.rv.start;
  if (S.src === 'yt') {
    const vt = videoTimeAt(from);
    if (vt != null) { S.yt.player.seekTo(Math.max(0, vt - 0.3), true); S.yt.player.playVideo(); }
  } else if (S.src === 'file') {
    io.play(S.file.buffer, { offset: Math.max(0, from - (S.file.off || 0)), onEnd: () => { $('repStop').hidden = true; } });
  }
  $('repStop').hidden = false;
});
$('repStop').addEventListener('click', () => { stopAllSound(); $('repStop').hidden = true; });

// ---------- 코칭 카드: 왜 → 이렇게 → 소리로 확인 + 들어 보기 + 연습실 ----------
function findingHtml(f, i) {
  const listen = (f.listen || []).filter(Boolean);
  return `<div class="finding ${f.tone}"><h4><span class="tag">${esc(f.area)}</span>${esc(f.title)}</h4><p>${esc(f.detail)}</p>` +
    (f.why ? `<div class="why"><b>왜 그래요</b>${esc(f.why)}</div>` : '') +
    (f.steps && f.steps.length ? `<div class="steps"><b>이렇게 해 보세요</b><ol>${f.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>` : '') +
    (f.check ? `<div class="check"><b>소리로 확인</b>${esc(f.check)}</div>` : '') +
    (listen.length || f.drill ? `<div class="acts">${listen.map((l, j) => `<button class="ghost sm listen" data-f="${i}" data-l="${j}">▶ ${esc(l.label)}</button>`).join('')}${f.drill ? `<button class="primary sm" data-f="${i}" data-drill="1">연습실: ${esc(f.drill.label || DRILLS[f.drill.id].name)}</button>` : ''}</div>` : '') +
    '</div>';
}
function bindActions(root, items) {
  root.querySelectorAll('[data-l]').forEach((b) => b.addEventListener('click', () => listen(items[+b.dataset.f].listen.filter(Boolean)[+b.dataset.l])));
  root.querySelectorAll('[data-drill]').forEach((b) => b.addEventListener('click', () => goDrill(items[+b.dataset.f].drill)));
}
async function listen(l) {
  stopAllSound();
  await io.ensure();
  if (l.notes) playTones(io.ctx, l.notes);
  else if (l.clip && S.mic) io.play(S.mic, { offset: Math.max(0, l.clip.s), duration: Math.max(0.5, l.clip.e - l.clip.s) });
}
function goDrill(d) {
  stopAllSound();
  show('practice');
  practice.open(d);
}
function renderPlan(el, plan, onDrill = goDrill) {
  if (!plan || !plan.length) { el.innerHTML = ''; return; }
  el.innerHTML = plan.map((x, i) => `<li><b>${esc(x.title)}</b><p>${esc(x.how)}</p>${x.drill ? `<button class="ghost sm" data-p="${i}">연습실에서 하기</button>` : ''}</li>`).join('');
  el.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => onDrill(plan[+b.dataset.p].drill)));
}

// ---------- 퍼펙트 판정과 다시 보기 ----------
function renderJudge() {
  const rep = S.rep, j = rep.judge;
  $('judgeCard').hidden = !j;
  if (!j) return;
  $('judgeNote').textContent = rep.mode === 'ref' ? '(원곡 음마다)' : '(반주 없이: 반음 눈금 기준)';
  const chip = (k) => `<div class="jc ${k}"><span>${GRADE[k].ko}</span><b>${j[k]}</b></div>`;
  $('judgeRow').innerHTML = chip('perfect') + chip('great') + chip('good') + chip('miss') +
    `<div class="jc combo"><span>최대 콤보</span><b>${j.maxCombo}</b></div>`;
  $('rpSongWrap').hidden = !S.song;
  const bars = barsOf(rep).filter((b) => b.grade);
  S.rp = { center: bars.length ? bars[0].m : 60, t: bars.length ? Math.max(0, bars[0].s - 1) : 0, hud: '' };
  paintReplay();
}
function paintReplay() {
  if (!S.rep || !S.rp || S.view !== 'report') return;
  const rep = S.rep, t = S.rp.t;
  const bars = barsOf(rep).filter((b) => b.grade);
  const near = bars.filter((b) => b.e > t - 1 && b.s < t + 3).map((b) => b.m);
  let tgt = near.length ? median(near) : null;
  if (tgt == null) { const f = rep.userF0[Math.floor(t / rep.hop)]; if (f > 0) tgt = hzToMidi(f); }
  if (tgt != null) S.rp.center += (tgt - S.rp.center) * (S.rp.playing ? 0.05 : 1);
  drawReplay($('replayCanvas'), rep, { t, center: S.rp.center });
  const done = bars.filter((b) => b.e <= t);
  let combo = 0;
  for (const b of done) combo = b.grade === 'miss' ? 0 : combo + 1;
  const c = (k) => done.filter((b) => b.grade === k).length;
  const hud = done.length ? `<b>${combo >= 3 ? combo + ' 콤보' : ''}</b><span>퍼펙트 ${c('perfect')} · 그레이트 ${c('great')} · 굿 ${c('good')} · 미스 ${c('miss')}</span>` : '';
  if (hud !== S.rp.hud) { $('rpHud').innerHTML = hud; S.rp.hud = hud; }
}
$('rpPlay').addEventListener('click', async () => {
  stopAllSound();
  await io.ensure();
  const from = S.rp.t;
  const extra = S.song && $('rpSong').checked ? [{ samples: S.song, gain: 0.55 }] : [];
  io.play(S.mic, { offset: from, extra, onEnd: () => { S.rp.playing = false; $('rpStop').hidden = true; $('rpPlay').hidden = false; } });
  S.rp.playing = true;
  $('rpStop').hidden = false; $('rpPlay').hidden = true;
  const tick = () => {
    const pos = io.playPos;
    if (pos == null || !S.rp.playing || S.view !== 'report') return;
    S.rp.t = pos;
    paintReplay();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
$('rpStop').addEventListener('click', () => { stopAllSound(); S.rp.playing = false; $('rpStop').hidden = true; $('rpPlay').hidden = false; });
$('replayCanvas').addEventListener('wheel', (ev) => {
  if (S.rp.playing) return;
  ev.preventDefault();
  S.rp.t = Math.max(0, Math.min(S.rep.durationSec, S.rp.t + (ev.deltaX || ev.deltaY) / 200));
  paintReplay();
}, { passive: false });

// ---------- 유튜브 구간 느리게 반복(음높이는 그대로, 0.75배속) ----------
function slowLoop(w) {
  stopAllSound();
  const p = S.yt.player;
  const vs = videoTimeAt(Math.max(0, w.s - 1)), ve = videoTimeAt(w.e + 0.5);
  if (!p || vs == null || ve == null) return;
  try { p.setPlaybackRate(0.75); } catch (e) { /* 지원 안 함 */ }
  p.seekTo(vs, true); p.playVideo();
  S.loop = setInterval(() => { try { if (p.getCurrentTime() > ve) p.seekTo(vs, true); } catch (e) { /* 무시 */ } }, 150);
  $('repStop').hidden = false;
  $('playerDock').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function stopLoop() {
  if (!S.loop) return;
  clearInterval(S.loop); S.loop = null;
  try { S.yt.player.setPlaybackRate(1); } catch (e) { /* 무시 */ }
}

// ---------- 연습실 ----------
const practice = makePractice({ io, $, ensureMic: async () => io.micOn || turnMicOn(), getRange: () => data.voice || null });
function renderPractice() {
  $('drillPick').innerHTML = Object.entries(DRILLS).map(([id, d]) => `<button class="pick" data-d="${id}"><b>${esc(d.name)}</b><span>${esc(d.short)}</span></button>`).join('');
  $('drillPick').querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => practice.open({ id: b.dataset.d })));
  const plan = data.lastPlan;
  $('pracPlanCard').hidden = !(plan && plan.length);
  if (plan) renderPlan($('pracPlan'), plan, (d) => practice.open(d));
  $('theory').innerHTML = THEORY.map((t, i) => `<details class="theory"><summary>${esc(t.t)}</summary><div class="why"><b>원리</b>${esc(t.why)}</div><div class="steps"><b>몸으로</b><ol>${t.body.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div><div class="check"><b>소리로 확인</b>${esc(t.check)}</div>${t.drill ? `<div class="acts"><button class="primary sm" data-t="${i}">${esc(DRILLS[t.drill].name)} 해 보기</button></div>` : ''}</details>`).join('');
  $('theory').querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => practice.open({ id: THEORY[+b.dataset.t].drill })));
}
$('repAgain').addEventListener('click', () => { stopAllSound(); S.trail = []; setRecUi(false); show('stage'); stageMsg(); });
$('repHome').addEventListener('click', () => show('home'));

// ---------- 기록 ----------
function renderHistory() {
  const list = data.sessions.slice().reverse();
  $('histCount').textContent = list.length ? `${list.length}번` : '';
  $('histClear').hidden = !list.length;
  if (!list.length) { $('histList').innerHTML = '<p class="empty">아직 부른 기록이 없어요.</p>'; return; }
  const srcName = { yt: '유튜브', file: '파일', tab: '다른 탭', free: '반주 없이' };
  $('histList').innerHTML = list.map((s) => {
    const d = new Date(s.at);
    const older = data.sessions.filter((x) => x.key === s.key && x.id < s.id).pop();
    const num = (name, k) => {
      const v = s.scores[k];
      if (v == null) return '';
      const was = older && older.scores[k] != null ? v - older.scores[k] : null;
      return `<span>${name} <b>${v}</b>${was ? ` (${was > 0 ? '+' : ''}${was})` : ''}</span>`;
    };
    return `<div class="hist"><h4>${esc(s.title)}</h4><span class="when">${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</span><div class="nums"><span>${srcName[s.src] || ''}</span>${num('음정', 'pitch')}${num('박자', 'rhythm')}${num('안정', 'stability')}${s.reg ? `<span>진성 <b>${Math.round(s.reg.chest * 100)}%</b> 가성 <b>${Math.round(s.reg.falsetto * 100)}%</b></span>` : ''}</div></div>`;
  }).join('');
}
$('histClear').addEventListener('click', () => {
  modal('기록을 모두 지울까요?', '<p>부른 기록과 점수가 이 기기에서 지워져요. 되돌릴 수 없어요.</p>', [
    { text: '지우기', primary: true, fn: () => { data.sessions = []; save(); closeModal(); renderHistory(); } },
    { text: '취소', fn: closeModal },
  ]);
});

// ---------- 창 ----------
function modal(title, html, btns) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = html;
  const row = $('modalBtns');
  row.innerHTML = '';
  for (const b of btns) {
    const el = document.createElement('button');
    el.className = (b.primary ? 'primary' : 'ghost') + ' big';
    el.textContent = b.text;
    el.addEventListener('click', b.fn);
    row.appendChild(el);
  }
  $('modal').hidden = false;
  S.calMeter = $('modalBody').querySelector('.meter i');
}
function closeModal() { $('modal').hidden = true; S.calMeter = null; if (S.view === 'home') { renderHome(); } }

// ---------- 지연 맞추기 ----------
function latencyModal(note = '') {
  modal('지연 맞추기', `${note ? `<div class="result">${note}</div>` : ''}<ol><li>평소 쓰는 이어폰을 꽂고, 소리 크기를 평소보다 조금 키워 주세요.</li><li>이어폰 한쪽을 마이크에 바짝 대 주세요. 노트북은 보통 화면 위 카메라 옆에 마이크가 있어요.</li><li>"재기"를 누르면 딱 소리가 8번 나요.${canCapture ? ' 창이 뜨면 이 탭의 소리 공유를 허용해 주세요(유튜브 방식까지 같이 맞춰요).' : ''}</li></ol><div class="meter calmeter"><i></i></div>`, [
    { text: '재기', primary: true, fn: runLatency },
    { text: '닫기', fn: () => { if (S.view === 'home') io.closeTab(); closeModal(); } },
  ]);
}
async function runLatency() {
  const btn = $('modalBtns').querySelector('button');
  btn.disabled = true;
  try {
    if (canCapture && !io.tabOn) { try { await io.openTab(true); } catch (e) { /* 공유를 안 해도 마이크 쪽은 잰다 */ } }
    if (!io.micOn && !(await turnMicOn())) { latencyModal('마이크를 먼저 켜야 해요.'); return; }
    await io.ensure();
    btn.textContent = '재는 중…';
    const res = await measureLatency(io, { gain: S.hooks.latGain || 1 });
    window.__app.lastLatency = res;
    if (S.view === 'home') io.closeTab();
    if (!res.mic || !res.mic.ok || res.mic.ms < 0 || res.mic.ms > 700) {
      latencyModal('마이크가 딱 소리를 또렷하게 듣지 못했어요. 이어폰을 마이크에 더 가까이 대고, 소리를 키운 뒤 다시 해 주세요.');
      return;
    }
    const lat = { mic: res.mic.ms, tab: res.tab && res.tab.ok ? res.mic.ms - res.tab.ms : null, cap: res.tab && res.tab.ok ? res.tab.ms : null, at: Date.now() };
    data.latency = lat; save();
    modal('지연을 맞췄어요', `<div class="result">이어폰에서 마이크까지 ${Math.round(lat.mic)}ms 걸려요.${lat.tab != null ? ` 유튜브 방식 보정값은 ${Math.round(lat.tab)}ms예요.` : ' 소리 공유를 하지 않아 유튜브 방식 보정은 건너뛰었어요.'}</div><p>이어폰이나 마이크를 바꾸면 다시 맞춰 주세요.${lat.mic > 150 ? ' 지연이 큰 편이에요(블루투스 이어폰일 때 흔해요). 유선 이어폰이면 박자 판정이 더 정확해요.' : ''}</p>`, [{ text: '확인', primary: true, fn: closeModal }]);
  } finally { btn.disabled = false; }
}
$('latBtn').addEventListener('click', () => latencyModal());

// ---------- 진성·가성 기준 잡기 ----------
const regCal = { chest: null, falsetto: null };
function registerModal(step = 0, note = '') {
  const which = step === 0 ? '진성' : '가성';
  const how = step === 0 ? '말할 때처럼 힘 있는 소리(진성)로, 조금 높다 싶은 편한 음을 "아—" 하고 4초 동안 내 주세요.' : '방금과 같은 음을, 이번에는 숨이 섞인 가볍고 얇은 소리(가성)로 "아—" 하고 4초 동안 내 주세요.';
  modal(`진성·가성 기준 잡기 (${step + 1}/2)`, `${note ? `<div class="result">${note}</div>` : ''}<p>${how}</p><p>버튼을 누르면 바로 4초 동안 녹음해요.</p><div class="meter calmeter"><i></i></div>`, [
    { text: `${which} 녹음하기`, primary: true, fn: () => recordRegister(step) },
    { text: '닫기', fn: closeModal },
  ]);
}
async function recordRegister(step) {
  const btn = $('modalBtns').querySelector('button');
  btn.disabled = true;
  try {
    if (!io.micOn && !(await turnMicOn())) { registerModal(step, '마이크를 먼저 켜야 해요.'); return; }
    await io.ensure();
    io.startRec();
    for (let k = 4; k > 0; k--) { btn.textContent = `녹음 중… ${k}`; await sleep(1000); }
    const rec = io.stopRec();
    btn.textContent = '확인하는 중…';
    const out = await call({ cmd: 'features', mic: rec.mic, sr: rec.sr }, [rec.mic.buffer]);
    if (out.feats.length < 80) { registerModal(step, '소리가 너무 짧거나 작게 잡혔어요. 한 음을 끊지 말고 길게 내 주세요.'); return; }
    regCal[step === 0 ? 'chest' : 'falsetto'] = out.feats;
    if (step === 0) { registerModal(1); return; }
    const model = fitRegisterModel(regCal.chest, regCal.falsetto);
    if (model.sep < 1) { registerModal(0, '두 소리가 거의 같게 들려서 기준을 만들지 못했어요. 진성은 더 힘 있게, 가성은 더 가볍게 해서 처음부터 다시 해 주세요.'); return; }
    data.register = model; save();
    const far = Math.abs(model.chestMidi - model.falsettoMidi) > 4;
    modal('기준을 잡았어요', `<div class="result">진성은 ${noteKo(model.chestMidi)}, 가성은 ${noteKo(model.falsettoMidi)}에서 잡았어요. 두 소리의 구분은 ${model.sep >= 3 ? '뚜렷해요' : '보통이에요'}.</div>${far ? '<p>두 소리의 높이가 꽤 달랐어요. 같은 음으로 다시 잡으면 더 정확해요.</p>' : ''}<p>이제 리포트의 진성·가성은 이 기준으로 추정해요.</p>`, [{ text: '확인', primary: true, fn: closeModal }, { text: '다시 잡기', fn: () => registerModal(0) }]);
  } catch (e) {
    registerModal(step, '녹음을 분석하지 못했어요. 다시 해 주세요.');
  } finally { btn.disabled = false; }
}
$('regBtn').addEventListener('click', () => registerModal(0));

// ---------- 시작 ----------
renderHome();
