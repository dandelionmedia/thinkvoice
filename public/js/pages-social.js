import { h, page, api, post, patch, putJ, forms, actions, ask, toast, state, go, refresh, icon, $, ymd, when, pct, qs, addDays } from './core.js';
import { avatar, cover, head, tabs, empty, voiceCard, followBtn } from './ui.js';
import { more } from './pages-read.js';

const act = (a) => (a.voice ? h`<div class="stack s">${a.updated && h`<p class="small sub">업데이트해서 다시 공유했어요 · ${when(a.at)}</p>`}${voiceCard(a.voice)}</div>`
  : h`<article class="card row nw">${avatar(a)}<div class="grow"><b>${a.nickname}</b> ${a.text}<div class="small sub">${a.book_title ? `${a.book_title} · ` : ''}${when(a.at)}</div></div>${a.book_title ? cover(a, '', a.book_id && `/book/${a.book_id}`) : ''}</article>`);

page('/feed', async (p, q) => {
  const tab = q.tab || 'all', o = Number(q.offset) || 0, d = await api('/feed' + qs({ tab, offset: o }));
  return h`${head('커뮤니티', '공개한 생각소리와 독서 활동만 모여요.')}<div class="cols"><div>${tabs(tab, [['all', '전체', '/feed'], ['following', '팔로잉', '/feed?tab=following'], ['book', '같은 책', '/feed?tab=book']])}
    <div class="stack">${d.items.length ? d.items.map(act) : tab === 'following' ? empty('팔로잉 새소식이 없어요', '마음에 드는 독자를 팔로우하면 새 생각소리를 여기서 바로 볼 수 있어요.', h`<a class="btn" href="/explore">생각소리 탐색</a>`) : empty(tab === 'book' ? '같은 책을 읽는 회원의 소식이 없어요' : '아직 공개된 활동이 없어요', '내 생각소리를 공유해 첫 소식을 남겨 보세요.')}
    <div class="row" style="justify-content:center">${o ? h`<a class="btn" href="/feed${qs({ tab, offset: Math.max(0, o - 20) })}">최신 소식</a>` : ''}${d.items.length === 20 ? h`<a class="btn" href="/feed${qs({ tab, offset: o + 20 })}">이전 소식</a>` : ''}</div></div></div>
    ${d.suggest.length ? h`<aside class="card"><h2>이런 독자는 어때요?</h2><ul class="list">${d.suggest.map((u) => h`<li class="row nw">${avatar(u)}<div class="grow"><b>${u.nickname}</b><div class="small sub">${u.common.length ? u.common.join(' · ') : `생각소리 ${u.n}개`}</div></div>${followBtn(u)}</li>`)}</ul></aside>` : ''}</div>`;
});

const recent = () => { try { return JSON.parse(localStorage.recent || '[]'); } catch { return []; } };
page('/explore', async (p, q) => {
  const d = await api('/search' + qs(q)), on = q.q || q.keyword;
  const sel = (name, label, opts) => h`<select name="${name}" aria-label="${label}">${opts.map(([v, t]) => h`<option value="${v}" ${v === (q[name] || '') && h`selected`}>${t}</option>`)}</select>`;
  return [h`${head('회원 생각 탐색', '읽지 않은 책도, 먼저 읽은 사람의 목소리로 만나 보세요.')}<div class="stack"><form class="card stack s" data-form="explore" data-auto role="search"><div class="row nw"><input type="search" name="q" value="${q.q || ''}" placeholder="책 제목, 저자, 키워드, 닉네임" aria-label="회원 생각 검색" list="sg" autocomplete="off"><datalist id="sg"></datalist><button class="btn main">${icon('search')}검색</button></div>
      <div class="two">${sel('sort', '정렬', [['', '관련도순'], ['new', '최신순'], ['likes', '공감순']])}${sel('len', '길이', [['', '모든 길이'], ['short', '1분 미만'], ['mid', '1~3분'], ['long', '3분 이상']])}${sel('from', '기간', [['', '전체 기간'], [addDays(state.me.today, -7), '최근 7일'], [addDays(state.me.today, -30), '최근 30일']])}</div>
      ${!on && recent().length ? h`<div class="row" style="gap:6px"><span class="small sub">최근 검색</span>${recent().map((x) => h`<a class="tag" href="/explore?q=${encodeURIComponent(x)}">${x}</a>`)}<button type="button" class="link small" data-act="clearRecent">지우기</button></div>` : ''}</form>
    ${q.keyword ? h`<div class="row"><b>#${q.keyword}</b><a href="/explore">전체 보기</a><a href="/archive?keyword=${encodeURIComponent(q.keyword)}">내 생각에서 보기</a></div>` : q.q ? h`<p><a href="/archive?q=${encodeURIComponent(q.q)}">내 생각에서도 ‘${q.q}’ 찾기</a></p>` : ''}
    ${d.books.length ? h`<section><h2 style="margin-bottom:10px">도서</h2><div class="row">${d.books.map((b) => h`<a class="card row nw" style="padding:12px;text-decoration:none;color:inherit" href="/book/${b.id}">${cover(b)}<span><b>${b.title}</b><br><small class="sub">${b.author}</small></span></a>`)}</div></section>` : ''}
    ${d.people.length ? h`<section class="card"><h2>회원</h2><ul class="list">${d.people.map((u) => h`<li class="row nw">${avatar(u)}<div class="grow"><b>${u.nickname}</b><div class="small sub">${u.bio}</div></div>${followBtn(u)}</li>`)}</ul></section>` : ''}
    <section><h2 style="margin-bottom:12px">${on ? `회원 생각 ${d.total}개` : '새로 올라온 생각소리'}</h2>${d.items.length ? h`<div class="grid2">${d.items.map((v) => voiceCard(v))}</div>${more(d, q, '/explore')}` : empty('공개된 생각소리를 찾지 못했어요', '다른 책 제목이나 키워드로 찾아보세요.')}</section></div>`,
  (el) => {
    const i = $('input[name=q]', el); let t;
    if (!i) return;
    i.oninput = () => { clearTimeout(t); t = setTimeout(async () => { try { $('#sg').innerHTML = (await api('/search/suggest' + qs({ q: i.value }))).map((x) => h`<option value="${x.text}">${x.type}</option>`).join(''); } catch { /* 자동완성은 실패해도 검색에 영향 없음 */ } }, 250); };
    // 검색어 입력창의 change로 자동 제출되지 않도록
    i.onchange = (e) => e.stopPropagation();
  }];
});
forms.explore = (v) => { const q = v.q.trim(); if (q) localStorage.recent = JSON.stringify([q, ...recent().filter((x) => x !== q)].slice(0, 6)); return go('/explore' + qs({ ...v, q })); };
actions.clearRecent = () => { localStorage.removeItem('recent'); refresh(); };

page('/u/:id', async ({ id }) => {
  const u = await api('/users/' + id), voices = u.feed.filter((a) => a.voice), acts = u.feed.filter((a) => !a.voice);
  return h`<div class="stack"><section class="card row" style="align-items:flex-start;gap:20px">${avatar(u, 'l', false)}<div class="grow stack s"><div><h1>${u.nickname}</h1><p class="sub">${u.bio || '아직 소개가 없어요.'}</p></div>
      <div class="row small"><span>공개 생각소리 <b>${u.voices}</b></span>${u.followers != null ? h`<a href="/u/${u.id}/followers">팔로워 <b>${u.followers}</b></a><a href="/u/${u.id}/followings">팔로잉 <b>${u.followings}</b></a>` : ''}${u.finished != null ? h`<span>완독 <b>${u.finished}권</b></span>` : ''}${u.rate ? h`<span>두 미션 달성 <b>${u.rate.days ? `${u.rate.both}/${u.rate.days}일` : '데이터 없음'}</b></span>` : ''}</div>
      ${u.badges?.length ? h`<div class="row" style="gap:6px">${u.badges.map((b) => h`<span class="tag" title="${b.desc}">${b.name}</span>`)}</div>` : ''}
      <div class="row">${u.self ? h`<a class="btn s" href="/me">프로필과 공개 설정</a>` : h`${followBtn(u)}${u.following ? h`<button class="btn s" data-act="mute" data-id="${u.id}" data-on="${u.muted ? 0 : 1}">${u.muted ? '새 글 알림 켜기' : '새 글 알림 끄기'}</button>` : ''}<button class="act" data-act="reportUser" data-id="${u.id}">신고</button><button class="act" data-act="block" data-id="${u.id}">차단</button>`}</div></div>
      ${u.reading && h`<div class="row nw">${cover(u.reading)}<div class="small"><span class="sub">읽는 중</span><br><b>${u.reading.title}</b><br>${u.reading.percent}%</div></div>`}</section>
    <section><h2 style="margin-bottom:12px">${u.self ? '공개한 생각소리' : '생각소리'}</h2>${voices.length ? h`<div class="grid2">${voices.map(act)}</div>` : empty('공개한 생각소리가 없어요', '')}</section>${acts.length ? h`<section><h2 style="margin-bottom:12px">독서 활동</h2><div class="stack s">${acts.map(act)}</div></section>` : ''}</div>`;
});
actions.mute = async (el) => { await putJ(`/users/${el.dataset.id}/mute`, { on: el.dataset.on === '1' }); toast(el.dataset.on === '1' ? '이 회원의 알림을 껐어요. 피드에는 계속 보여요.' : '알림을 켰어요.'); refresh(); };
for (const kind of ['followers', 'followings']) {
  page(`/u/:id/${kind}`, async ({ id }, q) => {
    const l = await api(`/users/${id}/${kind}` + qs({ q: q.q }));
    return h`${tabs(kind, [['followings', '팔로잉', `/u/${id}/followings`], ['followers', '팔로워', `/u/${id}/followers`]])}<h1 class="skip">${kind === 'followers' ? '팔로워' : '팔로잉'}</h1><form class="row nw" data-form="people"><input type="search" name="q" value="${q.q || ''}" placeholder="닉네임 검색" aria-label="닉네임 검색"><button class="btn">검색</button></form>
      ${l.length ? h`<ul class="list card" style="margin-top:14px">${l.map((u) => h`<li class="row nw">${avatar(u)}<div class="grow"><a href="/u/${u.id}" class="strong">${u.nickname}</a><div class="small sub">${u.bio}</div></div>${u.id !== state.me.id ? followBtn(u) : ''}</li>`)}</ul>` : h`<div style="margin-top:14px">${empty(kind === 'followers' ? '팔로워가 없어요' : '팔로우한 회원이 없어요', '')}</div>`}`;
  });
}
forms.people = (v) => go(location.pathname + qs(v));

page('/notifications', async () => {
  const l = await api('/notifications');
  return h`${head('새소식', '', l.some((n) => !n.read) && h`<button class="btn s" data-act="readAll">모두 읽음</button>`)}${l.length ? h`<ul class="list card">${l.map((n) => h`<li class="row nw"><span class="state ${n.read ? 'off' : 'wait'}">${n.read ? '읽음' : '새소식'}</span><button class="grow link" style="text-align:left;text-decoration:none;color:inherit;font-weight:${n.read ? 400 : 700}" data-act="openNoti" data-id="${n.id}" data-link="${n.link}">${n.text}<br><small class="sub" style="font-weight:400">${when(n.created_at)}</small></button></li>`)}</ul>` : empty('새소식이 없어요', '독서 알림, 팔로우한 독자의 새 글, 공감과 댓글이 여기에 모여요.')}<p style="margin-top:14px"><a href="/me">알림 설정 바꾸기</a></p>`;
});
actions.readAll = async () => { await post('/notifications/read'); refresh(); };
actions.openNoti = async (el) => { await post('/notifications/read', { id: Number(el.dataset.id) }); go(el.dataset.link || '/notifications'); };

page('/ranking', async (p, q) => {
  const period = q.period || 'month', metric = q.metric || 'score', r = await api('/ranking' + qs({ period, metric, date: q.date }));
  const val = (x) => (metric === 'rate' ? pct(x.rate) : metric === 'streak' ? `${x.streak}일` : `${x.score}P`);
  const row = (x, me) => h`<div class="rank ${me && 'me'}"><b class="num">${x.rank ?? '-'}</b>${avatar(x)}<div class="grow"><b>${x.nickname}</b>${me && h` <span class="state">나</span>`}<div class="small sub num">두 미션 ${x.both_days}/${x.days}일 (${pct(x.rate)})${x.joined > r.from ? ` · ${ymd(x.joined)} 가입` : ''}</div></div><b class="num" style="font-size:1.15rem">${val(x)}</b></div>`;
  const link = (o) => '/ranking' + qs({ period, metric, ...o }), prev = addDays(r.from, -1), next = addDays(r.to, 1);
  return h`${head('랭킹', '잘 말하는 순서가 아니라 꾸준히 실천한 기록이에요.')}${tabs(metric, [['score', '미션 점수', link({ metric: 'score' })], ['rate', '달성률', link({ metric: 'rate' })], ['streak', '연속 달성', link({ metric: 'streak' })]])}
    <div class="stack"><div class="row between"><div class="row"><a class="btn s ${period === 'month' && 'main'}" href="${link({ period: 'month' })}">월간</a><a class="btn s ${period === 'week' && 'main'}" href="${link({ period: 'week' })}">주간</a></div><div class="row nw" style="gap:2px"><a class="icon" href="${link({ date: prev })}" aria-label="이전 기간">${icon('left')}</a><span>${ymd(r.from)} ~ ${ymd(r.to)}</span>${next <= state.me.today ? h`<a class="icon" href="${link({ date: next })}" aria-label="다음 기간">${icon('right')}</a>` : ''}</div></div>
    ${!r.joined ? h`<div class="note row between"><span class="grow">지금은 순위에 참여하지 않고 있어요. 참여하면 닉네임과 점수, 달성률만 공개돼요.</span><button class="btn s main" data-act="joinRank">순위 참여하기</button></div>` : ''}
    ${r.mine ? h`<section class="card"><h2>나의 기록</h2>${row(r.mine, true)}${metric === 'rate' && r.mine.days < 7 ? h`<p class="hint">달성률 순위는 마감된 미션이 7일 이상일 때 올라가요. 지금은 ${r.mine.days}일이에요.</p>` : ''}</section>` : ''}
    ${r.items.length ? h`<ul class="list card">${r.items.map((x) => h`<li>${row(x, x.id === state.me.id)}</li>`)}</ul>` : empty('아직 순위가 없어요', metric === 'rate' ? '마감된 미션이 7일 이상 쌓이면 표시돼요.' : '첫 미션이 마감되면 순위가 시작돼요.')}
    <p class="hint">마감된 일일 미션 점수만 합산해요. 보너스, 공감, 유료 등급은 반영하지 않고 점수가 같으면 공동 순위예요. 진도는 스스로 기록하는 값이에요.</p></div>`;
});
actions.joinRank = async () => { await patch('/me', { settings: { rank: true } }); toast('순위에 참여했어요. 마이페이지에서 언제든 그만둘 수 있어요.'); refresh(); };

// ── 챌린지 ─────────────────────────────────────────────
page('/challenges', async () => {
  const d = await api('/challenges'), mine = d.items.filter((c) => c.joined), rest = d.items.filter((c) => !c.joined && c.phase !== '종료'), old = d.items.filter((c) => !c.joined && c.phase === '종료');
  const card = (c) => h`<article class="card stack s"><div class="row between"><span class="tag">${c.type_name}</span><span class="state ${c.phase === '종료' ? 'off' : c.phase === '모집 중' ? 'wait' : ''}">${c.phase}</span></div><h2><a href="/challenges/${c.id}" style="color:inherit;text-decoration:none">${c.title}</a></h2><p class="sub">${c.intro}</p>${c.book_title && h`<p>지정도서: <b>${c.book_title}</b></p>`}<p class="small sub">${ymd(c.start_date)} ~ ${ymd(c.end_date)} · ${c.members}/${c.capacity}명${c.club_only ? ' · CLUB 전용' : ''}</p><a class="btn ${!c.joined && c.phase !== '종료' && 'main'}" href="/challenges/${c.id}">${c.joined ? '현황 보기' : '자세히 보기'}</a></article>`;
  return h`${head('챌린지', '함께 읽으면 더 오래 이어져요.', state.me.can_host && h`<a class="btn main" href="/challenges/new">챌린지 만들기</a>`)}<div class="stack">${mine.length ? h`<section><h2 style="margin-bottom:12px">참여 중</h2><div class="grid2">${mine.map(card)}</div></section>` : ''}<section><h2 style="margin-bottom:12px">참여할 수 있는 챌린지</h2>${rest.length ? h`<div class="grid2">${rest.map(card)}</div>` : empty('지금 모집 중인 챌린지가 없어요', '초대 링크를 받았다면 링크로 바로 참여할 수 있어요.')}</section>${old.length ? h`<section><h2 style="margin-bottom:12px">지난 챌린지</h2><div class="grid2">${old.map(card)}</div></section>` : ''}</div>`;
});
page('/challenges/new', () => editForm({ type: 'monthly', capacity: 30, is_public: 1, start_date: state.me.today, end_date: addDays(state.me.today, 29) }));
page('/challenges/:id/edit', async ({ id }) => editForm(await api('/challenges/' + id)));
const T = { monthly: '월간 한 권 (각자 고른 책)', fixed_book: '지정도서 (모두 같은 책)', seven_day: '7일 실천', team: '팀 챌린지', topic: '주제 챌린지' };
function editForm(c) {
  return [h`${head(c.id ? '챌린지 수정' : '챌린지 만들기')}<form class="card stack" data-form="challenge" data-id="${c.id || ''}"><label class="f">유형<select name="type">${Object.entries(T).map(([k, t]) => h`<option value="${k}" ${k === c.type && h`selected`}>${t}</option>`)}</select></label><label class="f">이름<input name="title" value="${c.title || ''}" maxlength="60" required></label><label class="f">소개<textarea name="intro" maxlength="1000">${c.intro || ''}</textarea></label>
    <div data-for="fixed_book" class="stack s"><input type="hidden" name="book_id" value="${c.book_id || ''}"><p><b>지정도서</b> <span data-book>${c.book_title || '아직 선택하지 않았어요'}</span></p><button type="button" class="btn" data-act="chooseBook">책 찾아 선택</button></div><label class="f" data-for="topic">주제<input name="topic" value="${c.topic || ''}" maxlength="40" placeholder="예: AI, 역사, 자기계발"></label>
    <div class="two"><label class="f">시작일<input type="date" name="start_date" value="${c.start_date}" required></label><label class="f">종료일<input type="date" name="end_date" value="${c.end_date}" required></label><label class="f">정원<input type="number" name="capacity" min="2" max="1000" value="${c.capacity}" required></label></div>
    <div><label class="check"><input type="checkbox" name="is_public" ${c.is_public ? h`checked` : ''}><span>목록에 공개하기 (끄면 초대 링크로만 참여)</span></label><label class="check"><input type="checkbox" name="club_only" ${c.club_only ? h`checked` : ''}><span>CLUB 회원 전용</span></label></div><button class="btn main">${c.id ? '저장' : '만들기'}</button></form>`,
  (el) => { const f = $('form', el), sync = () => el.querySelectorAll('[data-for]').forEach((x) => { x.hidden = x.dataset.for !== f.elements.type.value; }); f.elements.type.onchange = sync; sync(); }];
}
let picks = [];
actions.chooseBook = (el) => {
  const f = el.closest('form');
  picks = [];
  return ask({
    title: '지정도서 선택', ok: '선택', body: h`<div class="row nw"><input type="search" name="bq" placeholder="제목 또는 ISBN" aria-label="도서 검색"><button type="button" class="btn" data-act="chooseSearch">검색</button></div><div data-res></div>`,
    onSubmit: async (v) => {
      const b = picks[v.pick];
      if (!b) throw new Error('책을 검색해 하나를 골라 주세요.');
      const saved = await post('/books', b);
      f.elements.book_id.value = saved.id;
      $('[data-book]', f).textContent = `${saved.title} (${saved.publisher || saved.author})`;
    },
  });
};
actions.chooseSearch = async (el) => {
  const f = el.closest('form'), r = await api('/books/search' + qs({ q: f.elements.bq.value }));
  picks = r.items;
  $('[data-res]', f).innerHTML = h`${r.error && h`<p class="note">${r.error}</p>`}${picks.map((b, i) => h`<label class="check"><input type="radio" name="pick" value="${i}"><span>${b.title}<br><small class="sub">${[b.author, b.publisher, b.pages && b.pages + '쪽'].filter(Boolean).join(' · ')}</small></span></label>`)}${!picks.length && h`<p class="sub">검색 결과가 없어요.</p>`}`;
};
forms.challenge = async (v, f) => {
  const b = { ...v, capacity: Number(v.capacity), book_id: Number(v.book_id) || null }, id = f.dataset.id;
  const r = id ? await patch('/challenges/' + id, b) : await post('/challenges', b);
  toast(id ? '저장했어요.' : '챌린지를 만들었어요.'); go('/challenges/' + r.id);
};
page('/challenges/:id', async ({ id }, q) => {
  const c = await api(`/challenges/${id}` + qs({ invite: q.invite })), over = c.phase === '종료';
  return h`${head(c.title, h`${c.type_name} · ${ymd(c.start_date)} ~ ${ymd(c.end_date)} · ${c.members}/${c.capacity}명 · 진행 ${c.host}`, h`<span class="state">${c.phase}</span>`)}<div class="cols"><div class="stack">
    ${c.notices.map((n) => h`<div class="note"><b>${n.title}</b><p style="white-space:pre-wrap">${n.body}</p></div>`)}<section class="card stack s"><p style="white-space:pre-wrap">${c.intro}</p>${c.book_title && h`<div class="row nw">${cover(c, '', `/book/${c.book_id}`)}<div><span class="small sub">지정도서</span><br><b>${c.book_title}</b><br><a href="/book/${c.book_id}">이 책으로 계획 세우기</a></div></div>`}${c.topic && h`<p>주제: <a class="tag" href="/explore?keyword=${encodeURIComponent(c.topic)}">#${c.topic}</a></p>`}</section>
    ${!c.joined && !over ? h`<form class="card stack" data-form="join" data-id="${c.id}" data-invite="${q.invite || ''}"><h2>참여하기</h2>${c.type === 'team' ? h`<label class="f">팀 이름<input name="team" list="teams" maxlength="20" required><datalist id="teams">${c.team_names?.map((t) => h`<option>${t}</option>`)}</datalist><small>같은 이름을 쓰면 같은 팀이 돼요.</small></label>` : ''}<label class="check"><input type="checkbox" name="agree" required><span>매일 독서와 생각소리 미션에 참여하고, 참여 회원에게 닉네임과 달성률, 점수가 보이는 것에 동의해요.</span></label><p class="hint">참여한 날부터 집계하고 개인 포인트는 중복해서 주지 않아요. 음성은 직접 공유한 것만 보여요.</p><button class="btn main">참여하기</button></form>` : ''}
    ${c.joined ? h`<section><div class="sec"><h2>모임의 생각소리</h2><a href="/record">녹음하기</a></div>${c.feed.length ? h`<div class="stack">${c.feed.map((v) => voiceCard(v))}</div>` : empty('아직 모임에 공유한 생각소리가 없어요', '녹음할 때 공개 범위를 ‘챌린지 회원’으로 골라 보세요.')}</section>` : ''}</div>
    <div class="stack">${c.me && h`<section class="card"><h2>나의 달성률</h2><p style="font-size:2rem;font-weight:800" class="num">${pct(c.me.rate)}</p><p class="sub small">두 미션 모두 완료 ${c.me.both_days}/${c.me.days}일 · ${c.me.joined_at}부터 집계</p></section>`}
    ${c.teams && h`<section class="card"><h2>팀별 평균 달성률</h2><ul class="list">${c.teams.map((t) => h`<li><div class="row between"><b>${t.name}</b><span class="num">${pct(t.rate)} · ${t.members}명</span></div><div class="bar"><i style="width:${t.rate || 0}%"></i></div></li>`)}</ul></section>`}
    ${c.list && h`<section class="card"><h2>참여 현황</h2><ul class="list">${c.list.map((m) => h`<li class="rank"><b>${m.rank}</b>${avatar(m)}<div><b>${m.nickname}</b><div class="small sub">${m.team ? m.team + ' · ' : ''}${m.both_days}/${m.days}일 · ${pct(m.rate)}</div></div><div style="text-align:right"><b class="num">${m.score}P</b>${c.manage && m.id !== state.me.id ? h`<br><button class="link small" data-act="kick" data-id="${m.id}" data-c="${c.id}">내보내기</button>` : ''}</div></li>`)}</ul></section>`}
    ${c.invite && h`<section class="card stack s"><h2>초대 링크</h2><p class="hint">링크를 아는 사람은 이 챌린지에 참여할 수 있어요.</p><button class="btn" data-act="copyInvite" data-url="${location.origin}/challenges/${c.id}?invite=${c.invite}">링크 복사</button></section>`}
    ${c.manage || c.joined ? h`<div class="row">${c.manage ? h`<a class="btn s" href="/challenges/${c.id}/edit">수정</a><button class="btn s" data-act="chNotice" data-id="${c.id}">모임 공지</button>` : ''}${c.joined && !over ? h`<button class="btn s danger" data-act="leave" data-id="${c.id}">탈퇴</button>` : ''}</div>` : ''}</div></div>`;
});
forms.join = async (v, f) => { await post(`/challenges/${f.dataset.id}/join`, { ...v, invite: f.dataset.invite }); toast('챌린지에 참여했어요.'); refresh(); };
actions.leave = async (el) => { if (await ask({ title: '챌린지에서 나갈까요?', body: h`<p>모임에만 공유한 생각소리는 서로 볼 수 없게 돼요. 개인 기록과 점수는 그대로예요.</p>`, ok: '나가기', danger: true, onSubmit: () => post(`/challenges/${el.dataset.id}/leave`) })) go('/challenges'); };
actions.kick = async (el) => { if (await ask({ title: '참여자를 내보낼까요?', ok: '내보내기', danger: true, body: h`<label class="f">사유<input name="reason" required maxlength="300"></label>`, onSubmit: (v) => post(`/challenges/${el.dataset.c}/remove`, { user_id: Number(el.dataset.id), reason: v.reason }) })) refresh(); };
actions.chNotice = async (el) => { if (await ask({ title: '모임 공지', ok: '게시', body: h`<label class="f">제목<input name="title" required maxlength="100"></label><label class="f">내용<textarea name="body" required maxlength="3000"></textarea></label>`, onSubmit: (v) => post(`/challenges/${el.dataset.id}/notice`, v) })) refresh(); };
actions.copyInvite = async (el) => { try { await navigator.clipboard.writeText(el.dataset.url); toast('초대 링크를 복사했어요.'); } catch { ask({ title: '초대 링크', ok: '닫기', cancel: '', body: h`<input readonly value="${el.dataset.url}" aria-label="초대 링크">` }); } };
