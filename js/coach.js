// 분석 숫자를 사람 말로 바꾼다. 미리 써 둔 규칙만 쓴다(외부 AI 호출 없음).
import { noteKo, noteName } from './dsp.js';

const pct = (v) => Math.round(v * 100) + '%';
const cents = (v) => (v > 0 ? '+' : '') + Math.round(v) + '센트';
const nn = (m) => `${noteKo(m)}(${noteName(m)})`;
export const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

// 반환: { headline, findings:[{tone:'good'|'fix'|'info', area, title, detail, drill?}], worst:[{s,e,why}], caveats:[] }
export function coach(rep, prev = null) {
  const F = [];
  const caveats = [];
  const add = (tone, area, title, detail, drill) => F.push({ tone, area, title, detail, drill });
  const p = rep.pitch, r = rep.rhythm, st = rep.stability, g = rep.register;

  if (rep.sungSec < 8) {
    return { headline: '목소리가 거의 잡히지 않았어요', findings: [{ tone: 'fix', area: '녹음', title: '부른 소리가 너무 짧거나 작아요', detail: `목소리로 잡힌 시간이 ${Math.round(rep.sungSec)}초예요. 마이크를 맞게 골랐는지, 입과 너무 멀지 않은지 확인해 주세요.` }], worst: [], caveats };
  }
  if (rep.refFailed === 'no-melody') caveats.push('이 소리에서는 멜로디를 뽑지 못했어요. 그래서 원곡 비교 없이 내 음만 분석했어요. 소리 공유 때 "탭 오디오도 공유"가 켜져 있었는지 확인해 주세요.');
  if (rep.refFailed === 'no-match') caveats.push('뽑은 멜로디와 내 노래가 겹치는 곳을 찾지 못했어요. 그래서 원곡 비교 없이 내 음만 분석했어요. 스피커로 틀었다면 이어폰을 써 주세요.');

  // ----- 음정 -----
  if (p && !p.free) {
    if (rep.octaveShift) add('info', '음정', `원곡보다 ${Math.abs(rep.octaveShift)}옥타브 ${rep.octaveShift < 0 ? '낮게' : '높게'} 불렀어요`, '옥타브만 다른 것은 틀린 음이 아니라서, 같은 음으로 보고 판정했어요.');
    if (p.coverage < 0.6) add('info', '음정', `뽑힌 멜로디의 ${pct(p.coverage)}에서만 내 목소리가 겹쳤어요`, '안 부른 부분, 그리고 전주·간주의 악기 소리가 멜로디로 잡힌 부분은 점수에서 빼고 부른 부분만 판정했어요.');
    if (p.score >= 85) add('good', '음정', '음정이 대체로 정확해요', `부른 음 가운데 ${pct(p.okRate)}가 맞았어요(±35센트 안).`);
    if (p.meanDev <= -15 && p.flatRate > p.sharpRate + 0.08) {
      add('fix', '음정', '전체적으로 음이 낮게 깔려요', `평균 ${cents(p.meanDev)}, 낮게 부른 음이 ${pct(p.flatRate)}예요. 반음의 ${Math.round(Math.abs(p.meanDev))}% 정도 아래에 있는 셈이에요.`, '첫 음을 내기 전에 그 음을 허밍으로 먼저 잡아 보세요. 숨이 모자라면 음이 처지니, 프레이즈 앞에서 숨을 넉넉히 마시고, 음을 "위에서 내려앉듯" 낸다고 생각하면 도움이 돼요.');
    } else if (p.meanDev >= 15 && p.sharpRate > p.flatRate + 0.08) {
      add('fix', '음정', '전체적으로 음이 높아요', `평균 ${cents(p.meanDev)}, 높게 부른 음이 ${pct(p.sharpRate)}예요.`, '힘을 줘서 밀어 올릴 때 음이 뜨기 쉬워요. 같은 구간을 작은 소리로 불러 음을 맞춘 다음 소리 크기를 키워 보세요.');
    }
    const b = p.bands;
    if (b && b.high && b.low) {
      if (b.high.meanDev < -15 && b.high.meanDev < b.low.meanDev - 12) {
        add('fix', '음정', '높은 음에서 음이 처져요', `${nn(b.high.from)}~${nn(b.high.to)}에서 평균 ${cents(b.high.meanDev)}예요. 낮은 음대는 ${cents(b.low.meanDev)}로 괜찮아요.`, '고음 직전에 숨을 충분히 마시고, 고음 구간만 떼어 한 키 낮춰 정확히 맞춘 뒤 원래 키로 올려 보세요. 입술 떨기(립 트릴)로 같은 멜로디를 먼저 불러 보는 것도 좋아요.');
      } else if (b.high.meanDev > 18 && b.high.meanDev > b.low.meanDev + 12) {
        add('fix', '음정', '높은 음에서 음이 떠요', `${nn(b.high.from)}~${nn(b.high.to)}에서 평균 ${cents(b.high.meanDev)}예요.`, '고음을 세게 밀어 올릴 때 생겨요. 같은 음을 가성으로 가볍게 먼저 맞춰 보고, 그 높이를 기억한 채 다시 불러 보세요.');
      }
      if (b.low.meanDev > 18 && b.low.meanDev > b.high.meanDev + 12) add('fix', '음정', '낮은 음이 떠 있어요', `${nn(b.low.from)}~${nn(b.low.to)}에서 평균 ${cents(b.low.meanDev)}예요.`, '저음은 소리를 누르지 말고 말하듯 편하게 내면 제자리로 내려와요.');
      else if (b.low.score < b.high.score - 15 && b.low.score < 70) add('fix', '음정', '낮은 음이 불안해요', `낮은 음대 점수가 ${b.low.score}점으로, 높은 음대(${b.high.score}점)보다 낮아요.`, '이 노래의 가장 낮은 음이 내 음역 아래쪽 끝이면 키를 올려 부르는 편이 나아요.');
    }
    if (p.offRate > 0.2) add('fix', '음정', '다른 음으로 부른 곳이 많아요', `부른 음의 ${pct(p.offRate)}가 반음의 70% 넘게 벗어났어요. 살짝 어긋난 정도가 아니라 멜로디가 다른 경우예요.`, '아래 "아쉬운 구간"을 눌러 원곡을 다시 듣고, 그 구간만 "아" 발음으로 천천히 따라 불러 멜로디부터 외워 보세요. (멜로디 추출이 틀린 구간일 수도 있으니 음정 그림도 같이 봐 주세요.)');
  } else if (p && p.free) {
    add('info', '음정', `부른 키는 ${p.key}로 보여요`, `원곡 없이 불러서, 내 음들이 반음 눈금에 얼마나 정확히 앉는지만 봤어요. 평균 ${Math.round(p.absDev)}센트 벗어나요(10 안쪽이면 아주 정확, 25면 아무렇게나 낸 수준).`);
    if (p.score >= 80) add('good', '음정', '음과 음 사이 간격이 정확해요', '음들이 반음 눈금에 고르게 잘 앉아 있어요.');
    else if (p.score < 50) add('fix', '음정', '음이 눈금 사이에 걸쳐 있어요', `음마다 평균 ${Math.round(p.absDev)}센트씩 어긋나요.`, '피아노 앱으로 한 음을 치고 똑같이 내는 연습부터 해 보세요. "도-레-미-레-도"처럼 붙어 있는 음을 천천히 오르내리면 간격 감각이 잡혀요.');
    if (p.drift != null && Math.abs(p.drift) >= 25) add('fix', '음정', `뒤로 갈수록 전체 음이 ${p.drift < 0 ? '내려가요' : '올라가요'}`, `처음과 끝의 기준 음이 ${cents(p.drift)} 달라졌어요. 반주 없이 부를 때 흔한 일이에요.`, p.drift < 0 ? '숨이 빠지면서 조금씩 처지는 경우가 많아요. 프레이즈마다 숨을 새로 채우고, 중간중간 첫 음을 다시 떠올려 보세요.' : '긴장해서 힘이 들어가면 올라가요. 어깨와 턱 힘을 빼고 불러 보세요.');
  }

  // ----- 박자 -----
  if (rep.mode === 'ref') {
    caveats.push('원곡 멜로디는 노래 소리에서 자동으로 뽑은 것이라 틀린 곳이 있을 수 있어요. 화음이 두껍거나 악기가 큰 구간에서 그래요. "틀림"이 이상해 보이면 음정 그림에서 그 구간을 눌러 원곡을 들어 보세요.');
    if (!r) caveats.push('음이 시작되는 지점이 충분히 잡히지 않아 박자는 판정하지 못했어요.');
    else {
      if (!rep.calibrated) caveats.push('기기 지연을 맞추지 않아서 "전체적으로 늦다·빠르다"는 판단하지 않았어요. 박자는 음 시작이 고른지만 봤어요. 준비 화면의 "지연 맞추기"를 하면 나와요.');
      if (r.biasMs != null && r.biasMs > 50) add('fix', '박자', '전체적으로 늦게 들어가요', `음 시작이 평균 ${Math.round(r.biasMs)}ms(0.${String(Math.round(r.biasMs / 10)).padStart(2, '0')}초) 늦어요.`, '반주를 듣고 따라가면 늘 늦어요. 다음 박을 미리 세고, 숨은 반 박 먼저 마시고, 첫 자음을 박보다 살짝 앞에 둔다고 생각해 보세요.');
      else if (r.biasMs != null && r.biasMs < -50) add('fix', '박자', '전체적으로 앞서 나가요', `음 시작이 평균 ${Math.round(-r.biasMs)}ms 빨라요.`, '발로 박을 밟으면서 부르고, 긴 음을 끝까지 채운 뒤 다음 음으로 넘어가 보세요.');
      if (r.spreadMs > 70) add('fix', '박자', '음 시작이 들쭉날쭉해요', `음마다 들어가는 시점이 ±${Math.round(r.spreadMs)}ms 정도 흔들려요. 늦게 들어간 음 ${pct(r.lateRate)}, 빨리 들어간 음 ${pct(r.earlyRate)}.`, '가사를 리듬에 맞춰 "말하듯" 읽는 연습(음 없이 랩처럼)을 먼저 하면 박이 잡혀요.');
      if (r.phraseStartMs != null && r.phraseStartMs > 80) add('fix', '박자', '쉬었다 들어가는 첫 음이 늦어요', `쉼 뒤 첫 음이 평균 ${Math.round(r.phraseStartMs)}ms 늦어요.`, '쉬는 동안 박을 놓치는 경우예요. 쉬는 박을 속으로 세고, 들어가기 한 박 전에 숨을 마셔 두세요.');
      if (r.score >= 85 && !F.some((f) => f.area === '박자')) add('good', '박자', '박자가 잘 맞아요', `음 시작 ${r.n}개가 원곡과 ±${Math.round(Math.max(20, r.spreadMs))}ms 안에서 고르게 맞았어요.`);
    }
  }

  // ----- 안정성 -----
  if (st) {
    if (st.wobble != null && st.wobble > 22) add('fix', '안정', '길게 끄는 음이 흔들려요', `긴 음에서 음높이가 ±${Math.round(st.wobble)}센트 불규칙하게 움직여요(비브라토 제외).`, '한 음을 5초 동안 곧게 내는 연습을 해 보세요. "스—" 소리로 숨을 일정하게 내보내는 연습을 먼저 하면 소리도 곧아져요.');
    else if (st.wobble != null && st.wobble <= 12 && st.longNotes >= 4) add('good', '안정', '긴 음이 곧게 유지돼요', `긴 음의 흔들림이 ±${Math.round(st.wobble)}센트로 작아요.`);
    if (st.droopRate > 0.3) add('fix', '안정', '긴 음의 끝이 처져요', `긴 음 ${st.longNotes}개 가운데 ${pct(st.droopRate)}가 끝으로 갈수록 내려가요.`, '숨이 떨어지면서 음도 같이 떨어지는 거예요. 음 끝을 살짝 올린다는 느낌으로 유지하고, 숨이 모자라기 전에 미리 끊어 주세요.');
    if (st.vibRate >= 0.3) {
      let note = '';
      if (st.vibHz > 7.5) note = ' 떨림이 빠른 편이라 조금 느리게 가져가면 더 편하게 들려요.';
      else if (st.vibExtent > 90) note = ' 폭이 넓은 편이라 음이 흔들려 들릴 수 있어요.';
      add('info', '안정', '비브라토를 쓰고 있어요', `긴 음의 ${pct(st.vibRate)}에서 초당 ${st.vibHz.toFixed(1)}번, 폭 ±${Math.round(st.vibExtent)}센트로 떨려요(보통 초당 5~7번).${note}`);
    }
  }
  if (rep.scoopRate != null && rep.scoopRate > 0.4) add('info', '안정', '음을 아래에서 끌어올려 시작해요', `쉬었다 들어가는 음의 ${pct(rep.scoopRate)}가 반음 넘게 아래에서 시작해 올라와요. 의도한 창법이면 괜찮지만, 매번 그러면 음정이 늦게 맞는 것처럼 들려요.`);

  // ----- 진성·가성 -----
  if (g) {
    if (!g.calibrated) caveats.push('진성·가성은 내 목소리 기준을 잡지 않고 일반 기준으로 추정했어요. 준비 화면의 "진성·가성 기준 잡기"를 하면 더 맞아요. 믹스 보이스는 원래 구분이 어려워요.');
    const main = g.chest >= 0.65 ? '거의 진성으로 불렀어요' : g.falsetto >= 0.5 ? '절반 넘게 가성으로 불렀어요' : '진성과 가성을 섞어 불렀어요';
    let detail = `진성 ${pct(g.chest)}, 중간 ${pct(g.mix)}, 가성 ${pct(g.falsetto)}(추정).`;
    if (g.flipMidi != null) detail += ` 대략 ${nn(g.flipMidi)}부터 가성으로 넘어가요.`;
    if (g.highestChest != null) detail += ` 진성으로 낸 가장 높은 음은 ${nn(g.highestChest)} 근처예요.`;
    add('info', '진성·가성', main, detail);
    if (g.flips >= 3) add('fix', '진성·가성', '진성과 가성이 갑자기 바뀌는 곳이 있어요', `이어지는 음 사이에서 소리가 확 바뀐 곳이 ${g.flips}군데예요.`, `${g.flipMidi != null ? nn(g.flipMidi) + ' 근처에서 ' : ''}"우" 발음으로 낮은 음에서 높은 음까지 끊기지 않게 미끄러지는 사이렌 연습을 해 보세요. 넘어가는 지점에서 소리를 줄이면 이음매가 부드러워져요.`);
  }

  // ----- 아쉬운 구간 -----
  let worst = [];
  if (rep.mode === 'ref') {
    worst = rep.sections.filter((s) => s.sung >= 3 && s.okRate != null && s.okRate < 0.75).sort((a, b) => a.okRate - b.okRate).slice(0, 3).map((s) => ({
      s: s.s, e: s.e,
      why: s.meanDev != null && s.meanDev < -20 ? `음이 낮아요(평균 ${cents(s.meanDev)})` : s.meanDev != null && s.meanDev > 20 ? `음이 높아요(평균 ${cents(s.meanDev)})` : '다른 음으로 부른 곳이 있어요',
    }));
  } else if (p && p.free) {
    worst = rep.sections.filter((s) => s.notes >= 4 && s.absDev != null && s.absDev > 22).sort((a, b) => b.absDev - a.absDev).slice(0, 3).map((s) => ({ s: s.s, e: s.e, why: `음이 눈금에서 평균 ${Math.round(s.absDev)}센트 벗어나요` }));
  }
  worst.sort((a, b) => a.s - b.s);

  // ----- 지난번과 비교 -----
  if (prev && prev.scores) {
    const parts = [];
    const cmp = (name, now, was) => { if (now != null && was != null && now !== was) parts.push(`${name} ${was} → ${now}`); };
    cmp('음정', p ? p.score : null, prev.scores.pitch);
    cmp('박자', r ? r.score : null, prev.scores.rhythm);
    cmp('안정', st ? st.score : null, prev.scores.stability);
    if (parts.length) add('info', '지난번과 비교', '같은 노래를 지난번에 부른 기록이 있어요', parts.join(', ') + '.');
  }

  const fixes = F.filter((f) => f.tone === 'fix');
  const headline = fixes.length ? `먼저 고칠 것: ${fixes[0].title}` : '크게 고칠 곳이 보이지 않아요';
  const order = { fix: 0, good: 1, info: 2 };
  F.sort((a, b) => order[a.tone] - order[b.tone]);
  return { headline, findings: F, worst, caveats };
}
