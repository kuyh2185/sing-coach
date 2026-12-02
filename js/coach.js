// 분석 숫자를 사람 말로 바꾼다. 미리 써 둔 규칙만 쓴다(외부 AI 호출 없음).
// 코칭 하나 = 무엇이(detail) → 왜 그런지(why) → 몸으로 이렇게(steps) → 소리로 확인(check) + 들어 보기(listen) + 연습실(drill)
import { noteKo, noteName } from './dsp.js';

const pct = (v) => Math.round(v * 100) + '%';
const cents = (v) => (v > 0 ? '+' : '') + Math.round(v) + '센트';
export const nn = (m) => `${noteKo(m)}(${noteName(m)})`;
export const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
// 음 이름 뒤 조사: "솔"은 받침이 있어 을/은, "도#"(샵)도 받침, 나머지는 를/는
const batchim = (m) => { const t = noteKo(m); return t.endsWith('#') || t.endsWith('솔'); };
const eul = (m) => noteKo(m) + (batchim(m) ? '을' : '를');
const eun = (m) => noteKo(m) + (batchim(m) ? '은' : '는');
const howFar = (c) => {
  const a = Math.abs(c);
  return a >= 80 ? '거의 반음' : a >= 40 ? `반음의 ${Math.round(a)}%(듣는 사람 대부분이 어긋났다고 느끼는 정도)` : a >= 20 ? `반음의 ${Math.round(a)}%(귀 밝은 사람은 알아채는 정도)` : `반음의 ${Math.round(a)}%`;
};

// 정답 음과 내가 낸 높이를 귀로 비교하는 버튼 묶음
function compareListen(midi, dev, clip) {
  const L = [
    { label: '정답 음', notes: [{ midi, dur: 1.4 }] },
    { label: `내가 낸 높이(${cents(dev)})`, notes: [{ midi, cents: dev, dur: 1.4 }] },
    { label: '정답 → 내 것 이어서', notes: [{ midi, dur: 1.1 }, { midi, cents: dev, dur: 1.1 }] },
  ];
  if (clip) L.push({ label: `내 녹음 ${mmss(clip.s)}`, clip: { s: Math.max(0, clip.s - 0.3), e: clip.e + 0.3 } });
  return L;
}

// 반환: { headline, findings:[...], worst:[{s,e,why}], caveats:[], plan:[{title, how, drill?}] }
export function coach(rep, prev = null) {
  const F = [];
  const caveats = [];
  const add = (f) => F.push(f);
  const p = rep.pitch, r = rep.rhythm, st = rep.stability, g = rep.register, b = rep.breath;

  if (rep.sungSec < 8) {
    return { headline: '목소리가 거의 잡히지 않았어요', findings: [{ tone: 'fix', area: '녹음', title: '부른 소리가 너무 짧거나 작아요', detail: `목소리로 잡힌 시간이 ${Math.round(rep.sungSec)}초예요. 마이크를 맞게 골랐는지, 입과 너무 멀지 않은지 확인해 주세요.` }], worst: [], caveats, plan: [] };
  }
  if (rep.refFailed === 'no-melody') caveats.push('이 소리에서는 멜로디를 뽑지 못했어요. 그래서 원곡 비교 없이 내 음만 분석했어요. 소리 공유 때 "탭 오디오도 공유"가 켜져 있었는지 확인해 주세요.');
  if (rep.refFailed === 'no-match') caveats.push('뽑은 멜로디와 내 노래가 겹치는 곳을 찾지 못했어요. 그래서 원곡 비교 없이 내 음만 분석했어요. 스피커로 틀었다면 이어폰을 써 주세요.');

  // ----- 음정: 콕 집은 약한 음 -----
  if (p) {
    if (p.songRange) add({ tone: 'info', area: '음정', title: `이번에 부른 음역은 ${nn(p.songRange.low)} ~ ${nn(p.songRange.high)}예요`, detail: `${p.free ? '내가 낸 음' : '원곡 멜로디를 내가 부른 옥타브로 옮긴 음'} 가운데 아주 드문 끝 음을 뺀 범위예요. 아래 "불안한 음"은 이 안에서만 찾아요.` });
    const weak = p.weakNotes || [];
    if (weak.length) {
      const w0 = weak[0];
      const list = weak.map((w) => `${nn(w.midi)} ${w.n}번, 평균 ${cents(w.meanDev)}`).join(' · ');
      const flat = w0.meanDev < 0;
      add({
        tone: 'fix', area: '음정',
        title: weak.length === 1 ? `${nn(w0.midi)}에서 음이 ${flat ? '낮아요' : '높아요'}` : `불안한 음: ${weak.map((w) => noteKo(w.midi)).join(', ')}`,
        detail: `${list}. 가장 문제인 ${eun(w0.midi)} ${howFar(w0.meanDev)}만큼 ${flat ? '낮아요' : '높아요'}. 잘 부른다고 느껴지는 건 ±20센트 안쪽이에요.`,
        why: flat
          ? '특정 음에서만 낮다면 귀가 아니라 "그 높이를 내는 몸의 감각"이 아직 덜 잡힌 경우가 많아요. 음을 내기 전에 머릿속으로 그 음을 먼저 듣지 않으면, 몸은 익숙한(조금 낮은) 자리에 내려앉아요.'
          : '특정 음에서만 높다면 그 음 앞에서 힘을 주며 밀어 올리는 경우가 많아요. 세게 낼수록 음이 떠요.',
        steps: [
          '아래 버튼으로 "정답 음"과 "내가 낸 높이"를 번갈아 들어 보세요. 차이가 들리면 반은 고친 거예요.',
          `연습실 "음 맞추기"에서 ${eul(w0.midi)} 바늘 가운데(±15센트)에 1초 머무를 때까지 맞춰 보세요. 눈으로 보면서 맞추는 연습이 귀로만 하는 것보다 빨리 늘어요.`,
          flat ? '노래에서는 이 음 바로 앞 음을 부를 때 다음 음을 속으로 미리 떠올리고, "위에서 살짝 내려앉듯" 내 보세요.' : '노래에서는 이 음을 작게, 가볍게 먼저 맞춘 다음 원래 크기로 키워 보세요.',
        ],
        check: '음 맞추기에서 처음 소리 낸 순간 바늘이 이미 가운데 근처에 있으면 몸이 그 높이를 기억한 거예요.',
        listen: compareListen(w0.midi, w0.meanDev, w0.worst && w0.worst[0]),
        drill: { id: 'match', notes: weak.map((w) => w.midi), label: `${weak.map((w) => noteKo(w.midi)).join(', ')} 맞추기` },
      });
    } else if (p.byNote && p.byNote.length >= 4) {
      add({ tone: 'good', area: '음정', title: '특히 불안한 음은 없어요', detail: '음마다 따로 봐도 크게 어긋나는 음이 없어요.' });
    }
  }

  // ----- 음정: 전체 경향(원곡 비교) -----
  if (p && !p.free) {
    if (rep.octaveShift) add({ tone: 'info', area: '음정', title: `원곡보다 ${Math.abs(rep.octaveShift)}옥타브 ${rep.octaveShift < 0 ? '낮게' : '높게'} 불렀어요`, detail: '옥타브만 다른 것은 틀린 음이 아니라서, 같은 음으로 보고 판정했어요.' });
    if (p.coverage < 0.6) add({ tone: 'info', area: '음정', title: `뽑힌 멜로디의 ${pct(p.coverage)}에서만 내 목소리가 겹쳤어요`, detail: '안 부른 부분, 그리고 전주·간주의 악기 소리가 멜로디로 잡힌 부분은 점수에서 빼고 부른 부분만 판정했어요.' });
    if (p.score >= 85) add({ tone: 'good', area: '음정', title: '음정이 대체로 정확해요', detail: `부른 음 가운데 ${pct(p.okRate)}가 맞았어요(±35센트 안).` });
    if (p.meanDev <= -15 && p.flatRate > p.sharpRate + 0.08) {
      add({
        tone: 'fix', area: '음정', title: '전체적으로 음이 낮게 깔려요', detail: `평균 ${cents(p.meanDev)}, 낮게 부른 음이 ${pct(p.flatRate)}예요.`,
        why: '노래 전체가 낮다면 대부분 숨 압력이 약하거나, 소리를 어둡고 무겁게 내려는 습관 때문이에요. 성대는 공기 압력이 받쳐 줘야 정확한 높이에서 떨려요.',
        steps: ['말할 때보다 조금 밝은 표정(광대를 살짝 올린 채)으로 불러 보세요. 소리가 밝아지면 음도 같이 제자리로 올라와요.', '프레이즈 앞에서 숨을 넉넉히 마시고, 첫 음을 "위에서 내려앉듯" 내 보세요.', '연습실 "음 맞추기"로 노래에서 자주 나오는 음 세 개를 맞춰 보세요.'],
        check: '녹음을 들었을 때 소리가 "졸린 듯" 들리면 낮게 깔린 거예요. 밝게 부른 녹음과 비교해 보세요.',
        drill: p.songRange ? { id: 'match', notes: [p.songRange.low + 2, Math.round((p.songRange.low + p.songRange.high) / 2), p.songRange.high - 1], label: '노래에 나오는 음 맞추기' } : null,
      });
    } else if (p.meanDev >= 15 && p.sharpRate > p.flatRate + 0.08) {
      add({
        tone: 'fix', area: '음정', title: '전체적으로 음이 높아요', detail: `평균 ${cents(p.meanDev)}, 높게 부른 음이 ${pct(p.sharpRate)}예요.`,
        why: '긴장해서 목과 턱에 힘이 들어가면 음이 떠요. 세게 밀어 낼수록 더 그래요.',
        steps: ['같은 구간을 절반 크기의 소리로 불러 음을 맞춘 다음, 크기만 키워 보세요.', '부르기 전에 어깨를 한 번 올렸다 툭 떨어뜨리고, 턱을 손으로 살짝 내려 힘을 빼 보세요.'],
        check: '작게 부른 녹음과 크게 부른 녹음의 음정 점수를 비교해 보세요. 크게 부를 때만 높으면 힘 문제예요.',
      });
    }
    const bd = p.bands;
    if (bd && bd.high && bd.low) {
      const hiName = `${noteKo(bd.cutHigh)} 이상`;
      if (bd.high.meanDev < -15 && bd.high.meanDev < bd.low.meanDev - 12) {
        add({
          tone: 'fix', area: '음정', title: `높은 음(${hiName})에서 음이 처져요`, detail: `높은 음대(주로 ${noteKo(bd.high.from)}~${noteKo(bd.high.to)})가 평균 ${cents(bd.high.meanDev)}, 낮은 음대는 ${cents(bd.low.meanDev)}예요.`,
          why: '높은 음은 성대가 더 길고 얇게 늘어나야 하고, 그만큼 숨이 꾸준히 받쳐 줘야 해요. 겁이 나서 소리를 줄이거나, 반대로 목으로 밀어 올리면 둘 다 음이 모자라게 돼요.',
          steps: ['고음 직전에 숨을 미리 채우세요. 고음 바로 앞에서 급하게 마시면 늦어요.', '"아"처럼 크게 벌어지는 모음은 "어"나 "오" 쪽으로 살짝 좁혀서 내 보세요. 입을 옆으로 찢지 말고 턱을 아래로 내려요.', '그 구간을 입술 떨기("부르르")나 빨대 불기로 먼저 불러 음 길을 익히고, 그다음 가사로 불러요.', '어려우면 한 키 낮춰 정확히 맞춘 뒤 원래 키로 올려요.'],
          check: '입술 떨기로 부를 때는 맞는데 가사로 부를 때만 처지면, 모음 모양과 목 힘이 원인이에요.',
          listen: compareListen(Math.round((bd.high.from + bd.high.to) / 2), bd.high.meanDev),
          drill: { id: 'match', notes: [bd.high.from, bd.high.to], label: '높은 음 맞추기' },
        });
      } else if (bd.high.meanDev > 18 && bd.high.meanDev > bd.low.meanDev + 12) {
        add({
          tone: 'fix', area: '음정', title: `높은 음(${hiName})에서 음이 떠요`, detail: `높은 음대(주로 ${noteKo(bd.high.from)}~${noteKo(bd.high.to)})가 평균 ${cents(bd.high.meanDev)}예요.`,
          why: '고음을 세게 밀어 올리면 목에 힘이 들어가면서 음이 목표보다 위로 튀어요.',
          steps: ['같은 음을 가성으로 가볍게 먼저 맞추고, 그 높이를 기억한 채 다시 불러 보세요.', '고음에서 소리 크기를 한 단계 줄여 보세요. 음이 맞으면 그다음 크기를 올려요.'],
          listen: compareListen(Math.round((bd.high.from + bd.high.to) / 2), bd.high.meanDev),
        });
      }
      if (bd.low.meanDev > 18 && bd.low.meanDev > bd.high.meanDev + 12) add({ tone: 'fix', area: '음정', title: '낮은 음이 떠 있어요', detail: `낮은 음대(주로 ${noteKo(bd.low.from)}~${noteKo(bd.low.to)})가 평균 ${cents(bd.low.meanDev)}예요.`, why: '저음은 소리를 누르려고 하면 오히려 목이 긴장해서 음이 떠요.', steps: ['저음은 말하듯 편하게, 크기를 줄여서 내 보세요.'] });
      else if (bd.low.score < bd.high.score - 15 && bd.low.score < 70) add({ tone: 'fix', area: '음정', title: '낮은 음이 불안해요', detail: `낮은 음대 점수가 ${bd.low.score}점으로, 높은 음대(${bd.high.score}점)보다 낮아요.`, why: '가장 낮은 음이 내 음역 아래쪽 끝에 걸리면 소리가 흐려지고 음이 흔들려요.', steps: ['저음에서 숨을 덜 쓰고 소리를 작게 내 보세요.', '그래도 안 되면 키를 1~2 올려 부르는 편이 나아요.'] });
    }
    if (p.offRate > 0.2) add({ tone: 'fix', area: '음정', title: '다른 음으로 부른 곳이 많아요', detail: `부른 음의 ${pct(p.offRate)}가 반음의 70% 넘게 벗어났어요. 살짝 어긋난 정도가 아니라 멜로디가 다른 경우예요.`, why: '이 정도면 음정보다 멜로디를 아직 정확히 못 외운 경우가 많아요(멜로디 추출이 틀린 구간일 수도 있어요).', steps: ['아래 "아쉬운 구간"에서 원곡을 다시 듣고, 가사 없이 "라라라"로 천천히 따라 불러 멜로디부터 외워요.', '유튜브로 불렀다면 "느리게 반복"으로 0.75배속에서 먼저 맞춰 보세요.'] });
  } else if (p && p.free) {
    add({ tone: 'info', area: '음정', title: `부른 키는 ${p.key}로 보여요`, detail: `원곡 없이 불러서, 내 음들이 반음 눈금에 얼마나 정확히 앉는지만 봤어요. 평균 ${Math.round(p.absDev)}센트 벗어나요(10 안쪽이면 아주 정확, 25면 아무렇게나 낸 수준).` });
    if (p.score >= 80) add({ tone: 'good', area: '음정', title: '음과 음 사이 간격이 정확해요', detail: '음들이 반음 눈금에 고르게 잘 앉아 있어요.' });
    else if (p.score < 50) add({ tone: 'fix', area: '음정', title: '음이 눈금 사이에 걸쳐 있어요', detail: `음마다 평균 ${Math.round(p.absDev)}센트씩 어긋나요.`, why: '음과 음 사이 거리(간격) 감각이 아직 덜 잡힌 거예요.', steps: ['연습실 "음 맞추기"로 한 음씩 맞춰요.', '"도-레-미-레-도"처럼 붙은 음을 천천히 오르내리며 한 음마다 바늘을 확인해요.'], drill: p.songRange ? { id: 'match', notes: [p.songRange.low, p.songRange.low + 2, p.songRange.low + 4], label: '음 간격 맞추기' } : null });
    if (p.drift != null && Math.abs(p.drift) >= 25) add({ tone: 'fix', area: '음정', title: `뒤로 갈수록 전체 음이 ${p.drift < 0 ? '내려가요' : '올라가요'}`, detail: `처음과 끝의 기준 음이 ${cents(p.drift)} 달라졌어요. 반주 없이 부를 때 흔한 일이에요.`, why: p.drift < 0 ? '숨이 빠지고 몸이 지치면서 조금씩 처지는 거예요.' : '긴장해서 힘이 들어가면 점점 올라가요.', steps: p.drift < 0 ? ['프레이즈마다 숨을 새로 채워요.', '절이 바뀔 때 첫 음을 다시 떠올리고 시작해요.'] : ['어깨와 턱 힘을 빼고 불러요.', '크기를 조금 줄여 불러요.'] });
  }

  // ----- 호흡 -----
  if (b) {
    if (b.weakEndRate != null && b.weakEndRate >= 0.3) {
      const w = b.weakEnds[0];
      add({
        tone: 'fix', area: '호흡', title: '긴 프레이즈 끝에서 숨이 모자라요',
        detail: `2.5초 넘게 이어 부른 덩어리 ${b.longPhrases}개 가운데 ${b.weakEnds.length}개의 끝에서 소리가 작아지며 숨이 새거나, 마지막 음이 처졌어요.`,
        why: '숨은 많이 마시는 것보다 아껴 내보내는 게 핵심이에요. 앞에서 숨을 한꺼번에 써 버리면 끝에서 성대를 받쳐 줄 공기 압력이 모자라서 소리가 작아지고 음도 내려가요.',
        steps: [
          '숨을 마실 때 어깨가 아니라 옆구리와 등이 벌어지게 해요. 양손을 갈비뼈 옆에 대고 손이 바깥으로 밀리는지 느껴 보세요.',
          '내쉴 때 그 벌어진 갈비뼈를 바로 닫지 말고 천천히 버텨요. 이게 "호흡을 받친다(지지)"는 말의 실제 동작이에요.',
          '연습실 "숨 길이"에서 "스—" 소리를 같은 크기로 20초 이어 보세요. 막대가 평평하면 숨을 고르게 쓰는 거예요.',
          '노래 가사에 숨 쉴 자리를 미리 표시하고, 긴 프레이즈 앞에서만 깊게 마셔요.',
        ],
        check: '프레이즈 마지막 음이 첫 음과 같은 크기와 선명함으로 들리면 숨이 남아 있는 거예요.',
        listen: w ? [{ label: `무너진 끝 듣기 ${mmss(w.e)}`, clip: { s: Math.max(w.s, w.e - 3), e: w.e + 0.4 } }] : null,
        drill: { id: 'breath', label: '숨 길이 재기' },
      });
    }
    if (b.cutRate != null && b.cutRate >= 0.3) {
      const c = b.cutShort[0];
      const avg = b.cutShort.reduce((s, x) => s + x.shortSec, 0) / b.cutShort.length;
      add({
        tone: 'fix', area: '호흡', title: '긴 음을 끝까지 못 채워요',
        detail: `원곡의 긴 음 ${b.longRef}개 가운데 ${b.cutShort.length}개를 평균 ${avg.toFixed(1)}초 먼저 끊었어요.`,
        why: '숨이 모자라거나, 다음 숨을 미리 쉬려고 음을 일찍 놓는 거예요. 긴 음이 짧아지면 노래가 급하게 들려요.',
        steps: ['긴 음을 부를 때 속으로 박을 세면서 마지막 박까지 소리를 유지해요.', '끝 받침(ㄴ, ㅁ, ㅇ)은 박이 끝나는 순간에 닫아요.', '연습실 "긴 음 곧게"에서 5초를 채우는 연습을 해요.'],
        listen: c ? [{ label: `일찍 끊은 곳 ${mmss(c.s)}`, clip: { s: c.s - 0.3, e: c.e + 0.6 } }] : null,
        drill: { id: 'sustain', notes: c ? [Math.round(c.midi)] : null, label: '긴 음 5초' },
      });
    }
    if (b.midBreaths && b.midBreaths.length >= 2) {
      add({
        tone: 'fix', area: '호흡', title: '멜로디가 이어지는 곳에서 숨을 쉬었어요',
        detail: `원곡은 쉬지 않는데 내가 끊은 곳이 ${b.midBreaths.length}군데예요(${b.midBreaths.slice(0, 4).map((x) => mmss(x.t)).join(', ')}).`,
        why: '숨 쉴 자리를 정해 두지 않으면 숨이 떨어지는 곳에서 급하게 쉬게 되고, 그러면 문장이 중간에 끊겨 들려요.',
        steps: ['원곡을 들으며 가수가 숨 쉬는 곳에 표시해요. 대개 쉼표나 문장 끝이에요.', '쉼표 자리에서는 입을 벌리고 짧게 "흡" 하고 빠르게 채워요(0.3초면 충분해요).', '숨이 계속 모자라면 그 앞 프레이즈에서 소리를 조금 줄여 숨을 아껴요.'],
        listen: b.midBreaths.slice(0, 2).map((x) => ({ label: `끊긴 곳 ${mmss(x.t)}`, clip: { s: Math.max(0, x.t - 2), e: x.t + x.len + 1 } })),
      });
    }
    if (b.lateDrop != null && b.lateDrop <= -15) {
      add({
        tone: 'fix', area: '호흡', title: '프레이즈 뒤쪽으로 갈수록 음이 낮아져요',
        detail: `한 덩어리 안에서 앞쪽보다 뒤쪽 음이 평균 ${Math.round(-b.lateDrop)}센트 낮아요.`,
        why: '숨이 줄어들수록 성대를 미는 압력이 약해져서 음이 조금씩 내려앉아요. 음감보다는 숨 문제예요.',
        steps: ['프레이즈 끝 음은 "조금 높게 낸다"는 생각으로 불러요.', '앞부분에서 소리를 조금 아껴 숨을 남겨 둬요.', '연습실 "숨 길이"로 숨을 고르게 내보내는 감각을 익혀요.'],
        drill: { id: 'breath', label: '숨 길이 재기' },
      });
    }
    if (b.loudWobble != null && b.loudWobble > 3) {
      add({
        tone: 'fix', area: '호흡', title: '긴 음의 소리 크기가 출렁여요',
        detail: `긴 음 안에서 소리 크기가 ±${b.loudWobble.toFixed(1)}dB 정도 오르내려요.`,
        why: '숨을 일정하게 내보내지 못하고 밀었다 놓았다 하는 거예요. 크기가 흔들리면 음도 같이 흔들리기 쉬워요.',
        steps: ['"스—" 소리를 같은 세기로 길게 내는 연습을 먼저 해요.', '그다음 같은 세기로 "음—" 허밍, 마지막에 "아—"로 바꿔요.'],
        check: '연습실 "긴 음 곧게"의 크기 막대가 평평하게 유지되면 돼요.',
        drill: { id: 'breath', label: '숨 길이 재기' },
      });
    }
    if (b.longestSec >= 6 && !F.some((f) => f.area === '호흡' && f.tone === 'fix')) add({ tone: 'good', area: '호흡', title: '숨을 고르게 잘 쓰고 있어요', detail: `가장 길게 이어 부른 덩어리가 ${b.longestSec.toFixed(1)}초이고, 프레이즈 끝도 무너지지 않았어요.` });
    else add({ tone: 'info', area: '호흡', title: `한 번에 이어 부른 길이: 보통 ${b.medianSec.toFixed(1)}초, 가장 길게 ${b.longestSec.toFixed(1)}초`, detail: '쉬지 않고 소리를 이어 낸 덩어리의 길이예요. 숨 쉴 자리가 노래 문장과 맞는지 그림에서 확인해 보세요.' });
  }

  // ----- 박자 -----
  if (rep.mode === 'ref') {
    caveats.push('원곡 멜로디는 노래 소리에서 자동으로 뽑은 것이라 틀린 곳이 있을 수 있어요. 화음이 두껍거나 악기가 큰 구간에서 그래요. 판정이 이상해 보이면 음정 그림에서 그 구간을 눌러 원곡을 들어 보세요.');
    if (!r) caveats.push('음이 시작되는 지점이 충분히 잡히지 않아 박자는 판정하지 못했어요.');
    else {
      if (!rep.calibrated) caveats.push('기기 지연을 맞추지 않아서 "전체적으로 늦다·빠르다"는 판단하지 않았어요. 박자는 음 시작이 고른지만 봤어요. 준비 화면의 "지연 맞추기"를 하면 나와요.');
      if (r.biasMs != null && r.biasMs > 50) add({ tone: 'fix', area: '박자', title: '전체적으로 늦게 들어가요', detail: `음 시작이 평균 ${Math.round(r.biasMs)}ms 늦어요.`, why: '반주를 "듣고 나서" 따라가면 늘 반응 시간만큼 늦어요. 박은 들은 뒤가 아니라 미리 예상해서 맞추는 거예요.', steps: ['다음 박을 속으로 미리 세요("하나-둘-셋-넷"을 "하나 그리고 둘 그리고"로 쪼개면 더 정확해요).', '숨은 반 박 먼저 마셔 두세요.', '첫 자음("사랑"의 "ㅅ")을 박보다 살짝 앞에 두고, 모음이 박에 닿게 해요.'], check: '내 녹음과 원곡을 이어 들었을 때 내 소리가 메아리처럼 뒤따라오면 늦은 거예요.' });
      else if (r.biasMs != null && r.biasMs < -50) add({ tone: 'fix', area: '박자', title: '전체적으로 앞서 나가요', detail: `음 시작이 평균 ${Math.round(-r.biasMs)}ms 빨라요.`, why: '긴장하면 급해져서 쉼표와 긴 음을 덜 채우고 다음으로 넘어가요.', steps: ['발로 박을 밟으면서 불러요.', '긴 음과 쉼표를 끝까지 채운 뒤 다음 음으로 넘어가요.'] });
      if (r.spreadMs > 70) add({ tone: 'fix', area: '박자', title: '음 시작이 들쭉날쭉해요', detail: `음마다 들어가는 시점이 ±${Math.round(r.spreadMs)}ms 정도 흔들려요. 늦게 들어간 음 ${pct(r.lateRate)}, 빨리 들어간 음 ${pct(r.earlyRate)}.`, why: '가사의 리듬을 정확히 몰라서 그때그때 맞추는 경우예요.', steps: ['음 없이 가사만 리듬에 맞춰 랩처럼 읽어 보세요.', '그다음 한 음으로만("라") 리듬을 부르고, 마지막에 멜로디를 붙여요.'] });
      if (r.phraseStartMs != null && r.phraseStartMs > 80) add({ tone: 'fix', area: '박자', title: '쉬었다 들어가는 첫 음이 늦어요', detail: `쉼 뒤 첫 음이 평균 ${Math.round(r.phraseStartMs)}ms 늦어요.`, why: '쉬는 동안 박을 놓치거나, 들어가기 직전에 숨을 마시느라 늦는 거예요.', steps: ['쉬는 박도 속으로 세요.', '들어가기 한 박 전에 숨을 마셔 두세요.'] });
      if (r.score >= 85 && !F.some((f) => f.area === '박자')) add({ tone: 'good', area: '박자', title: '박자가 잘 맞아요', detail: `음 시작 ${r.n}개가 원곡과 ±${Math.round(Math.max(20, r.spreadMs))}ms 안에서 고르게 맞았어요.` });
    }
  }

  // ----- 안정성 -----
  if (st) {
    if (st.wobble != null && st.wobble > 22) add({ tone: 'fix', area: '안정', title: '길게 끄는 음이 흔들려요', detail: `긴 음에서 음높이가 ±${Math.round(st.wobble)}센트 불규칙하게 움직여요(비브라토 제외).`, why: '숨이 고르게 나오지 않거나 목·혀에 힘이 들어가면 음이 흔들려요. 비브라토처럼 규칙적이지 않아서 불안하게 들려요.', steps: ['"스—"로 숨을 일정하게 내보내는 연습을 먼저 해요.', '연습실 "긴 음 곧게"에서 한 음을 5초 동안 곧게 내요.', '혀끝을 아랫니 뒤에 가볍게 붙이고, 턱은 힘을 빼고 내려 둬요.'], check: '긴 음 곧게에서 흔들림 숫자가 ±12센트 안이면 아주 곧은 소리예요.', drill: { id: 'sustain', label: '긴 음 5초' } });
    else if (st.wobble != null && st.wobble <= 12 && st.longNotes >= 4) add({ tone: 'good', area: '안정', title: '긴 음이 곧게 유지돼요', detail: `긴 음의 흔들림이 ±${Math.round(st.wobble)}센트로 작아요.` });
    if (st.droopRate > 0.3) add({ tone: 'fix', area: '안정', title: '긴 음의 끝이 처져요', detail: `긴 음 ${st.longNotes}개 가운데 ${pct(st.droopRate)}가 끝으로 갈수록 내려가요.`, why: '숨이 떨어지면서 음도 같이 떨어지는 거예요.', steps: ['음 끝을 살짝 올린다는 느낌으로 유지해요.', '숨이 모자라기 전에 깔끔하게 끊어요. 처지면서 끝나는 것보다 짧게 끝나는 게 나아요.'], drill: { id: 'sustain', label: '긴 음 5초' } });
    if (st.vibRate >= 0.3) {
      let note = '';
      if (st.vibHz > 7.5) note = ' 떨림이 빠른 편이라 조금 느리게 가져가면 더 편하게 들려요.';
      else if (st.vibExtent > 90) note = ' 폭이 넓은 편이라 음이 흔들려 들릴 수 있어요.';
      add({ tone: 'info', area: '안정', title: '비브라토를 쓰고 있어요', detail: `긴 음의 ${pct(st.vibRate)}에서 초당 ${st.vibHz.toFixed(1)}번, 폭 ±${Math.round(st.vibExtent)}센트로 떨려요(보통 초당 5~7번).${note}` });
    }
  }
  if (rep.scoopRate != null && rep.scoopRate > 0.4) add({ tone: 'fix', area: '안정', title: '음을 아래에서 끌어올려 시작해요', detail: `쉬었다 들어가는 음의 ${pct(rep.scoopRate)}가 반음 넘게 아래에서 시작해 올라와요.`, why: '숨이 먼저 새고 소리가 늦게 붙거나, 음을 정확히 떠올리지 않고 "찾아가면서" 내면 아래에서 미끄러져 올라와요. 가끔은 멋이지만 매번이면 음정이 늦게 맞는 것처럼 들려요.', steps: ['소리 내기 전에 그 음을 머릿속으로 먼저 들어요.', '"음" 하고 입을 다문 허밍으로 정확히 시작한 다음 입을 열어 "음-아" 로 이어요.', '시작을 "위에서 아래로 떨어지듯" 생각해요.'], check: '음정 그림에서 음 시작 부분 선이 아래에서 비스듬히 올라오지 않고 바로 평평하면 돼요.' });

  // ----- 진성·가성 -----
  if (g) {
    if (!g.calibrated) caveats.push('진성·가성은 내 목소리 기준을 잡지 않고 일반 기준으로 추정했어요. 준비 화면의 "진성·가성 기준 잡기"를 하면 더 맞아요. 믹스 보이스는 원래 구분이 어려워요.');
    const main = g.chest >= 0.65 ? '거의 진성으로 불렀어요' : g.falsetto >= 0.5 ? '절반 넘게 가성으로 불렀어요' : '진성과 가성을 섞어 불렀어요';
    let detail = `진성 ${pct(g.chest)}, 중간 ${pct(g.mix)}, 가성 ${pct(g.falsetto)}(추정).`;
    if (g.flipMidi != null) detail += ` 대략 ${nn(g.flipMidi)}부터 가성으로 넘어가요.`;
    if (g.highestChest != null) detail += ` 진성으로 낸 가장 높은 음은 ${nn(g.highestChest)} 근처예요.`;
    add({ tone: 'info', area: '진성·가성', title: main, detail });
    if (g.flips >= 3) add({ tone: 'fix', area: '진성·가성', title: '진성과 가성이 갑자기 바뀌는 곳이 있어요', detail: `이어지는 음 사이에서 소리가 확 바뀐 곳이 ${g.flips}군데예요.`, why: '진성(두껍게 떨림)과 가성(얇게 떨림) 사이를 이어 주는 근육 조절이 아직 거칠어서, 넘어가는 순간 "뚝" 하고 바뀌어요.', steps: [`"우" 발음으로 낮은 음에서 높은 음까지 끊기지 않게 미끄러지는 사이렌을 해요${g.flipMidi != null ? `(넘어가는 곳: ${noteKo(g.flipMidi)} 근처)` : ''}.`, '넘어가는 지점에 가까워지면 소리 크기를 줄여요. 크기를 줄이면 이음매가 부드러워져요.', '입술 떨기나 빨대로 같은 사이렌을 하면 더 쉬워요.'], check: '연습실 "사이렌"에서 선이 끊기거나 계단처럼 튀는 곳이 없으면 돼요.', drill: { id: 'siren', label: '사이렌' } });
  }

  // ----- 아쉬운 구간 -----
  let worst = [];
  if (rep.mode === 'ref') {
    worst = rep.sections.filter((s) => s.sung >= 3 && s.okRate != null && s.okRate < 0.75).sort((a, b2) => a.okRate - b2.okRate).slice(0, 3).map((s) => ({
      s: s.s, e: s.e,
      why: s.meanDev != null && s.meanDev < -20 ? `음이 낮아요(평균 ${cents(s.meanDev)})` : s.meanDev != null && s.meanDev > 20 ? `음이 높아요(평균 ${cents(s.meanDev)})` : '다른 음으로 부른 곳이 있어요',
    }));
  } else if (p && p.free) {
    worst = rep.sections.filter((s) => s.notes >= 4 && s.absDev != null && s.absDev > 22).sort((a, b2) => b2.absDev - a.absDev).slice(0, 3).map((s) => ({ s: s.s, e: s.e, why: `음이 눈금에서 평균 ${Math.round(s.absDev)}센트 벗어나요` }));
  }
  worst.sort((a, b2) => a.s - b2.s);

  // ----- 지난번과 비교 -----
  if (prev && prev.scores) {
    const parts = [];
    const cmp = (name, now, was) => { if (now != null && was != null && now !== was) parts.push(`${name} ${was} → ${now}`); };
    cmp('음정', p ? p.score : null, prev.scores.pitch);
    cmp('박자', r ? r.score : null, prev.scores.rhythm);
    cmp('안정', st ? st.score : null, prev.scores.stability);
    if (rep.judge && prev.perfect != null) cmp('퍼펙트', Math.round(rep.judge.perfect / rep.judge.total * 100), prev.perfect);
    if (parts.length) add({ tone: 'info', area: '지난번과 비교', title: '같은 노래를 지난번에 부른 기록이 있어요', detail: parts.join(', ') + '.' });
  }

  const order = { fix: 0, good: 1, info: 2 };
  const areaOrder = { '음정': 0, '호흡': 1, '박자': 2, '안정': 3, '진성·가성': 4 };
  F.sort((a, b2) => order[a.tone] - order[b2.tone] || (areaOrder[a.area] ?? 9) - (areaOrder[b2.area] ?? 9));
  const fixes = F.filter((f) => f.tone === 'fix');
  const headline = fixes.length ? `먼저 고칠 것: ${fixes[0].title}` : '크게 고칠 곳이 보이지 않아요';

  // ----- 오늘의 연습 순서(10분 안팎) -----
  const plan = [{ title: '몸 풀기 2분: 빨대 사이렌', how: '빨대를 물고 "우—" 소리로 낮은 음에서 높은 음까지 천천히 오르내려요. 입 안에 생기는 압력이 성대를 받쳐 줘서 적은 힘으로 소리가 나요. 목이 편한 상태로 시작하려는 거예요. 빨대가 없으면 입술 떨기("부르르")로 해요.', drill: { id: 'siren', label: '사이렌' } }];
  const seen = new Set();
  for (const f of fixes) {
    if (!f.drill || seen.has(f.drill.id + (f.drill.notes || []).join())) continue;
    seen.add(f.drill.id + (f.drill.notes || []).join());
    plan.push({ title: `${f.area}: ${f.title}`, how: f.steps ? f.steps[0] : f.detail, drill: f.drill });
    if (plan.length >= 3) break;
  }
  if (worst.length) plan.push({ title: `아쉬운 구간 다시 부르기 (${mmss(worst[0].s)}~${mmss(worst[0].e)})`, how: '원곡을 듣고 그 구간만 가사 없이 "라라라"로 한 번, 가사로 한 번 불러요. 유튜브로 불렀다면 "느리게 반복"으로 0.75배속에서 먼저 맞춰요.' });
  plan.push({ title: '마무리: 같은 노래 한 번 더', how: '다시 부르고 리포트의 퍼펙트 수가 늘었는지 확인해요. 고친 것 하나만 생각하면서 불러요.' });

  return { headline, findings: F, worst, caveats, plan };
}
