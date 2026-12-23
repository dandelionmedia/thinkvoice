import { h, page, api, post, patch, putJ, forms, actions, ask, toast, state, go, refresh, ymd, dt } from './core.js';
import { avatar, head, empty } from './ui.js';

const PN = { google: '구글', naver: '네이버', kakao: '카카오', email: '이메일', demo: '체험 계정' };
const COLORS = ['#1D5C4D', '#2F4A8A', '#7A3E8E', '#A03C2B', '#8A5A00', '#0E6E8C', '#46515C'];
page('/me', async (p, q) => {
  const m = state.me, s = m.settings, linked = m.accounts.map((a) => a.provider), blocks = await api('/blocks');
  const ck = (k, t, d) => h`<label class="check"><input type="checkbox" name="${k}" ${s[k] && h`checked`}><span>${t}${d && h`<br><small class="sub">${d}</small>`}</span></label>`;
  return h`${head('마이페이지', '', h`<a class="btn s" href="/u/${m.id}">내 공개 프로필</a>`)}${q.error && h`<p class="note bad" role="alert" style="margin-bottom:16px">${q.error}</p>`}${q.linked && h`<p class="note" style="margin-bottom:16px">로그인 계정을 연결했어요.</p>`}
  <div class="cols"><div class="stack"><form class="card stack" data-form="profile"><div class="row nw">${avatar(m, 'l', false)}<div><h2>${m.nickname}</h2><p class="sub small">${m.email || '이메일 미등록'}</p></div></div><label class="f">닉네임<input name="nickname" value="${m.nickname}" minlength="2" maxlength="12" required></label><label class="f">한 줄 소개<input name="bio" value="${m.bio}" maxlength="120"></label>
      <fieldset style="border:0;padding:0;margin:0"><legend class="strong">프로필 색</legend><div class="row">${COLORS.map((c, i) => h`<label class="row nw" style="gap:5px"><input type="radio" name="avatar" value="${c}" ${c === m.avatar && h`checked`} aria-label="색상 ${i + 1}"><span class="avatar s" style="background:${c}"></span></label>`)}</div></fieldset><button class="btn main">저장</button></form>
    <form class="card stack s" data-form="settings"><h2>공개 설정</h2><p class="hint">켠 항목만 프로필과 피드에 보여요. 이메일과 미션 실패 내역은 어떤 설정에서도 공개되지 않아요.</p><div>${ck('rank', '랭킹 참여', '닉네임, 점수, 달성률만 공개돼요. 음성 공개와는 별개예요.')}${ck('share_progress', '읽고 있는 책과 진행률')}${ck('share_finish', '완독 기록')}${ck('share_rate', '미션 달성률과 챌린지 완주')}${ck('share_badges', '배지')}${ck('share_follows', '팔로잉·팔로워 목록')}</div>
      <h2>알림</h2><div>${ck('remind_on', '매일 독서 알림', '오늘 할 일이 남았을 때 서비스 안에서 알려 드려요.')}<label class="row nw">알림 시간<input type="time" name="remind" value="${s.remind}" style="max-width:150px"></label>${ck('notify_follow', '팔로우한 회원의 새 활동')}${ck('notify_social', '공감, 댓글, 새 팔로워')}</div><button class="btn main">설정 저장</button></form></div>
  <div class="stack"><section class="card stack s"><h2>회원 등급</h2><p><b style="font-size:1.4rem">${m.plan}</b></p><p class="small">이번 달 음성 분석 ${m.usage.used}/${m.usage.limit}분</p><div class="bar"><i style="width:${Math.min(100, (m.usage.used / m.usage.limit) * 100)}%"></i></div><p class="hint">하루 한 번의 미션 음성은 한도와 관계없이 정리돼요.</p><a class="btn s" href="/plans">등급별 혜택</a></section>
    <section class="card"><h2>바로 가기</h2><ul class="list">${[['/points', '포인트 내역'], ['/report', '월간 리포트'], ['/saved', '저장한 생각'], [`/u/${m.id}/followings`, '팔로잉·팔로워'], ['/ranking', '랭킹'], ['/challenges', '챌린지'], ['/calendar', '독서 달력'], ['/support', '문의와 정정 신청'], ['/terms', '약관과 개인정보 안내'], ...(m.admin ? [['/admin', '관리자 센터']] : [])].map(([u, t]) => h`<li><a href="${u}">${t}</a></li>`)}</ul></section>
    <section class="card stack s"><h2>로그인 수단</h2><ul class="list">${m.accounts.map((a) => h`<li class="row between"><span><b>${PN[a.provider]}</b> <small class="sub">${dt(a.linked_at)} 연결</small></span>${linked.length > 1 ? h`<button class="act" data-act="unlink" data-p="${a.provider}">해제</button>` : ''}</li>`)}</ul><div class="row">${Object.entries(state.config.providers).filter(([k, on]) => on && !linked.includes(k)).map(([k]) => h`<a class="btn s" href="/auth/${k}?link=1">${PN[k]} 연결</a>`)}</div>
      ${state.config.email && !linked.includes('email') ? h`<form class="row nw" data-form="emailCode" data-link="1"><input type="email" name="email" placeholder="이메일 연결" aria-label="연결할 이메일" required><button class="btn s">코드 받기</button></form>` : ''}<p class="hint">이메일이 같아도 자동으로 합쳐지지 않아요. 여기서 직접 연결해 주세요.</p></section>
    ${blocks.length ? h`<section class="card"><h2>차단한 회원</h2><ul class="list">${blocks.map((b) => h`<li class="row between"><span>${b.nickname}</span><button class="btn s" data-act="unblock" data-id="${b.id}">해제</button></li>`)}</ul></section>` : ''}
    <section class="card stack s"><h2>내 데이터</h2><p class="hint">독서 기록, 생각소리의 글과 정리, 포인트 내역을 파일로 받을 수 있어요. 음성 파일은 각 생각소리의 더 보기에서 받아 주세요.</p><div class="row"><button class="btn s" data-act="export" data-type="json">전체 기록 (JSON)</button><button class="btn s" data-act="export" data-type="txt">생각소리 모음 (텍스트)</button></div><div class="row"><button class="btn s" data-act="logout">로그아웃</button><button class="act neg" data-act="withdraw">탈퇴하기</button></div></section></div></div>`;
});
forms.profile = async (v) => { await patch('/me', v); toast('프로필을 저장했어요.'); refresh(); };
forms.settings = async (v) => { await patch('/me', { settings: v }); toast('설정을 저장했어요.'); refresh(); };
actions.unlink = async (el) => { await api('/me/accounts/' + el.dataset.p, { method: 'DELETE' }); toast('연결을 해제했어요.'); refresh(); };
actions.unblock = async (el) => { await putJ(`/users/${el.dataset.id}/block`, { on: false }); refresh(); };
export function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
actions.export = async (el) => {
  const d = await api('/me/export'), day = state.me.today;
  if (el.dataset.type === 'json') return download(`생각소리_${day}.json`, JSON.stringify(d, null, 2), 'application/json');
  const book = Object.fromEntries(d.plans.map((p) => [p.book_id, p.title]));
  download(`생각소리_모음_${day}.txt`, '\ufeff' + `${d.profile.nickname}의 생각소리\n\n` + d.voices.map((v) => [`■ ${v.record_date} ${v.title}`, book[v.book_id] && `${book[v.book_id]}${v.page_from ? ` ${v.page_from}~${v.page_to}쪽` : ''}`, v.summary && `핵심 생각: ${v.summary}`, v.keywords.length && `키워드: ${v.keywords.join(', ')}`, v.transcript && `내가 말한 내용:\n${v.transcript}`].filter(Boolean).join('\n')).join('\n\n'), 'text/plain');
};
actions.withdraw = async () => {
  if (await ask({ title: '정말 탈퇴할까요?', ok: '탈퇴하고 모두 삭제', danger: true, body: h`<p>음성, 독서 기록, 포인트, 댓글이 모두 지워지고 되돌릴 수 없어요. 필요한 기록은 먼저 내려받아 주세요.</p><label class="f">확인을 위해 닉네임 <b>${state.me.nickname}</b>을(를) 입력해 주세요<input name="confirm" required autocomplete="off"></label>`, onSubmit: (v) => post('/me/withdraw', v) })) { state.me = null; toast('탈퇴가 완료되었어요. 그동안 고마웠습니다.'); go('/login'); }
};

page('/plans', () => {
  const m = state.me, P = m.policy;
  const card = (k, name, price, items) => h`<section class="card stack s" ${m.plan === k && h`style="border:2px solid var(--green)"`}><div class="row between"><h2>${name}</h2>${m.plan === k && h`<span class="state">현재 등급</span>`}</div><p style="font-size:1.5rem;font-weight:800">${price}</p><ul>${items.map((i) => h`<li>${i}</li>`)}</ul></section>`;
  return h`${head('등급별 혜택', '매일의 독서 미션, 검색, 팔로우, 랭킹은 모든 회원에게 똑같이 열려 있어요.')}<p class="note" style="margin-bottom:18px"><b>아직 결제를 받지 않아요.</b> 아래 가격과 혜택은 출시 전 제안이며 바뀔 수 있어요.</p><div class="price">
    ${card('FREE', 'FREE', '0원', ['한 달에 한 권, 매일 미션', `음성 정리 월 ${P.ai_minutes_free}분`, '검색, 팔로우, 새소식, 랭킹', '기본 월간 통계와 내보내기'])}${card('PLUS', 'PLUS', '월 4,900원', ['FREE의 모든 기능', `음성 정리 월 ${P.ai_minutes_plus}분`, '심층 월간 회고', '연 49,000원 (약 17% 할인)'])}${card('CLUB', 'CLUB', '월 10,000원', ['PLUS의 모든 기능', '운영자가 진행하는 월간 모임', '모임 전용 피드와 회고'])}${card('ORG', '기관', '월 99,000원부터', ['30명까지 독서모임 관리', '모임 집계 리포트', '개인 비공개 생각소리는 볼 수 없음', '추가 인원과 교육은 별도 견적'])}</div>
    <div class="row" style="margin-top:18px"><a class="btn main" href="/support?type=plan">출시 소식 받기·문의</a></div><p class="hint" style="margin-top:14px">등급이 바뀌거나 끝나도 저장한 기록, 음성, 포인트, 팔로우는 그대로 남아요. 등급은 랭킹 점수에 영향을 주지 않아요.</p>`;
});

const IT = { correction: '기록 정정', appeal: '이의 신청', question: '이용 문의', plan: '등급·결제 문의' };
page('/support', async (p, q) => {
  const l = await api('/inquiries'), type = q.type || 'question';
  return h`${head('문의와 정정 신청')}<div class="cols"><form class="card stack" data-form="inquiry"><label class="f">유형<select name="type">${Object.entries(IT).map(([k, t]) => h`<option value="${k}" ${k === type && h`selected`}>${t}</option>`)}</select></label><label class="f">미션 날짜 (기록 정정일 때)<input type="date" name="date" value="${q.date || ''}" max="${state.me.today}"></label><label class="f">내용<textarea name="body" required maxlength="1000" placeholder="기록 정정이라면 실제로 읽은 쪽수와 상황을 알려 주세요."></textarea></label><button class="btn main">보내기</button></form>
    <section class="card"><h2>내 문의</h2>${l.length ? h`<ul class="list">${l.map((i) => h`<li><div class="row between"><b>${IT[i.type]}${i.mission_date ? ` · ${ymd(i.mission_date)}` : ''}</b><span class="state ${i.status === 'open' ? 'wait' : ''}">${i.status === 'open' ? '확인 중' : '답변 완료'}</span></div><p style="white-space:pre-wrap">${i.body}</p>${i.reply && h`<p class="said">${i.reply}</p>`}<small class="sub">${dt(i.created_at)}</small></li>`)}</ul>` : empty('보낸 문의가 없어요', '')}</section></div>`;
});
forms.inquiry = async (v) => { await post('/inquiries', v); toast('접수했어요. 답변이 등록되면 새소식으로 알려 드릴게요.'); go('/support'); };
