import { h, page, api, post, patch, putJ, forms, actions, ask, toast, state, go, refresh, icon, $, ymd, dow, dt, mmss, pt, pct, qs, addDays, addMonth, monthEnd, daysBetween } from './core.js';
import { cover, head, empty, wave, voiceCard, tabs, visFields, myChallenges, aiLabel, playList, pausePlayer, avatar } from './ui.js';

// ── 내 대시보드 ─────────────────────────────────────────
function todayCard(p) {
  if (!p) return empty('이번 달에 읽을 책을 골라 볼까요?', '책을 고르면 남은 날짜에 맞춰 매일 읽을 분량을 정해 드려요.', h`<a class="btn main" href="/books">${icon('search')}책 찾기</a>`);
  const m = p.mission, b = p.book;
  const info = h`<div class="row nw" style="align-items:flex-start;gap:18px">${cover(b, 'm', `/book/${b.id}`)}<div class="grow stack s"><div><h2><a href="/book/${b.id}" style="text-decoration:none">${b.title}</a></h2><p class="sub small">${b.author}</p></div>
    <div class="bar" role="img" aria-label="진행률 ${p.percent}%"><i style="width:${p.percent}%"></i></div><p class="small sub num">${p.read}/${p.total}쪽 (${p.percent}%)${p.status === 'active' ? ` · 남은 ${p.pages_left}쪽 · 남은 ${p.days_left}일` : ''}</p></div></div>`;
  let main;
  if (p.status === 'overdue') {
    main = h`<div><h1>계획한 기간이 끝났어요</h1><p class="sub">읽은 ${p.read}쪽은 그대로 남아 있어요. 새 종료일을 정하면 남은 ${p.pages_left}쪽을 다시 나눠 드려요.</p></div>
      <form class="row" data-form="extend" data-id="${p.id}"><label class="row nw">새 종료일<input type="date" name="end_date" min="${state.me.today}" value="${addDays(state.me.today, Math.min(29, Math.ceil(p.pages_left / 15)))}" style="max-width:190px;font-size:1rem"></label><button class="btn hl">연장하고 이어 읽기</button><button type="button" class="btn" data-act="archivePlan" data-id="${p.id}">그만 읽기</button></form>`;
  } else if (!m && p.status === 'done') {
    main = h`<div><h1>완독했어요. 축하해요!</h1><p class="sub">${p.reviewed ? '종합 서평도 남겼어요. 다음 책을 골라 볼까요?' : '책 전체를 돌아보는 종합 음성 서평을 남기면 100P를 받아요.'}</p></div><div class="row">${!p.reviewed && h`<a class="btn hl" href="/record?review=${p.id}">${icon('mic')}종합 서평 녹음</a>`}<a class="btn" href="/books">다음 책 찾기</a></div>`;
  } else if (!m) {
    main = h`<div><h1>${ymd(p.start_date)}에 시작해요</h1><p class="sub">첫날에는 ${p.next?.pages}쪽을 읽어요.</p></div>`;
  } else {
    const ok = m.read_state === 'done';
    main = h`<div><h1 style="font-size:1rem;font-weight:600">${ok ? '오늘 목표를 다 읽었어요' : '오늘 읽을 분량'}</h1><p class="pages num"><mark style="background:none">${m.goal_from}–${m.goal_to}</mark><small>쪽 · ${m.goal}쪽 분량</small></p></div>
      <div class="steps"><div class="step ${ok && 'ok'}"><h3>읽기</h3>${ok ? h`<p class="done">${icon('check')}${m.actual_to}쪽까지 읽음</p>` : h`<p class="sub small">${m.read_pages ? `${m.actual_to}쪽까지 읽었어요. ${m.goal_to - m.actual_to}쪽 남았어요.` : '실제로 읽은 마지막 쪽을 적어 주세요.'}</p>`}
        ${p.status === 'active' ? h`<form class="row nw" data-form="readPage" data-id="${p.id}"><input name="page" type="number" inputmode="numeric" min="${m.goal_from - 1}" max="${p.end_page}" value="${ok ? '' : m.goal_to}" placeholder="마지막 쪽" aria-label="읽은 마지막 쪽" required><button class="btn ${ok ? '' : 'hl'}">${ok ? '더 읽음' : '저장'}</button></form>` : ''}</div>
      <div class="step ${m.voice && 'ok'}"><h3>말하기</h3>${m.voice ? h`<p class="done">${icon('check')}생각소리 제출</p>${m.read_pages ? h`<p class="sub small">오늘 기록은 보관함에서 다시 들을 수 있어요.</p>` : h`<p class="small">1쪽 이상 읽고 기록해야 미션으로 인정돼요.</p>`}` : h`<p class="sub small">${ok ? '독서는 완료했어요. 오늘의 생각을 목소리로 남겨주세요.' : '30초에서 3분이면 충분해요.'}</p><a class="btn ${ok && 'hl'}" href="/record">${icon('mic')}생각소리 녹음</a>`}</div></div>
      <p class="small sub">${p.next && m.read_pages ? h`내일 목표는 ${p.next.from}~${p.next.to}쪽이에요. ` : ''}오늘 미션은 밤 12시에 마감돼요.</p>${p.status === 'done' && !p.reviewed ? h`<a class="btn hl" href="/record?review=${p.id}">종합 서평 녹음하고 100P 받기</a>` : ''}`;
  }
  return h`<section class="nowcard" aria-label="오늘의 독서">${main}${info}</section>`;
}
const stat = (k, v, u) => h`<div><dt>${k}</dt><dd class="num">${v}<small>${u}</small></dd></div>`;

page('/', async () => {
  const d = await api('/home'), s = d.summary, me = state.me;
  return h`<h1 class="skip">내 대시보드</h1>${d.notices.length ? h`<details class="note" style="margin-bottom:18px"><summary><b>공지</b> ${d.notices[0].title}</summary>${d.notices.map((n) => h`<p style="margin-top:9px;white-space:pre-wrap"><b>${n.title}</b><br>${n.body}</p>`)}</details>` : ''}
  <div class="cols"><div class="stack">${todayCard(d.plan)}
    <section class="card"><div class="sec"><h2>이번 달의 파형</h2><a href="/calendar">달력 보기</a></div>${wave(d.calendar)}</section>
    <section><div class="sec"><h2>최근 생각소리</h2><a href="/archive">보관함</a></div><div class="stack">${d.recent.length ? d.recent.map((v) => voiceCard(v)) : empty('첫 생각소리를 기다리고 있어요', '오늘 읽은 문장 하나만 떠올려 말해 보세요.', h`<a class="btn" href="/record">녹음하러 가기</a>`)}</div></section></div>
  <div class="stack"><section class="card"><div class="sec"><h2>${me.nickname} 님의 이번 달</h2><a href="/report">리포트</a></div><dl class="stats" style="margin:0">
      ${stat('읽은 분량', s.pages, '쪽')}${stat('목표 달성', s.read_days, '일')}${stat('생각소리', s.voice_days, '일')}${stat('연속 실천', s.streak.current, '일')}${stat('누적 완독', s.finished_total, '권')}<div><dt>보유 포인트</dt><dd><a href="/points" style="color:inherit" class="num">${s.balance}<small>P</small></a></dd></div></dl></section>
    ${s.badges.length ? h`<section class="card"><h2>배지</h2><div class="row" style="margin-top:10px">${s.badges.map((b) => h`<span class="tag" title="${b.desc}">${b.name}</span>`)}</div></section>` : ''}
    ${d.challenges.length ? h`<section class="card"><h2>참여 중인 챌린지</h2><ul class="list">${d.challenges.map((c) => h`<li><a class="strong" href="/challenges/${c.id}">${c.title}</a><div class="small sub">${c.phase} · ${ymd(c.end_date)}까지 · ${c.members}명</div></li>`)}</ul></section>` : ''}
    <section class="card"><div class="sec"><h2>팔로잉 새소식</h2><a href="/feed?tab=following">더 보기</a></div>${d.news.length ? h`<ul class="list">${d.news.map((n) => h`<li class="row nw">${avatar(n, 's')}<div class="grow small"><b>${n.nickname}</b> ${n.text}${n.voice && h`<br><a href="/voice/${n.voice.id}">${n.voice.title}</a>`}</div></li>`)}</ul>` : h`<p class="sub small">팔로우한 독자의 새 생각소리가 여기에 모여요. <a href="/feed">커뮤니티 둘러보기</a></p>`}</section></div></div>`;
});
forms.readPage = async (v, f) => {
  const save = (confirm) => post(`/plans/${f.dataset.id}/page`, { page: Number(v.page), confirm });
  let r;
  try { r = await save(); } catch (e) {
    if (e.code !== 'CONFIRM_BACK') throw e;
    if (!(await ask({ title: '오늘 기록을 고칠까요?', body: h`<p>${e.message}</p>`, ok: '고치기', onSubmit: async () => { r = await save(true); } }))) return;
  }
  toast(r.message);
  refresh();
};
forms.extend = async (v, f) => { await patch(`/plans/${f.dataset.id}`, { end_date: v.end_date }); toast('기간을 연장하고 남은 분량을 다시 나눴어요.'); refresh(); };

// ── 도서 검색·등록 ───────────────────────────────────────
let found = [];
// 예스24 약관: 책 정보를 보여 줄 때 예스24 상품 페이지로 가는 링크를 둡니다.
const yes24 = (b) => (b.provider === 'yes24' && b.provider_id ? h`<a class="small" href="https://www.yes24.com/product/goods/${encodeURIComponent(b.provider_id)}" target="_blank" rel="noopener">예스24에서 보기</a>` : '');
const bookRow = (b, i) => h`<li class="row nw" style="align-items:flex-start;gap:16px">${cover(b)}<div class="grow"><h3>${b.title}</h3><p class="small sub">${[b.author, b.publisher, b.pubdate].filter(Boolean).join(' · ')}</p><p class="small sub">${b.isbn && `ISBN ${b.isbn} · `}${b.pages ? `${b.pages}쪽` : '쪽수 정보 없음 (직접 입력)'}</p>${yes24(b)}</div><button class="btn s main" data-act="pick" data-i="${i}">선택</button></li>`;
page('/books', async (p, q) => {
  let res = '';
  if (q.q) {
    const r = await api('/books/search' + qs({ q: q.q }));
    found = r.items;
    res = h`${r.error && h`<div class="note row between"><span>${r.error}</span><button class="btn s" data-act="reload">다시 시도</button></div>`}
      ${found.length ? h`<div class="card"><p class="sub small">같은 제목이라도 판본마다 쪽수가 달라요. 가지고 있는 책의 출판사와 ISBN을 확인해 주세요.</p><ul class="list">${found.map(bookRow)}</ul></div>` : empty(`‘${q.q}’ 검색 결과가 없어요`, '제목을 짧게 줄여 보거나 ISBN으로 찾아보세요. 직접 등록할 수도 있어요.')}`;
  }
  return h`${head('도서 검색', '제목, 저자, ISBN으로 찾으면 쪽수까지 채워 드려요.')}<div class="stack"><form class="row nw" data-form="bookSearch" role="search"><input name="q" type="search" value="${q.q || ''}" placeholder="제목, 저자 또는 ISBN" aria-label="도서 검색어" required><button class="btn main">${icon('search')}검색</button></form>
    ${res}<details class="card" ${q.manual && h`open`}><summary class="strong">찾는 책이 없나요? 직접 등록하기</summary><form class="stack" data-form="manualBook" style="margin-top:16px"><div class="two"><label class="f">책 제목<input name="title" required maxlength="200"></label><label class="f">전체 쪽수<input name="pages" type="number" inputmode="numeric" min="1" max="20000" required><small>전자책은 화면에 보이는 고정 쪽수를 적어 주세요.</small></label><label class="f">저자 (선택)<input name="author" maxlength="100"></label><label class="f">출판사 (선택)<input name="publisher" maxlength="100"></label></div><button class="btn main">등록하고 계획 세우기</button></form></details></div>`;
});
forms.bookSearch = (v) => go('/books' + qs({ q: v.q.trim() }));
actions.pick = async (el) => { const b = await post('/books', found[Number(el.dataset.i)]); go(`/book/${b.id}`); };
forms.manualBook = async (v) => { const b = await post('/books', { ...v, provider: 'manual' }); go(`/book/${b.id}`); };

function preview(f) {
  const n = (k) => Number(f.elements[k].value), box = $('[data-preview]', f);
  const s = f.elements.start_date.value, e = f.elements.end_date.value, R = n('end_page') - n('start_page') + 1, D = s && e ? daysBetween(s, e) + 1 : 0;
  if (!(R > 0) || !(D > 0)) { box.textContent = '쪽수와 날짜를 확인해 주세요.'; return; }
  const a = Math.floor(R / D), r = R % D;
  box.textContent = !a ? `${R}쪽을 ${D}일 동안 읽어요. 처음 ${R}일은 하루 1쪽, 이후는 쉬는 날이에요.` : r ? `${R}쪽을 ${D}일 동안 읽어요. 처음 ${r}일은 하루 ${a + 1}쪽, 이후 ${D - r}일은 ${a}쪽이에요.` : `${R}쪽을 ${D}일 동안 하루 ${a}쪽씩 읽어요.`;
}
page('/book/:id', async ({ id }) => {
  const d = await api('/books/' + id), b = d.book, today = state.me.today;
  const start = d.can_start_today ? today : addDays(today, 1), left = daysBetween(start, monthEnd(start));
  const end = left < 9 ? addDays(start, 29) : monthEnd(start);
  const form = d.plan ? h`<p class="note">지금 읽고 있는 책이 있어요. 완독하거나 보관한 뒤 이 책을 시작할 수 있어요.${!d.wished ? ' 읽고 싶은 책에 담아 두면 다음 달에 쉽게 고를 수 있어요.' : ''}</p>`
    : h`<section class="card"><h2>독서 계획 세우기</h2><form class="stack" data-form="plan" data-id="${b.id}" style="margin-top:14px"><p class="hint">실제로 가진 책의 마지막 쪽을 확인해 주세요. 해설이나 부록을 빼고 싶다면 줄여도 돼요.</p>
      <div class="two"><label class="f">시작 쪽<input name="start_page" type="number" min="1" value="1" required></label><label class="f">목표 마지막 쪽<input name="end_page" type="number" min="1" max="20000" value="${b.pages || ''}" required placeholder="쪽수 입력"></label><label class="f">시작일<input name="start_date" type="date" min="${start}" value="${start}" required></label><label class="f">완료 예정일<input name="end_date" type="date" min="${start}" value="${end}" required></label></div>
      <p class="note" data-preview aria-live="polite"></p><p class="hint">매일 목표를 채우면 +10P, 생각소리를 남기면 +20P. 하지 못한 미션은 각각 −10P예요.</p><button class="btn main">이 계획으로 시작</button></form></section>`;
  return [h`<div class="stack"><section class="row nw" style="align-items:flex-start;gap:22px">${cover(b, 'l')}<div class="grow stack s"><h1>${b.title}</h1><p class="sub">${b.author}<br>${[b.publisher, b.pubdate].filter(Boolean).join(' · ')}${b.isbn && h`<br>ISBN ${b.isbn}`}${b.pages && h`<br>${b.pages}쪽`}</p><div><button class="btn s" data-act="wish" data-id="${b.id}" data-on="${d.wished ? 0 : 1}">${icon('save')}${d.wished ? '읽고 싶은 책에서 빼기' : '읽고 싶은 책에 담기'}</button></div>${yes24(b)}</div></section>
    ${form}<section><div class="sec"><h2>이 책의 생각소리 ${d.total}개</h2>${d.voices.length > 1 ? h`<button class="link" data-act="playAll">이어 듣기</button>` : ''}</div>${d.voices.length ? h`<div class="grid2">${d.voices.map((v) => voiceCard(v))}</div>` : empty('아직 공개된 생각소리가 없어요', '이 책을 읽고 첫 목소리를 남겨 보세요.')}</section>
    ${d.others.length ? h`<section><div class="sec"><h2>다른 판본의 생각소리</h2></div><p class="note" style="margin-bottom:12px">판본이 달라 쪽수가 서로 맞지 않을 수 있어요.</p><div class="grid2">${d.others.map((v) => voiceCard(v))}</div></section>` : ''}</div>`,
  (el) => { list = [...d.voices]; const f = $('form[data-form=plan]', el); if (f) { f.oninput = () => preview(f); preview(f); } }];
});
let list = [];
actions.playAll = () => playList(list);
actions.wish = async (el) => { await putJ(`/books/${el.dataset.id}/wish`, { on: el.dataset.on === '1' }); refresh(); };
forms.plan = async (v, f) => { await post('/plans', { book_id: Number(f.dataset.id), start_date: v.start_date, end_date: v.end_date, start_page: Number(v.start_page), end_page: Number(v.end_page) }); toast('계획을 저장했어요. 오늘부터 함께 읽어요!'); go('/'); };

// ── 내 서재 ─────────────────────────────────────────────
page('/library', async (p, q) => {
  const d = await api('/library'), tab = q.tab || 'reading';
  const by = { reading: d.plans.filter((x) => ['active', 'overdue'].includes(x.status)), done: d.plans.filter((x) => x.status === 'done'), archived: d.plans.filter((x) => x.status === 'archived') };
  const card = (x) => h`<article class="card"><div class="row nw" style="align-items:flex-start;gap:16px">${cover(x.book, 'm', `/book/${x.book.id}`)}<div class="grow stack s"><div><h2>${x.book.title}</h2><p class="small sub">${x.book.author}</p></div><div class="bar"><i style="width:${x.percent}%"></i></div><p class="small sub num">${x.read}/${x.total}쪽 (${x.percent}%)<br>${ymd(x.start_date)} ~ ${ymd(x.end_date)}</p>
    ${x.groups.length ? h`<p class="small">앞으로 ${x.groups.map((g) => `${g.days}일 ${g.pages}쪽`).join(', 이후 ')}</p>` : ''}<div class="row"><a class="btn s" href="/archive?book=${x.book.id}">생각소리 ${x.voices}개</a>${['active', 'overdue'].includes(x.status) ? h`<button class="btn s" data-act="editPlan" data-id="${x.id}" data-end="${x.end_date}" data-page="${x.end_page}">계획 수정</button><button class="btn s danger" data-act="archivePlan" data-id="${x.id}">보관</button>` : ''}${x.status === 'done' && !x.reviewed ? h`<a class="btn s main" href="/record?review=${x.id}">종합 서평</a>` : ''}</div></div></div></article>`;
  const rows = by[tab];
  return h`${head('내 서재', '', h`<a class="btn main" href="/books">${icon('search')}책 찾기</a>`)}${tabs(tab, [['reading', `읽는 중 ${by.reading.length}`, '/library'], ['done', `완독 ${by.done.length}`, '/library?tab=done'], ['wish', `읽고 싶은 책 ${d.wishes.length}`, '/library?tab=wish'], ['archived', `보관 ${by.archived.length}`, '/library?tab=archived']])}
    ${tab === 'wish' ? (d.wishes.length ? h`<div class="grid2">${d.wishes.map((b) => h`<article class="card row nw">${cover(b, '', `/book/${b.id}`)}<div class="grow"><h3>${b.title}</h3><p class="small sub">${b.author}</p><div class="row"><a class="btn s" href="/book/${b.id}">계획 세우기</a><button class="btn s" data-act="wish" data-id="${b.id}" data-on="0">빼기</button></div></div></article>`)}</div>` : empty('읽고 싶은 책을 모아 보세요', '도서 화면에서 담아 두면 다음 달 책을 고르기 쉬워요.'))
      : rows.length ? h`<div class="grid2" style="grid-template-columns:repeat(auto-fill,minmax(min(100%,430px),1fr))">${rows.map(card)}</div>` : empty({ reading: '읽고 있는 책이 없어요', done: '아직 완독한 책이 없어요', archived: '보관한 책이 없어요' }[tab], '', tab === 'reading' && h`<a class="btn main" href="/books">책 찾기</a>`)}`;
});
actions.editPlan = async (el) => {
  if (await ask({ title: '계획 수정', ok: '저장', body: h`<p class="hint">오늘 목표는 그대로 두고 내일부터의 분량을 다시 계산해요.</p><label class="f">완료 예정일<input type="date" name="end_date" min="${state.me.today}" value="${el.dataset.end}" required></label><label class="f">목표 마지막 쪽<input type="number" name="end_page" value="${el.dataset.page}" required></label>`, onSubmit: (v) => patch(`/plans/${el.dataset.id}`, { end_date: v.end_date, end_page: Number(v.end_page) }) })) { toast('계획을 다시 계산했어요.'); refresh(); }
};
actions.archivePlan = async (el) => {
  let r;
  if (await ask({ title: '이 책을 보관할까요?', body: h`<p>지금까지의 기록과 점수는 남고, 내일부터 미션이 생기지 않아요. 오늘 등록하고 아무 기록이 없다면 등록 자체가 취소돼요.</p>`, ok: '보관', danger: true, onSubmit: async () => { r = await post(`/plans/${el.dataset.id}/archive`); } })) { toast(r.message); refresh(); }
};

// ── 독서 달력 ───────────────────────────────────────────
const RS = { done: '달성', partial: '일부', missed: '미완료', todo: '진행 전', exempt: '면제' };
let cal;
page('/calendar', async (p, q) => {
  const month = q.month || state.me.today.slice(0, 7);
  cal = await api('/calendar?month=' + month);
  const by = Object.fromEntries(cal.days.map((d) => [d.date, d])), cells = [];
  for (let i = 0; i < new Date(month + '-01T00:00:00Z').getUTCDay(); i++) cells.push(h`<div class="day blank"></div>`);
  for (let d = month + '-01'; d <= monthEnd(month + '-01'); d = addDays(d, 1)) {
    const x = by[d], n = Number(d.slice(8)), t = d === cal.today && 'today';
    if (!x) cells.push(h`<div class="day ${t}"><b>${n}</b></div>`);
    else if (x.future) cells.push(h`<div class="day future ${t}"><b>${n}</b><span>예정</span><span class="long">${x.goal_from}~${x.goal_to}쪽</span><span>${x.goal}쪽</span></div>`);
    else cells.push(h`<button class="day ${t} ${x.read_state === 'done' && x.voice ? 'full' : x.read_state === 'missed' ? 'miss' : x.read_state === 'todo' ? '' : 'part'}" data-act="day" data-date="${d}"><b>${n}</b><span>${RS[x.read_state]}</span><span class="num"><span class="long">읽음 </span>${x.read_pages}/${x.goal}<span class="long">쪽</span></span><span>${x.voice ? '음성 ○' : '음성 ✕'}</span></button>`);
  }
  return [h`${head('독서 달력', '', h`<a class="icon" href="/calendar?month=${addMonth(month, -1)}" aria-label="이전 달">${icon('left')}</a><b>${month.replace('-', '년 ')}월</b><a class="icon" href="/calendar?month=${addMonth(month, 1)}" aria-label="다음 달">${icon('right')}</a>`)}
    <div class="stack"><div class="cal">${[...'일월화수목금토'].map((x) => h`<div class="dow">${x}</div>`)}${cells}</div>
    <section class="card"><h2>${Number(month.slice(5))}월의 파형</h2>${wave(cal)}</section>
    <section class="card"><h2>목표 조정 기록</h2>${cal.history.length ? h`<ul class="list">${cal.history.slice(0, 40).map((x) => h`<li><div class="row between"><b>${x.reason}</b><span class="small sub">${ymd(x.date)}</span></div><div class="small sub">${x.title} · ${x.detail}</div></li>`)}</ul>` : h`<p class="sub">이 달에는 조정한 기록이 없어요.</p>`}</section></div>`,
  () => { if (by[q.day] && !by[q.day].future) dayDialog(q.day); }];
});
actions.day = (el) => dayDialog(el.dataset.date);
async function dayDialog(date) {
  const d = cal.days.find((x) => x.date === date);
  const r = await ask({
    title: `${ymd(date)} (${dow(date)})`, cancel: d.settled ? '닫기' : '', ok: d.settled ? '정정 신청' : '닫기',
    body: h`<p class="sub">${d.title}</p><dl class="adminstat"><div><dt>그날의 목표</dt><dd>${d.goal_from}~${d.goal_to}쪽</dd></div><div><dt>실제로 읽은 분량</dt><dd>${d.read_pages}쪽</dd></div><div><dt>독서</dt><dd>${RS[d.read_state]}</dd></div><div><dt>생각소리</dt><dd>${d.voice ? '제출' : '미제출'}</dd></div><div><dt>점수</dt><dd>${d.settled ? pt(d.points) : '밤 12시에 확정'}</dd></div></dl>
      ${d.settled && !d.voice && d.points < 30 && !d.exempt ? h`<p class="note">음성 미션을 제출하지 않아 점수가 차감되었어요. 실제 읽은 페이지는 기록되어 있습니다.</p>` : ''}${d.settled ? h`<p class="hint">마감된 날은 직접 고칠 수 없어요. 기록이 사실과 다르다면 정정을 신청해 주세요.</p>` : ''}`,
  });
  if (r && d.settled) go(`/support?type=correction&date=${date}`);
}

// ── 녹음 ───────────────────────────────────────────────
const QUESTIONS = ['오늘 어떤 문장이 기억에 남나요?', '왜 그 내용에 공감했나요?', '내 삶에 어떻게 적용하고 싶나요?', '오늘 무엇을 새로 배웠나요?', '저자의 어떤 말에 동의하거나 동의하지 않나요?', '이 부분을 누구에게 들려주고 싶나요?'];
let R = null; // 진행 중인 녹음. 업로드에 실패해도 다시 보낼 수 있도록 유지합니다.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
page('/record', async (p, q) => {
  const d = await api('/home'), m = d.plan?.mission, pol = state.me.policy;
  const kind = q.review ? 'review' : m && !m.voice ? 'mission' : 'free';
  const cs = await myChallenges();
  const sub = kind === 'review' ? `『${d.plan?.book.title || '완독한 책'}』 전체를 돌아보며 ${pol.review_min_sec}초 이상 말해 주세요.` : kind === 'mission' ? (m.read_pages ? `『${d.plan.book.title}』 ${m.goal_from}~${m.actual_to}쪽을 읽고` : `『${d.plan.book.title}』 · 아직 오늘 읽은 쪽을 기록하지 않았어요.`) : '미션과 별개로 남기는 자유 기록이에요. 점수에는 반영되지 않아요.';
  return [h`${head(kind === 'review' ? '종합 음성 서평' : kind === 'mission' ? '오늘의 생각소리' : '생각 남기기', sub)}
    <div class="cols"><section class="rec"><button class="q" data-r="q" title="다른 질문 보기">${QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)]}</button><canvas width="1120" height="192" aria-hidden="true"></canvas><div class="time" data-time role="timer">0:00</div><p class="sub" data-msg aria-live="polite">30초에서 3분을 추천해요. 최대 ${pol.max_voice_sec / 60}분까지 녹음할 수 있어요.</p><div class="row" data-ctl style="justify-content:center"></div></section>
    <form class="card stack" data-form="voice" data-kind="${kind}" data-plan="${q.review || ''}"><label class="f">제목 (선택)<input name="title" maxlength="80" placeholder="비워 두면 자동으로 붙여요"></label>
      ${state.me.ai.stt === 'browser' ? h`${SR ? h`<label class="check"><input type="checkbox" name="live" ${!/Mobi|Android/i.test(navigator.userAgent) && h`checked`}><span>말하는 동안 글로 받아쓰기<br><small class="sub">브라우저의 음성 인식을 사용해요. 소리가 브라우저 제조사로 전송될 수 있어요.</small></span></label>` : ''}<label class="f">말한 내용 (선택)<textarea name="transcript" maxlength="20000" placeholder="${SR ? '받아쓰기 결과가 여기에 나타나요. 고칠 수 있어요.' : '간단히 적어 두면 핵심과 키워드를 정리해 드려요.'}"></textarea></label>` : h`<p class="hint">올린 음성은 AI가 글로 옮기고 핵심을 정리해요.</p>`}
      ${visFields({ visibility: 'private' }, cs)}<button class="btn main wide" disabled data-send>저장하고 제출</button><p class="hint">AI 정리가 늦어지거나 실패해도 제출은 그대로 인정돼요.</p></form></div>`,
  (el) => recorder(el, pol)];
});
function recorder(el, pol) {
  const ctl = $('[data-ctl]', el), time = $('[data-time]', el), msg = $('[data-msg]', el), send = $('[data-send]', el), cv = $('canvas', el), form = $('form', el);
  const g = cv.getContext('2d');
  R = { blob: null, sec: 0 };
  let rec, stream, ac, an, chunks = [], t0 = 0, acc = 0, timer, levels = [], sr, url, dead = false;
  const btn = (a, t, i, c = '') => String(h`<button type="button" class="btn ${c}" data-r="${a}">${icon(i)}${t}</button>`);
  const paint = () => {
    cv.classList.toggle('idle', !levels.length);
    g.clearRect(0, 0, 1120, 192); g.fillStyle = '#D4B26A';
    levels.slice(-80).forEach((v, i) => { const H = Math.max(6, v * 186); g.beginPath(); g.roundRect(i * 14, 96 - H / 2, 8, H, 4); g.fill(); });
  };
  const sec = () => acc + (t0 ? (Date.now() - t0) / 1000 : 0);
  const hold = () => { acc = sec(); t0 = 0; };
  function ui(s) {
    send.disabled = s !== 'ready';
    ctl.innerHTML = {
      idle: String(h`<button type="button" class="mic" data-r="start" aria-label="녹음 시작">${icon('mic')}</button>`) + '<div style="width:100%"></div>' + btn('file', '음성 파일 올리기', 'down'),
      recording: btn('pause', '일시정지', 'pause') + btn('stop', '녹음 끝내기', 'stop', 'hl'), paused: btn('resume', '이어서 녹음', 'mic') + btn('stop', '녹음 끝내기', 'stop', 'hl'),
      ready: `<audio controls src="${url}"></audio>` + btn('redo', '다시 녹음', 'mic'),
    }[s];
  }
  const listen = () => {
    if (!SR || !form.elements.live?.checked) return;
    sr = new SR(); sr.lang = 'ko-KR'; sr.continuous = true; sr.interimResults = false;
    sr.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) { const t = form.elements.transcript; t.value = (t.value + ' ' + e.results[i][0].transcript.trim()).trim(); } };
    sr.onend = () => { if (rec?.state === 'recording' && sr) try { sr.start(); } catch { /* 이미 시작됨 */ } };
    sr.onerror = (e) => { if (['not-allowed', 'service-not-allowed', 'network'].includes(e.error)) sr = null; };
    try { sr.start(); } catch { sr = null; }
  };
  const hush = () => { const s = sr; sr = null; s?.stop(); };
  const loop = () => {
    if (rec?.state === 'recording') {
      const b = new Uint8Array(an.fftSize); an.getByteTimeDomainData(b);
      let m = 0; for (const x of b) m = Math.max(m, Math.abs(x - 128));
      levels.push(Math.min(1, m / 90)); paint();
      time.textContent = mmss(sec());
      if (sec() >= pol.max_voice_sec) { toast('최대 길이에 도달해 녹음을 마쳤어요.'); rec.stop(); }
    }
  };
  const release = () => { clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); ac?.close().catch(() => {}); ac = stream = null; hush(); };
  const ready = (blob, s) => {
    if (dead) return;
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob); R = { blob, sec: s };
    time.textContent = mmss(s);
    msg.textContent = '들어 보고 마음에 들면 저장해 주세요.'; ui('ready');
  };
  async function begin() {
    if (!localStorage.voiceConsent) {
      if (!(await ask({ title: '녹음하기 전에 알려 드려요', ok: '확인하고 녹음', body: h`<ul style="padding-left:20px;margin:0"><li>음성은 서버에 저장되고 <b>기본으로 나만</b> 들을 수 있어요.</li><li>직접 공개를 선택한 기록만 다른 회원이 들을 수 있어요.</li><li>정리를 위해 음성이나 글이 AI 서비스로 전달될 수 있어요.</li><li>언제든 듣고, 내려받고, 삭제할 수 있어요.</li></ul><p class="hint">책을 길게 낭독하거나 다른 사람의 목소리를 담지 말아 주세요.</p>` }))) return;
      localStorage.voiceConsent = '1';
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { msg.textContent = '이 브라우저에서는 바로 녹음할 수 없어요. 휴대폰의 녹음 앱으로 만든 파일을 올려 주세요.'; return; }
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (e) {
      msg.textContent = e.name === 'NotAllowedError' ? '마이크 사용이 허용되지 않았어요. 주소창 옆 설정에서 마이크를 허용하거나 음성 파일을 올려 주세요.' : '마이크를 찾을 수 없어요. 연결을 확인하거나 음성 파일을 올려 주세요.';
      return;
    }
    if (dead) return release();
    pausePlayer();
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
    rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 64000 });
    chunks = []; acc = t0 = 0; levels = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstart = rec.onresume = () => { t0 = Date.now(); listen(); };
    rec.onpause = () => { hold(); hush(); };
    rec.onstop = () => { hold(); const b = new Blob(chunks, { type: rec.mimeType }); release(); ready(b, Math.max(1, Math.round(acc))); };
    ac = new AudioContext(); an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(stream).connect(an);
    rec.start(1000); timer = setInterval(loop, 90);
    msg.textContent = '듣고 있어요. 편하게 말해 보세요.'; ui('recording');
  }
  async function pickFile() {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = 'audio/*,.m4a,.mp3,.wav,.webm,.ogg';
    i.onchange = async () => {
      const f = i.files[0];
      if (!f) return;
      if (f.size > 20 * 1048576) return toast('파일이 너무 커요. 20MB 이하로 올려 주세요.', true);
      const c = new AudioContext();
      try { const s = (await c.decodeAudioData(await f.arrayBuffer())).duration; if (s > pol.max_voice_sec + 5) return toast(`${pol.max_voice_sec / 60}분 이하의 음성만 올릴 수 있어요.`, true); ready(f, Math.max(1, Math.round(s))); } catch { toast('이 파일은 열 수 없어요. mp3, m4a, wav 파일로 다시 시도해 주세요.', true); } finally { c.close(); }
    };
    i.click();
  }
  const click = (e) => {
    const a = e.target.closest('[data-r]')?.dataset.r;
    if (a === 'q') { const b = e.target.closest('.q'); b.textContent = QUESTIONS[(QUESTIONS.indexOf(b.textContent) + 1) % QUESTIONS.length]; }
    if (a === 'start') begin();
    if (a === 'file') pickFile();
    if (a === 'pause') { rec.pause(); msg.textContent = '잠시 멈췄어요.'; ui('paused'); }
    if (a === 'resume') { rec.resume(); msg.textContent = '듣고 있어요.'; ui('recording'); }
    if (a === 'stop') rec.stop();
    if (a === 'redo') { R = { blob: null, sec: 0 }; levels = []; paint(); time.textContent = '0:00'; if (form.elements.transcript) form.elements.transcript.value = ''; begin().then(() => { if (!rec || rec.state === 'inactive') ui('idle'); }); }
  };
  el.addEventListener('click', click);
  const guard = (e) => { if (R?.blob || (rec && rec.state !== 'inactive')) e.preventDefault(); };
  addEventListener('beforeunload', guard);
  ui('idle'); paint();
  return () => { dead = true; el.removeEventListener('click', click); removeEventListener('beforeunload', guard); if (rec && rec.state !== 'inactive') rec.stop(); release(); if (url) URL.revokeObjectURL(url); R = null; };
}
forms.voice = async (v, f) => {
  if (!R?.blob) throw new Error('먼저 녹음하거나 음성 파일을 골라 주세요.');
  const d = new FormData(), b = $('[data-send]', f);
  d.append('file', R.blob, 'voice');
  for (const [k, x] of Object.entries({ kind: f.dataset.kind, plan_id: f.dataset.plan, duration: R.sec, title: v.title, transcript: v.transcript || '', visibility: v.visibility, challenge_id: v.challenge_id || '', spoiler: v.spoiler ? '1' : '0', share_transcript: v.share_transcript ? '1' : '0' })) d.append(k, x);
  b.textContent = '올리는 중…';
  try { const r = await api('/voices', { method: 'POST', body: d }); R.blob = null; toast(r.message); go(`/voice/${r.id}`); } catch (e) { b.textContent = '다시 저장하기'; throw e; }
};

// ── 생각 보관함 ─────────────────────────────────────────
page('/archive', async (p, q) => {
  const [d, f] = await Promise.all([api('/voices' + qs({ tab: 'mine', ...q })), api('/voices/facets')]);
  const on = q.q || q.book || q.keyword || q.from || q.to;
  return h`${head('생각 보관함', '내가 남긴 목소리를 낱말로 다시 찾아보세요.', h`<a class="btn" href="/saved">${icon('save')}저장한 생각</a><a class="btn main" href="/record">${icon('mic')}녹음</a>`)}
    <div class="stack"><form class="card stack s" data-form="archive" role="search"><div class="row nw"><input type="search" name="q" value="${q.q || ''}" placeholder="예: 자유, 성장, 인공지능" aria-label="내 생각 검색"><button class="btn main">${icon('search')}검색</button></div>
      <div class="two"><select name="book" aria-label="책으로 거르기"><option value="">모든 책</option>${f.books.map((b) => h`<option value="${b.id}" ${String(b.id) === q.book && h`selected`}>${b.title}</option>`)}</select><input type="date" name="from" value="${q.from || ''}" aria-label="시작 날짜"><input type="date" name="to" value="${q.to || ''}" aria-label="끝 날짜"></div>
      ${f.keywords.length ? h`<div class="row" style="gap:6px">${f.keywords.slice(0, 12).map((k) => h`<a class="tag" ${k.word === q.keyword && h`style="background:var(--green);color:#fff"`} href="/archive?keyword=${encodeURIComponent(k.word)}">#${k.word}</a>`)}</div>` : ''}</form>
    <div class="row between"><p class="sub">${on ? `찾은 생각소리 ${d.total}개` : `모두 ${d.total}개`}${q.keyword ? ` · #${q.keyword}` : ''}</p>${on ? h`<a href="/archive">조건 지우기</a>` : ''}</div>
    ${d.items.length ? h`<div class="grid2">${d.items.map((v) => voiceCard(v))}</div>${more(d, q, '/archive')}` : on ? empty('조건에 맞는 생각소리가 없어요', '다른 낱말이나 더 넓은 기간으로 찾아보세요.') : empty('아직 남긴 생각소리가 없어요', '오늘 읽은 내용을 30초만 이야기해 보세요.', h`<a class="btn main" href="/record">첫 녹음 하기</a>`)}</div>`;
});
export const more = (d, q, path) => { const o = Number(q.offset) || 0; return d.total > 20 ? h`<div class="row" style="justify-content:center">${o > 0 ? h`<a class="btn" href="${path + qs({ ...q, offset: Math.max(0, o - 20) })}">이전</a>` : ''}<span class="num sub">${o + 1}~${Math.min(d.total, o + 20)} / ${d.total}</span>${o + 20 < d.total ? h`<a class="btn" href="${path + qs({ ...q, offset: o + 20 })}">다음</a>` : ''}</div>` : ''; };
forms.archive = (v) => go('/archive' + qs(v));

page('/voice/:id', async ({ id }) => {
  const d = await api('/voices/' + id), v = d.voice;
  const busy = v.mine && ['pending', 'processing'].includes(v.ai_status);
  const card = voiceCard(v);
  const help = { need_text: '음성은 안전하게 저장됐어요. 아래에 말한 내용을 적으면 핵심과 키워드를 정리해 드려요.', failed: '음성은 안전하게 저장됐고 미션 제출도 인정돼요. 잠시 뒤 다시 정리해 보세요.', quota: '이번 달 추가 분석 시간을 모두 사용했어요. 하루 한 번의 미션 음성은 계속 정리돼요.', pending: '핵심 생각과 키워드를 정리하고 있어요.', processing: '핵심 생각과 키워드를 정리하고 있어요.' }[v.mine && v.ai_status];
  return [h`<h1 class="skip">${v.title}</h1><div class="cols"><div class="stack">${card}${help && h`<p class="note">${help}</p>`}
    ${v.hidden && h`<p class="note bad">운영자가 이 생각소리를 숨겼어요. 사유: ${v.hidden_reason} <a href="/support?type=appeal">이의 신청</a></p>`}
    ${v.mine ? h`<form class="card stack" data-form="editVoice" data-id="${v.id}"><h2>내용 다듬기</h2><label class="f">제목<input name="title" value="${v.title}" maxlength="80" required></label><label class="f">핵심 생각<textarea name="summary" maxlength="1000">${v.summary}</textarea><small>${v.summary ? aiLabel(v) : '아직 정리한 내용이 없어요.'}</small></label><label class="f">키워드<input name="keywords" value="${v.keywords.join(', ')}"><small>쉼표로 나눠 최대 10개</small></label><label class="f">실행해 볼 일<input name="idea" value="${v.idea}" maxlength="300"></label>
        <label class="f">내가 말한 내용 (원문)<textarea name="transcript" style="min-height:170px" maxlength="20000">${v.transcript}</textarea><small>${{ browser: '브라우저 받아쓰기', server: 'AI 음성 변환', manual: '직접 입력' }[v.transcript_source] || '아직 글이 없어요'}</small></label>
        <div class="row"><button class="btn main">저장</button><button type="button" class="btn" data-act="analyze" data-id="${v.id}">저장하고 다시 정리</button></div></form>`
      : v.transcript ? h`<section class="card stack s"><h2>말한 내용</h2><p class="said">${v.transcript}</p></section>` : ''}
    ${v.visibility !== 'private' ? h`<section class="card" id="comments"><h2>댓글 ${d.comments.length}</h2><ul class="list">${d.comments.map((c) => h`<li class="row nw" style="align-items:flex-start">${avatar(c, 's')}<div class="grow"><b>${c.nickname}</b> <span class="small sub">${dt(c.created_at)}</span><p>${c.body}</p></div>${c.user_id === state.me.id || v.mine ? h`<button class="act" data-act="delComment" data-id="${c.id}">삭제</button>` : ''}${c.user_id !== state.me.id ? h`<button class="act" data-act="reportComment" data-id="${c.id}">신고</button>` : ''}</li>`)}</ul>
      <form class="row nw" data-form="comment" data-id="${v.id}"><input name="body" maxlength="300" required placeholder="응원이나 떠오른 생각을 남겨 주세요" aria-label="댓글"><button class="btn main">남기기</button></form></section>` : ''}</div>
    <div class="stack">${v.saved ? h`<form class="card stack s" data-form="memo" data-id="${v.id}"><h2>나만의 메모</h2><p class="hint">저장한 생각의 모음과 메모는 나만 볼 수 있어요.</p><button class="btn">메모 쓰기</button></form>` : ''}${d.similar.length ? h`<section><h2 style="margin-bottom:12px">‘${v.keywords[0]}’에 대한 ${v.mine ? '나의 다른 생각' : '다른 목소리'}</h2><div class="stack">${d.similar.map((x) => voiceCard(x))}</div></section>` : ''}${!v.mine && v.book_id ? h`<a class="btn wide" href="/book/${v.book_id}">이 책의 생각소리 모두 듣기</a>` : ''}</div></div>`,
  () => { if (!busy) return; const t = setTimeout(async () => { const f = document.activeElement?.closest('form'); if (!f) refresh(); }, 2500); return () => clearTimeout(t); }];
});
const voiceForm = (v) => ({ title: v.title, summary: v.summary, idea: v.idea, transcript: v.transcript, keywords: v.keywords.split(',').map((x) => x.trim()).filter(Boolean) });
forms.editVoice = async (v, f) => { await patch(`/voices/${f.dataset.id}`, voiceForm(v)); toast('저장했어요.'); refresh(); };
actions.analyze = async (el) => { const f = el.closest('form'), o = Object.fromEntries(new FormData(f)); await patch(`/voices/${el.dataset.id}`, voiceForm(o)); await post(`/voices/${el.dataset.id}/analyze`); toast('다시 정리하고 있어요.'); refresh(); };
forms.comment = async (v, f) => { await post(`/voices/${f.dataset.id}/comments`, v); refresh(); };
actions.delComment = async (el) => { await api('/comments/' + el.dataset.id, { method: 'DELETE' }); refresh(); };
forms.memo = async (v, f) => memoDialog(Number(f.dataset.id));
async function memoDialog(id) {
  const all = await api('/saves'), s = all.find((x) => x.id === id) || {};
  if (await ask({ title: '모음과 메모', ok: '저장', body: h`<label class="f">모음 이름<input name="collection" value="${s.collection}" list="cols" maxlength="20" required><datalist id="cols">${[...new Set(all.map((x) => x.collection))].map((c) => h`<option>${c}</option>`)}</datalist></label><label class="f">비교하며 든 생각<textarea name="memo" maxlength="1000">${s.memo}</textarea></label>`, onSubmit: (v) => putJ(`/voices/${id}/save`, { on: true, ...v }) })) { toast('저장했어요.'); refresh(); }
}
actions.memo = (el) => memoDialog(Number(el.dataset.id));

page('/saved', async (p, q) => {
  const all = await api('/saves'), cols = [...new Set(all.map((v) => v.collection))], cur = q.c || cols[0], rows = all.filter((v) => v.collection === cur);
  list = rows;
  return h`${head('저장한 생각', '여러 독자의 목소리를 이어 듣고 관점을 비교해 보세요.', rows.length ? h`<button class="btn main" data-act="playAll">${icon('play')}이어 듣기</button>` : '')}${cols.length ? tabs(cur, cols.map((c) => [c, `${c} ${all.filter((v) => v.collection === c).length}`, '/saved?c=' + encodeURIComponent(c)])) : ''}
    ${rows.length ? h`<div class="grid2">${rows.map((v) => h`<div class="stack s">${voiceCard(v)}<div class="note"><b>내 메모</b><p style="white-space:pre-wrap">${v.memo || h`<span class="sub">아직 메모가 없어요.</span>`}</p><button class="link" data-act="memo" data-id="${v.id}">메모와 모음 수정</button></div></div>`)}</div>` : empty('저장한 생각소리가 없어요', '마음에 드는 목소리의 저장 버튼을 눌러 모아 보세요.', h`<a class="btn" href="/explore">회원 생각 탐색</a>`)}`;
});

// ── 월간 리포트 ─────────────────────────────────────────
page('/report', async (p, q) => {
  const month = q.month || state.me.today.slice(0, 7), r = await api('/report?month=' + month), n = r.now, o = r.prev;
  const diff = (a, b, u) => (b == null || a == null ? '비교할 지난달 기록 없음' : `지난달보다 ${a - b >= 0 ? '+' : '−'}${Math.round(Math.abs(a - b) * 10) / 10}${u}`);
  const max = Math.max(1, ...r.daily.map((d) => d.read_pages)), top = r.keywords[0]?.n || 1, plus = state.me.plan !== 'FREE';
  let sum = 0; const line = r.daily.filter((d) => d.settled).map((d) => ({ d: d.date, v: (sum += d.points) }));
  const lo = Math.min(0, ...line.map((x) => x.v)), hi = Math.max(1, ...line.map((x) => x.v)), X = (i) => (line.length > 1 ? (i / (line.length - 1)) * 600 : 300), Y = (v) => 140 - ((v - lo) / (hi - lo)) * 130;
  const ai = r.ai;
  return h`${head('월간 리포트', '내 기록만으로 만든 한 달의 돌아보기예요.', h`<a class="icon" href="/report?month=${addMonth(month, -1)}" aria-label="이전 달">${icon('left')}</a><b>${month.replace('-', '년 ')}월</b><a class="icon" href="/report?month=${addMonth(month, 1)}" aria-label="다음 달">${icon('right')}</a>`)}
    <div class="stack"><section class="card"><dl class="stats" style="margin:0"><div><dt>읽은 분량</dt><dd class="num">${n.pages}<small>쪽</small></dd><p class="small sub">${diff(n.pages, o.days ? o.pages : null, '쪽')}</p></div><div><dt>독서 목표 달성률</dt><dd class="num">${pct(n.read_rate)}</dd><p class="small sub">${n.read_days}/${n.days}일</p></div><div><dt>생각소리 제출률</dt><dd class="num">${pct(n.voice_rate)}</dd><p class="small sub">${n.voice_days}/${n.days}일</p></div><div><dt>두 미션 모두</dt><dd class="num">${pct(n.both_rate)}</dd><p class="small sub">${diff(n.both_rate, o.both_rate, '%p')}</p></div><div><dt>완독</dt><dd class="num">${n.finished}<small>권</small></dd></div><div><dt>최장 연속 실천</dt><dd class="num">${r.streak.best}<small>일</small></dd></div></dl></section>
    ${r.daily.length ? h`<div class="charts"><section class="card"><h2>하루에 읽은 쪽수</h2><p class="small sub">가장 많이 읽은 날 ${max}쪽</p><div class="bars" role="img" aria-label="일별 독서량 막대그래프">${r.daily.map((d) => h`<span style="height:${(d.read_pages / max) * 100}%" title="${ymd(d.date)} ${d.read_pages}쪽"></span>`)}</div><div class="row between small sub"><span>${ymd(r.daily[0].date)}</span><span>${ymd(r.daily.at(-1).date)}</span></div></section>
      <section class="card"><h2>미션 점수 흐름</h2>${line.length ? h`<p class="small sub">확정된 점수 합계 ${sum}P</p><svg viewBox="-4 0 608 150" style="width:100%;height:150px" preserveAspectRatio="none" role="img" aria-label="누적 미션 점수 ${sum}P"><line x1="0" x2="600" y1="${Y(0)}" y2="${Y(0)}" stroke="#D2C9B6" stroke-dasharray="4 5" vector-effect="non-scaling-stroke"/><polyline fill="none" stroke="#1F4D40" stroke-width="3" vector-effect="non-scaling-stroke" points="${line.map((x, i) => `${X(i)},${Y(x.v)}`).join(' ')}"/></svg><div class="row between small sub"><span>${ymd(line[0].d)}</span><span>${ymd(line.at(-1).d)}</span></div>` : h`<p class="sub">첫 미션이 마감되면 점수 흐름을 볼 수 있어요.</p>`}</section></div>` : ''}
    <section class="card"><h2>이달의 낱말</h2>${r.keywords.length ? h`<div class="cloud" style="margin-top:10px">${r.keywords.map((k) => h`<a href="/archive?keyword=${encodeURIComponent(k.word)}" style="font-size:${0.95 + (k.n / top) * 1.1}rem" title="${k.n}번">${k.word}</a>`)}</div>` : h`<p class="sub">생각소리를 남기면 자주 말한 낱말이 모여요.</p>`}</section>
    <section class="card stack s"><div class="sec"><h2>심층 회고</h2>${plus ? h`<button class="btn s" data-act="aiReport" data-month="${month}">${ai ? '다시 만들기' : '회고 만들기'}</button>` : ''}</div>${!plus ? h`<p class="sub">한 달의 생각소리를 모아 핵심 생각과 실행 아이디어를 정리하는 기능이에요. PLUS와 CLUB 회원에게 제공돼요. <a href="/plans">등급별 혜택 보기</a></p>`
      : ai ? h`<p class="small sub">${ai.source === 'claude' ? 'AI가 내 기록만으로 정리한 내용' : '자동으로 모은 핵심 문장'} · ${dt(ai.created_at)}</p>${ai.line && h`<p class="strong" style="font-size:1.15rem"><mark>${ai.line}</mark></p>`}<ul style="margin:0;padding-left:20px">${ai.core.map((x) => h`<li>${x}</li>`)}</ul>${ai.ideas.length ? h`<h3>다음 달에 해 볼 일</h3><ul style="margin:0;padding-left:20px">${ai.ideas.map((x) => h`<li>${x}</li>`)}</ul>` : ''}` : h`<p class="sub">생각소리가 3개 이상 모이면 만들 수 있어요.</p>`}</section></div>`;
});
actions.aiReport = async (el) => { toast('한 달의 기록을 읽고 있어요. 1분쯤 걸릴 수 있어요.'); await post('/report/ai', { month: el.dataset.month }); refresh(); };
page('/points', async (p, q) => {
  const o = Number(q.offset) || 0, d = await api('/points?offset=' + o), P = d.policy;
  return h`${head('포인트', '', h`<b style="font-size:1.6rem" class="num">${d.balance}P</b>`)}<div class="cols"><section class="card">${d.items.length ? h`<ul class="list">${d.items.map((x) => h`<li class="row nw between"><div><b>${x.reason}</b><div class="small sub">${x.mission_date ? `${ymd(x.mission_date)} 미션 · ` : ''}${dt(x.created_at)}</div></div><div style="text-align:right" class="num"><b class="${x.amount < 0 ? 'neg' : 'pos'}">${pt(x.amount)}</b><div class="small sub">잔액 ${x.balance}P</div></div></li>`)}</ul><div class="row">${o ? h`<a class="btn s" href="/points?offset=${Math.max(0, o - 50)}">최근 내역</a>` : ''}${d.items.length === 50 ? h`<a class="btn s" href="/points?offset=${o + 50}">이전 내역</a>` : ''}</div>` : empty('아직 포인트 내역이 없어요', '첫 미션이 마감되면 여기에 기록돼요.')}</section>
    <section class="card stack s"><h2>포인트 기준</h2><dl class="adminstat" style="grid-template-columns:1fr"><div><dt>독서 목표 완료 / 미완료</dt><dd>${pt(P.read_ok)} / ${pt(P.read_fail)}</dd></div><div><dt>생각소리 제출 / 미제출</dt><dd>${pt(P.voice_ok)} / ${pt(P.voice_fail)}</dd></div><div><dt>월~일 모두 달성</dt><dd>${pt(P.week)}</dd></div><div><dt>한 권 완독</dt><dd>${pt(P.finish)}</dd></div><div><dt>완독 종합 서평</dt><dd>${pt(P.review)}</dd></div></dl><p class="hint">생각의 내용이나 수준은 평가하지 않아요. 표시 잔액은 0P 아래로 내려가지 않고, 랭킹은 매일의 미션 점수만으로 계산해요.</p></section></div>`;
});
