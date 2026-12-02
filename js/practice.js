// 연습실: 어려운 원리를 몸으로 하는 동작으로 바꾸고, 그 자리에서 소리로 바로 확인하게 한다.
// 마이크 실시간 음높이(io.onLevel)만 쓰고, 녹음을 남기지 않는다.
import { hzToMidi, noteKo, noteName, median, mean, stdev, foldCents } from './dsp.js';
import { drawDrill } from './draw.js';
import { playTones, stopTones } from './tone.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => performance.now() / 1000;
const nn = (m) => `${noteKo(m)}(${noteName(m)})`;
const sgn = (c) => (c > 0 ? '+' : '') + Math.round(c);

export const DRILLS = {
  match: { name: '음 맞추기', short: '들은 음을 바늘 가운데에', how: '"음 듣기"로 목표 음을 듣고, 입을 다문 채 속으로 한 번 따라 부른 다음 "아—" 하고 내요. 바늘이 가운데 초록 칸(±15센트)에 1초 머물면 퍼펙트예요. 처음 낸 소리가 얼마나 가까웠는지도 기록해요. 그게 "머릿속으로 먼저 듣기"가 되는지 보여 주는 숫자예요.' },
  sustain: { name: '긴 음 곧게', short: '한 음 5초, 흔들림 재기', how: '목표 음을 듣고 "아—"를 5초 동안 같은 높이, 같은 크기로 내요. 흔들림(센트), 끝 처짐, 크기 출렁임(dB)을 재요.' },
  breath: { name: '숨 길이', short: '"스—"를 고르게 오래', how: '숨을 옆구리까지 채운 뒤 "스—" 소리를 같은 세기로 최대한 길게 내요. 막대가 가운데 띠 안에서 평평하게 가야 숨을 고르게 쓰는 거예요. 처음엔 15초, 익숙해지면 25초 넘게가 목표예요.' },
  siren: { name: '사이렌', short: '끊김 없이 낮게↔높게', how: '"우—" 소리로 편한 낮은 음에서 높은 음까지 미끄러지듯 올라갔다 내려와요(6초쯤). 선이 끊기거나 계단처럼 튀는 곳이 진성·가성 이음매예요. 빨대를 물거나 입술을 떨며 해도 돼요.' },
  ear: { name: '귀 훈련', short: '두 음 중 어느 쪽이 높나', how: '두 음을 차례로 들려줘요. 두 번째가 높으면 "높아요", 낮으면 "낮아요". 맞히면 차이를 줄이고, 틀리면 늘려요. 12번 하면 내 귀가 몇 센트 차이까지 구분하는지 나와요.' },
};

// 원리 → 몸으로 → 소리로 확인. 연구·교수법에서 공통으로 말하는 것만 쉬운 말로.
export const THEORY = [
  { t: '숨: 많이 마시기보다 고르게 내보내기', why: '소리는 숨이 성대를 지나며 떨게 해서 나요. 숨 압력이 출렁이면 소리 크기와 음이 같이 출렁이고, 숨이 떨어지면 음도 처져요.', body: ['양손을 갈비뼈 옆에 대고 코로 3초 들이쉬어요. 어깨가 아니라 손이 바깥으로 밀려야 해요.', '"스—" 하고 내쉬면서 벌어진 갈비뼈가 바로 닫히지 않게 천천히 버텨요. "호흡 지지"는 이 버티는 동작이에요.'], check: '숨 길이 연습에서 막대가 평평하고 20초를 넘기면 돼요.', drill: 'breath' },
  { t: '음정: 소리 내기 전에 머릿속으로 먼저 듣기', why: '음정이 자주 틀리는 사람 대부분은 귀가 나빠서가 아니라, 머릿속 음과 목의 움직임을 잇는 감각이 덜 잡힌 거예요. 연구에서도 두 음을 구분은 잘하는데 소리로 옮길 때 틀리는 경우가 많았고, 눈으로 보며 맞추는 연습이 효과가 있었어요.', body: ['음을 듣고 → 입을 다문 채 속으로 한 번 따라 부르고 → 소리를 내요.', '처음 소리부터 가운데에 오게 하는 게 목표예요. 내 놓고 찾아가는 게 아니라요.'], check: '음 맞추기의 "첫 소리" 숫자가 ±20센트 안으로 줄어들면 몸이 음을 기억한 거예요.', drill: 'match' },
  { t: '소리 시작: 숨과 소리를 동시에', why: '숨이 먼저 새면 "하아" 하고 늦고 낮게 시작하고, 목을 막았다 터뜨리면 "읍아" 하고 거칠게 시작해요. 둘 다 첫 음정이 흔들려요.', body: ['입을 다문 "음—" 허밍으로 시작해요. 허밍은 숨과 소리가 저절로 같이 시작돼요.', '"음—마", "음—아"로 입만 열어 이어요. 익숙해지면 허밍 없이 가볍게 "아".'], check: '리포트에서 "아래에서 끌어올려 시작해요"가 사라지면 돼요.', drill: 'match' },
  { t: '긴 음: 끝까지 숨을 대 주기', why: '긴 음은 숨 공급이 일정해야 곧아요. 끝에서 숨이 빠지면 음이 처지고 소리가 작아져요.', body: ['5초 동안 같은 높이, 같은 크기로 내요.', '끝에서 "살짝 올린다"는 생각을 하면 처지지 않아요. 숨이 모자라면 처지기 전에 깔끔하게 끊어요.'], check: '긴 음 곧게에서 흔들림 ±12센트 안, 끝 처짐 없음.', drill: 'sustain' },
  { t: '고음: 세게가 아니라 길고 얇게', why: '높은 음은 성대를 길고 얇게 늘여서 내요. 세게 밀면 목이 조여서 음이 뜨거나 갈라지고, 겁이 나서 줄이면 음이 모자라요. 크게 벌린 "아"는 고음에서 소리가 퍼지니 모음을 조금 좁히면 편해요.', body: ['고음에서 "아"는 "어" 쪽으로, "이"는 "으" 쪽으로 살짝 좁혀요.', '턱은 아래로 편하게 내리고, 입꼬리를 옆으로 찢지 않아요.', '그 고음 구간을 입술 떨기나 빨대로 먼저 부른 다음 가사로 불러요.'], check: '같은 고음을 입술 떨기로 낼 때와 가사로 낼 때 음 맞추기 결과를 비교해 보세요. 가사로만 틀리면 모음과 목 힘 문제예요.', drill: 'match' },
  { t: '진성과 가성 잇기', why: '낮은 음은 성대가 두껍게, 높은 음은 얇게 떨려요. 그 사이를 갑자기 바꾸면 "뚝" 하고 소리가 바뀌어요.', body: ['"우"로 낮은 음에서 높은 음까지 미끄러지는 사이렌을 해요.', '바뀌는 지점에 가까워지면 소리를 줄여요. 작게 지나가면 이음매가 부드러워져요.'], check: '사이렌 선이 끊기거나 튀는 곳이 없으면 돼요.', drill: 'siren' },
  { t: '박자: 듣고 따라가지 말고 미리 세기', why: '반주를 듣고 나서 부르면 반응하는 시간만큼 늘 늦어요. 박은 예상해서 맞추는 거예요.', body: ['"하나 그리고 둘 그리고"처럼 박을 쪼개 세요.', '첫 자음은 박보다 살짝 앞에, 모음이 박 위에 오게 해요. 숨은 반 박 먼저 마셔요.'], check: '리포트의 "전체적으로 늦게 들어가요"가 사라지면 돼요.' },
  { t: '몸 풀기: 빨대·입술 떨기', why: '입을 반쯤 막고 소리를 내면 입 안 압력이 성대를 받쳐 줘서 적은 힘으로 소리가 나요(소리를 시작하는 데 드는 압력이 낮아진다고 봐요). 목에 무리 없이 숨과 소리의 균형을 잡는 데 좋아요.', body: ['빨대를 물고 "우—"로 사이렌 2분.', '빨대가 없으면 입술을 떨며 "부르르—".'], check: '몸 풀기 뒤 사이렌을 했을 때 끊김이 줄어들면 효과가 있는 거예요.', drill: 'siren' },
  { t: '귀: 반음의 몇 분의 1을 듣기', why: '스스로 고치려면 틀린 걸 들을 수 있어야 해요. 보통은 반음의 절반(50센트)쯤 어긋나야 알아채는데, 노래를 잘한다고 느끼는 건 그보다 훨씬 작은 차이예요.', body: ['귀 훈련에서 두 음 중 어느 쪽이 높은지 맞혀요.', '리포트의 "정답 음 → 내 것" 버튼으로 내가 틀린 만큼을 직접 들어요.'], check: '귀 훈련 결과가 25센트 아래면 충분히 좋은 귀예요.', drill: 'ear' },
];

export function makePractice({ io, $, ensureMic, getRange }) {
  const P = { drill: null, trail: [], center: 60, raf: 0, st: null };

  function defaultNotes() {
    const r = getRange();
    if (r) { const lo = Math.round(r.low), hi = Math.round(r.high); return [lo + 2, Math.round((lo + hi) / 2), hi - 1]; }
    return [57, 60, 62];
  }

  function stop() {
    stopTones();
    cancelAnimationFrame(P.raf);
    if (P.st && P.st.timer) clearTimeout(P.st.timer);
    P.drill = null; P.st = null;
  }

  function panel(title, how) {
    $('drillPanel').hidden = false;
    $('drillTitle').textContent = title;
    $('drillHow').textContent = how;
    $('drillResult').innerHTML = '';
    $('drillNeedle').hidden = true; $('drillLevel').hidden = true;
    $('drillBig').textContent = ''; $('drillSub').textContent = '';
  }
  function buttons(list) {
    const row = $('drillBtns');
    row.innerHTML = '';
    for (const b of list) {
      const el = document.createElement('button');
      el.className = b.primary ? 'primary' : 'ghost';
      el.textContent = b.text;
      el.addEventListener('click', b.fn);
      row.appendChild(el);
    }
  }
  function loop() {
    if (!P.drill) return;
    const t = now();
    while (P.trail.length && P.trail[0].t < t - 7) P.trail.shift();
    const st = P.st || {};
    const tgt = st.dispTarget ?? st.target ?? null;
    const recent = P.trail.filter((p) => p.midi != null && p.t > t - 1.5).map((p) => p.midi);
    const want = tgt != null ? tgt : recent.length >= 4 ? median(recent) : P.center;
    P.center += (Math.max(40, Math.min(84, want)) - P.center) * 0.08;
    drawDrill($('drillCanvas'), { now: t, trail: P.trail, target: P.drill === 'breath' || P.drill === 'ear' ? null : tgt, center: P.center, tol: 15 });
    P.raf = requestAnimationFrame(loop);
  }
  async function begin(id) {
    stop();
    if (id !== 'ear' && !(await ensureMic())) { panel(DRILLS[id].name, '마이크가 켜져야 할 수 있어요. 위쪽 "부르기" 화면에서 마이크를 켜 주세요.'); return false; }
    await io.ensure();
    P.drill = id; P.trail = [];
    P.raf = requestAnimationFrame(loop);
    return true;
  }

  // ---------- 음 맞추기 ----------
  async function openMatch(notes) {
    if (!(await begin('match'))) return;
    const list = notes && notes.length ? notes.map(Math.round) : defaultNotes();
    P.st = { list, k: 0, target: list[0], phase: 'idle', results: [] };
    panel(DRILLS.match.name, DRILLS.match.how);
    $('drillNeedle').hidden = false;
    matchUi();
  }
  function matchUi() {
    const st = P.st;
    $('drillBig').textContent = nn(st.target);
    $('drillSub').textContent = st.list.length > 1 ? `${st.k + 1} / ${st.list.length}번째 음` : '';
    buttons([
      { text: '음 듣기', primary: true, fn: () => matchListen() },
      { text: '반음 낮게', fn: () => { st.target--; st.list[st.k] = st.target; matchUi(); matchListen(); } },
      { text: '반음 높게', fn: () => { st.target++; st.list[st.k] = st.target; matchUi(); matchListen(); } },
      ...(st.list.length > 1 ? [{ text: '다음 음', fn: () => matchNext() }] : []),
    ]);
  }
  function matchListen() {
    const st = P.st;
    const end = playTones(io.ctx, [{ midi: st.target, dur: 1.4 }]);
    st.phase = 'wait'; st.listenEnd = end; st.firstAt = null; st.first = null; st.lockFrom = null; st.dispTarget = st.target;
    $('needleText').textContent = '듣고 나서 따라 내 보세요';
  }
  function matchNext() {
    const st = P.st;
    st.k = (st.k + 1) % st.list.length;
    st.target = st.list[st.k];
    st.phase = 'idle';
    matchUi();
    matchListen();
  }
  function matchLevel(midi, t) {
    const st = P.st;
    if (st.phase !== 'wait' && st.phase !== 'sing') return;
    if (io.ctx.currentTime < st.listenEnd - 0.05) return; // 음이 나오는 동안 마이크로 들어온 소리는 무시
    if (midi == null) { if (st.phase === 'sing' && t - (st.lastV || 0) > 0.6) st.lockFrom = null; setNeedle(null); return; }
    st.lastV = t;
    const dev = foldCents((midi - st.target) * 100);
    st.dispTarget = st.target + 12 * Math.round((midi - st.target) / 12);
    if (st.phase === 'wait') { st.phase = 'sing'; st.firstAt = t; st.firstVals = []; }
    if (t - st.firstAt < 0.35) st.firstVals.push(dev);
    else if (st.first == null && st.firstVals.length) st.first = median(st.firstVals);
    setNeedle(dev);
    if (Math.abs(dev) <= 15) {
      if (st.lockFrom == null) st.lockFrom = t;
      if (t - st.lockFrom >= 1) {
        st.phase = 'done';
        const r = { midi: st.target, first: st.first ?? dev, took: st.lockFrom - st.firstAt };
        st.results.push(r);
        $('needleText').textContent = `퍼펙트! ${r.took < 0.4 ? '바로' : r.took.toFixed(1) + '초 만에'} 맞췄어요 · 첫 소리 ${sgn(r.first)}센트`;
        $('drillNeedle').classList.add('win');
        setTimeout(() => $('drillNeedle').classList.remove('win'), 700);
        matchResults();
        if (st.list.length > 1) st.timer = setTimeout(() => { if (P.drill === 'match') matchNext(); }, 1600);
      }
    } else st.lockFrom = null;
  }
  function setNeedle(dev) {
    const el = $('needleDot');
    if (dev == null) { el.style.opacity = 0.25; return; }
    el.style.opacity = 1;
    const c = Math.max(-60, Math.min(60, dev));
    el.style.left = `${50 + (c / 60) * 50}%`;
    const a = Math.abs(dev);
    el.className = a <= 15 ? 'ok' : a <= 35 ? 'near' : 'off';
    if (P.st && P.st.phase === 'sing') $('needleText').textContent = a <= 15 ? `딱 맞아요 (${sgn(dev)}센트) 그대로 유지!` : dev < 0 ? `${Math.round(a)}센트 낮아요 → 조금 올려요` : `${Math.round(a)}센트 높아요 → 조금 내려요`;
  }
  function matchResults() {
    const rs = P.st.results;
    if (!rs.length) return;
    const fm = mean(rs.map((r) => Math.abs(r.first)));
    $('drillResult').innerHTML = `<div class="dres"><b>맞춘 음 ${rs.length}개</b> · 첫 소리 평균 ±${Math.round(fm)}센트 · 맞추기까지 평균 ${mean(rs.map((r) => r.took)).toFixed(1)}초</div><p class="hint">${fm <= 20 ? '첫 소리부터 거의 맞아요. 머릿속으로 먼저 듣는 게 잘 되고 있어요.' : fm <= 45 ? '첫 소리는 조금 빗나갔다가 찾아가요. 내기 전에 속으로 한 번 더 들어 보세요.' : '첫 소리가 많이 빗나가요. 음을 들은 뒤 허밍("음—")으로 먼저 맞추고 입을 여는 순서로 해 보세요.'}</p>` +
      `<ul class="dlist">${rs.slice(-6).map((r) => `<li>${esc(noteKo(r.midi))}: 첫 소리 ${sgn(r.first)}센트, ${r.took.toFixed(1)}초</li>`).join('')}</ul>`;
  }

  // ---------- 긴 음 곧게 ----------
  async function openSustain(notes) {
    if (!(await begin('sustain'))) return;
    const target = notes && notes.length ? Math.round(notes[0]) : defaultNotes()[1];
    P.st = { target, phase: 'idle', vals: [], dbs: [] };
    panel(DRILLS.sustain.name, DRILLS.sustain.how);
    $('drillLevel').hidden = false;
    sustainUi();
  }
  function sustainUi() {
    const st = P.st;
    $('drillBig').textContent = nn(st.target);
    $('drillSub').textContent = '음을 듣고 "아—" 5초';
    buttons([
      { text: '음 듣고 시작', primary: true, fn: () => { st.end = playTones(io.ctx, [{ midi: st.target, dur: 1.2 }]); st.phase = 'wait'; st.vals = []; st.dbs = []; st.dispTarget = st.target; $('drillSub').textContent = '이제 "아—"'; } },
      { text: '반음 낮게', fn: () => { st.target--; sustainUi(); } },
      { text: '반음 높게', fn: () => { st.target++; sustainUi(); } },
    ]);
  }
  function sustainLevel(midi, t, lv) {
    const st = P.st;
    if (st.phase !== 'wait' && st.phase !== 'sing') return;
    if (io.ctx.currentTime < st.end) return;
    const db = 20 * Math.log10(lv + 1e-9);
    if (midi == null) {
      if (st.phase === 'sing' && t - st.lastV > 0.35) sustainDone(t);
      return;
    }
    st.lastV = t;
    if (st.phase === 'wait') { st.phase = 'sing'; st.t0 = t; }
    st.dispTarget = st.target + 12 * Math.round((midi - st.target) / 12);
    const el = t - st.t0;
    if (el > 0.4) { st.vals.push({ t: el, c: foldCents((midi - st.target) * 100) }); st.dbs.push(db); }
    $('drillBig').textContent = `${Math.min(5, el).toFixed(1)}초`;
    const recent = st.vals.filter((v) => v.t > el - 1).map((v) => v.c);
    $('drillSub').textContent = recent.length > 5 ? `지금 흔들림 ±${Math.round(stdev(recent))}센트 · 평균 ${sgn(mean(recent))}센트` : '';
    levelBar(db, st.dbs.length > 10 ? median(st.dbs) : db);
    if (el >= 5.2) sustainDone(t);
  }
  function sustainDone() {
    const st = P.st;
    st.phase = 'done';
    const v = st.vals;
    if (v.length < 20) { $('drillResult').innerHTML = '<p class="hint">너무 짧게 잡혔어요. 한 음을 끊지 말고 5초 이어 주세요.</p>'; sustainUi(); return; }
    const cs = v.map((x) => x.c);
    const m = mean(cs);
    // 고르게 오르내리는 기울기를 빼고 남는 흔들림
    const xs = v.map((x) => x.t), mx = mean(xs);
    let sxy = 0, sxx = 0;
    for (let i = 0; i < v.length; i++) { sxy += (xs[i] - mx) * (cs[i] - m); sxx += (xs[i] - mx) ** 2; }
    const sl = sxx ? sxy / sxx : 0;
    const wob = stdev(cs.map((c, i) => c - m - sl * (xs[i] - mx)));
    const tail = mean(v.filter((x) => x.t > v[v.length - 1].t - 1).map((x) => x.c)), head = mean(v.filter((x) => x.t < 1.5).map((x) => x.c));
    const droop = tail - head;
    const dbw = stdev(st.dbs);
    const good = (b) => `<span class="${b ? 'okc' : 'badc'}">${b ? '좋아요' : '고쳐 봐요'}</span>`;
    $('drillResult').innerHTML = `<div class="dres"><b>${v[v.length - 1].t.toFixed(1)}초</b> 유지</div><ul class="dlist">
      <li>평균 높이 ${sgn(m)}센트 ${good(Math.abs(m) <= 20)}</li>
      <li>흔들림 ±${Math.round(wob)}센트 ${good(wob <= 12)} <span class="hint">(±12 안이면 곧은 소리, 비브라토를 넣었다면 더 커요)</span></li>
      <li>끝 처짐 ${sgn(droop)}센트 ${good(droop > -20)}</li>
      <li>크기 출렁임 ±${dbw.toFixed(1)}dB ${good(dbw <= 3)}</li></ul>
      <p class="hint">${droop <= -20 ? '끝으로 갈수록 내려가요. 마지막 1초에 "살짝 올린다"는 생각으로 숨을 더 대 주세요.' : wob > 12 ? '음이 흔들려요. "스—"로 숨을 고르게 내는 연습을 먼저 하고 다시 해 보세요.' : dbw > 3 ? '높이는 곧은데 크기가 출렁여요. 숨을 밀었다 놓았다 하지 말고 일정하게 내보내요.' : '곧고 고른 긴 음이에요. 반음씩 올려 가며 같은 결과가 나오는지 해 보세요.'}</p>`;
    sustainUi();
  }

  // ---------- 숨 길이 ----------
  async function openBreath() {
    if (!(await begin('breath'))) return;
    P.st = { phase: 'idle', dbs: [] };
    panel(DRILLS.breath.name, DRILLS.breath.how);
    $('drillLevel').hidden = false;
    $('drillBig').textContent = '0.0초';
    buttons([{ text: '시작(먼저 1초 조용히)', primary: true, fn: () => { Object.assign(P.st, { phase: 'floor', floor: [], t0: now(), dbs: [], on: null }); $('drillSub').textContent = '1초 동안 조용히 있어 주세요…'; } }]);
  }
  function breathLevel(lv, t) {
    const st = P.st;
    const db = 20 * Math.log10(lv + 1e-9);
    if (st.phase === 'floor') {
      st.floor.push(db);
      if (t - st.t0 > 1) { st.thr = Math.max(median(st.floor) + 12, -62); st.phase = 'wait'; $('drillSub').textContent = '이제 숨을 채우고 "스—"'; }
      return;
    }
    if (st.phase !== 'wait' && st.phase !== 'on') { levelBar(db, null); return; }
    const loud = db > st.thr;
    if (st.phase === 'wait') { levelBar(db, null); if (loud) { st.phase = 'on'; st.on = t; st.lastLoud = t; } return; }
    if (loud) { st.lastLoud = t; st.dbs.push(db); }
    const el = st.lastLoud - st.on;
    $('drillBig').textContent = `${el.toFixed(1)}초`;
    const mid = st.dbs.length > 15 ? median(st.dbs) : null;
    levelBar(db, mid);
    $('drillSub').textContent = mid != null ? (Math.abs(db - mid) <= 3 ? '고르게 잘 나가요' : db < mid ? '약해졌어요, 일정하게' : '세졌어요, 일정하게') : '';
    if (t - st.lastLoud > 0.45 && el > 0.8) {
      st.phase = 'done';
      const sd = stdev(st.dbs.slice(Math.floor(st.dbs.length * 0.1), Math.floor(st.dbs.length * 0.9)));
      const n1 = st.dbs.length;
      const firstQ = median(st.dbs.slice(0, Math.max(1, Math.floor(n1 / 4)))), lastQ = median(st.dbs.slice(Math.floor((n1 * 3) / 4)));
      $('drillResult').innerHTML = `<div class="dres"><b>${el.toFixed(1)}초</b> · 고른 정도 ±${sd.toFixed(1)}dB</div><p class="hint">${el >= 25 ? '숨이 길어요.' : el >= 15 ? '보통이에요. 25초를 목표로 해 보세요.' : '짧은 편이에요. 들이쉴 때 옆구리가 벌어지는지 확인하고, 처음부터 세게 내지 말고 작게 시작해 보세요.'} ${sd <= 2.5 ? '세기도 고르게 유지했어요.' : '세기가 출렁였어요. 처음 세기를 끝까지 지키는 게 길이보다 더 중요해요.'}${firstQ - lastQ > 6 ? ' 뒤로 갈수록 약해졌어요. 갈비뼈를 천천히 닫으며 버텨 보세요.' : ''}</p>`;
      openBreathAgain();
    }
  }
  function openBreathAgain() { buttons([{ text: '다시 하기', primary: true, fn: () => { Object.assign(P.st, { phase: 'floor', floor: [], t0: now(), dbs: [] }); $('drillBig').textContent = '0.0초'; $('drillSub').textContent = '1초 동안 조용히…'; } }]); }

  function levelBar(db, mid) {
    const pct = (d) => Math.max(0, Math.min(100, ((d + 70) / 60) * 100));
    $('levelFill').style.width = pct(db) + '%';
    const band = $('levelBand');
    if (mid == null) { band.hidden = true; return; }
    band.hidden = false;
    band.style.left = pct(mid - 3) + '%';
    band.style.width = pct(mid + 3) - pct(mid - 3) + '%';
  }

  // ---------- 사이렌 ----------
  async function openSiren() {
    if (!(await begin('siren'))) return;
    P.st = { phase: 'idle' };
    panel(DRILLS.siren.name, DRILLS.siren.how);
    buttons([{ text: '시작', primary: true, fn: sirenStart }]);
  }
  function sirenStart() {
    Object.assign(P.st, { phase: 'wait', pts: [], t0: now() });
    $('drillBig').textContent = '"우—" 낮게에서 높게, 다시 낮게';
    $('drillSub').textContent = '끝나면 잠깐 멈추면 결과가 나와요';
    buttons([{ text: '끝내기', primary: true, fn: sirenDone }]);
  }
  function sirenLevel(midi, t) {
    const st = P.st;
    if (st.phase !== 'wait' && st.phase !== 'on') return;
    if (midi != null) { if (st.phase === 'wait') st.phase = 'on'; st.pts.push({ t, midi }); st.lastV = t; }
    else if (st.phase === 'on' && t - st.lastV > 0.8 && st.pts.length > 40) sirenDone();
  }
  function sirenDone() {
    const st = P.st;
    if (!st || st.phase === 'done') return;
    st.phase = 'done';
    const pts = st.pts;
    if (pts.length < 30) { $('drillResult').innerHTML = '<p class="hint">소리가 너무 짧게 잡혔어요. 끊지 말고 길게 이어 주세요.</p>'; buttons([{ text: '다시 하기', primary: true, fn: sirenStart }]); return; }
    const ms = pts.map((p) => p.midi);
    const lo = Math.min(...ms), hi = Math.max(...ms);
    const breaks = [];
    for (let i = 1; i < pts.length; i++) {
      const dt = pts[i].t - pts[i - 1].t, dm = pts[i].midi - pts[i - 1].midi;
      if ((dt < 0.12 && Math.abs(dm) > 1.6) || (dt > 0.15 && dt < 0.8)) breaks.push((pts[i].midi + pts[i - 1].midi) / 2);
    }
    const where = [...new Set(breaks.map((m) => Math.round(m)))].slice(0, 3);
    $('drillResult').innerHTML = `<div class="dres"><b>${nn(lo)} ~ ${nn(hi)}</b> (${Math.round(hi - lo)}반음)</div><p class="hint">${breaks.length === 0 ? '끊기거나 튀는 곳 없이 이어졌어요. 진성과 가성이 부드럽게 이어지고 있어요.' : `끊기거나 튄 곳 ${breaks.length}군데: ${where.map((m) => noteKo(m)).join(', ')} 근처. 그 높이에 다가갈 때 소리를 줄이고, 빨대나 입술 떨기로 같은 사이렌을 해 보세요.`}</p>`;
    buttons([{ text: '다시 하기', primary: true, fn: sirenStart }]);
  }

  // ---------- 귀 훈련 ----------
  async function openEar() {
    if (!(await begin('ear'))) return;
    P.st = { d: 100, n: 0, hist: [], right: 0 };
    panel(DRILLS.ear.name, DRILLS.ear.how);
    earNext();
  }
  function earNext() {
    const st = P.st;
    if (st.n >= 12) return earDone();
    const r = getRange();
    const base = (r ? Math.round((r.low + r.high) / 2) : 60) + Math.floor(Math.random() * 5) - 2;
    st.up = Math.random() < 0.5;
    st.base = base;
    $('drillBig').textContent = `${st.n + 1} / 12`;
    $('drillSub').textContent = `차이 ${Math.round(st.d)}센트`;
    const play = () => playTones(io.ctx, [{ midi: base, dur: 0.9 }, { midi: base, cents: st.up ? st.d : -st.d, dur: 0.9 }], { gap: 0.25 });
    play();
    buttons([
      { text: '두 번째가 낮아요', fn: () => earAnswer(false) },
      { text: '두 번째가 높아요', fn: () => earAnswer(true) },
      { text: '다시 듣기', fn: play },
    ]);
  }
  function earAnswer(up) {
    const st = P.st;
    const ok = up === st.up;
    st.hist.push({ d: st.d, ok });
    st.n++;
    if (ok) { st.right++; if (st.right >= 2) { st.d = Math.max(5, st.d * 0.7); st.right = 0; } } else { st.d = Math.min(200, st.d * 1.4); st.right = 0; }
    $('drillResult').innerHTML = `<p class="hint">${ok ? '맞았어요.' : `아쉬워요. 두 번째가 ${st.up ? '높았어요' : '낮았어요'}.`}</p>`;
    st.timer = setTimeout(() => { if (P.drill === 'ear') earNext(); }, 650);
  }
  function earDone() {
    const st = P.st;
    const thr = mean(st.hist.slice(-6).map((h) => h.d));
    $('drillBig').textContent = `약 ${Math.round(thr)}센트`;
    $('drillSub').textContent = '이만큼의 차이까지 구분했어요';
    $('drillResult').innerHTML = `<p class="hint">${thr <= 15 ? '아주 예민한 귀예요. 음정이 틀린다면 귀보다 목의 감각 문제예요. "음 맞추기"를 하세요.' : thr <= 30 ? '좋은 귀예요. 노래하면서 생기는 어긋남(20~40센트)을 스스로 들을 수 있어요.' : thr <= 60 ? '보통이에요. 리포트의 "정답 음 → 내 것" 버튼으로 내가 틀린 만큼을 자주 들어 보세요.' : '큰 차이부터 천천히 익히면 돼요. 이 연습을 며칠 반복하면 숫자가 줄어요.'}</p>`;
    buttons([{ text: '다시 하기', primary: true, fn: () => { Object.assign(P.st, { d: 100, n: 0, hist: [], right: 0 }); earNext(); } }]);
  }

  function onLevel(l) {
    if (!P.drill || !P.st) return;
    const t = now();
    const midi = l.f0 > 0 ? hzToMidi(l.f0) : null;
    if (P.drill !== 'ear' && P.drill !== 'breath') P.trail.push({ t, midi });
    if (P.drill === 'match') matchLevel(midi, t);
    else if (P.drill === 'sustain') sustainLevel(midi, t, l.mic);
    else if (P.drill === 'breath') breathLevel(l.mic, t);
    else if (P.drill === 'siren') sirenLevel(midi, t);
  }

  function open(d) {
    const id = d && d.id ? d.id : d;
    const notes = d && d.notes;
    $('drillPanel').hidden = false;
    requestAnimationFrame(() => $('drillPanel').scrollIntoView({ behavior: 'smooth', block: 'start' }));
    if (id === 'match') return openMatch(notes);
    if (id === 'sustain') return openSustain(notes);
    if (id === 'breath') return openBreath();
    if (id === 'siren') return openSiren();
    if (id === 'ear') return openEar();
  }

  return { open, onLevel, stop };
}
