import { h, icon, mmss, when, ymd, $, actions, api, ask, post, putJ, toast, refresh, go, addDays, monthEnd, patch, del } from './core.js';

const COLORS = ['#1D5C4D', '#7A3E1D', '#2F4A8A', '#6B2F5B', '#3D5A1E', '#8A2F2A', '#0E5A70'];
export const cover = (b, size = '', href) => {
  const t = b.book_title || b.title || '';
  const c = COLORS[[...t].reduce((a, x) => a + x.charCodeAt(0), 0) % COLORS.length];
  const inner = b.cover ? h`<img src="${b.cover}" alt="${t} 표지" loading="lazy" referrerpolicy="no-referrer">` : h`<span>${t}</span>`;
  return href ? h`<a class="cover ${size}" style="--c:${c}" href="${href}">${inner}</a>` : h`<div class="cover ${size}" style="--c:${c}">${inner}</div>`;
};
export const avatar = (u, size = '', link = true) => {
  const id = u.user_id || u.id;
  return link ? h`<a class="avatar ${size}" style="background:${u.avatar}" href="/u/${id}" aria-label="${u.nickname} 프로필">${[...u.nickname][0]}</a>` : h`<span class="avatar ${size}" style="background:${u.avatar}" aria-hidden="true">${[...u.nickname][0]}</span>`;
};
export const empty = (title, text, btn) => h`<div class="empty"><b>${title}</b>${text && h`<p>${text}</p>`}${btn}</div>`;
export const head = (title, sub, right) => h`<header class="head"><div><h1>${title}</h1>${sub && h`<p>${sub}</p>`}</div>${right && h`<div class="row">${right}</div>`}</header>`;
export const tabs = (cur, list) => h`<nav class="tabs" aria-label="보기 전환">${list.map(([k, name, href]) => h`<a href="${href}" class="${k === cur && 'on'}" ${k === cur ? h`aria-current="page"` : ''}>${name}</a>`)}</nav>`;
export const VIS = { private: '나만 보기', challenge: '챌린지 회원', public: '전체 공개' };
export const followBtn = (u) => h`<button class="btn s ${!u.following && 'main'}" data-act="follow" data-id="${u.user_id || u.id}" data-on="${u.following ? 0 : 1}">${u.following ? '팔로잉' : '팔로우'}</button>`;

/** 이번 달의 파형: 하루가 막대 하나 */
export function wave({ days, month, today }) {
  const by = Object.fromEntries(days.map((d) => [d.date, d]));
  const max = Math.max(1, ...days.map((d) => Math.max(d.read_pages || 0, d.goal || 0)));
  const out = [];
  for (let d = month + '-01'; d <= monthEnd(month + '-01'); d = addDays(d, 1)) {
    const x = by[d], n = x ? (x.future ? x.goal : x.read_pages) : 0;
    const cls = !x || x.future ? '' : x.read_pages && x.voice ? 'full' : x.read_pages ? 'read' : d < today ? 'miss' : '';
    const label = `${ymd(d)} ${!x ? '계획 없음' : x.future ? `예정 ${x.goal}쪽` : `${x.read_pages}쪽${x.voice ? ', 생각소리 제출' : ''}`}`;
    out.push(h`<a href="/calendar?month=${month}&day=${d}" title="${label}" aria-label="${label}" class="${cls} ${d === today && 'now'}"><i style="--h:${n ? Math.round(14 + (n / max) * 86) : 5}%"></i></a>`);
  }
  return h`<div class="wave">${out}</div><div class="legend"><span><i class="a"></i>읽고 말한 날</span><span><i class="b"></i>읽은 날</span><span><i class="c"></i>쉬어 간 날</span><span><i></i>앞으로 읽을 분량</span></div>`;
}

const AI = {
  pending: ['정리 대기 중', 'wait'], processing: ['정리하는 중', 'wait'], failed: ['정리 실패', 'bad'], need_text: ['글 입력 필요', 'wait'], quota: ['이번 달 분석 한도 초과', 'off'],
};
export const aiState = (v) => (v.mine && AI[v.ai_status] ? h`<span class="state ${AI[v.ai_status][1]}">${AI[v.ai_status][0]}</span>` : '');
export const aiLabel = (v) => (v.ai_edited ? '작성자가 다듬은 정리' : v.ai_source === 'claude' ? 'AI가 정리한 내용' : '자동으로 뽑은 핵심 문장');

const known = new Map();
export function voiceCard(v) {
  known.set(v.id, v);
  return h`<article class="card voice">
    <div class="row nw">${v.mine ? '' : avatar(v)}<div class="grow"><div class="clip strong">${v.mine ? '내 생각소리' : h`<a href="/u/${v.user_id}" style="color:inherit;text-decoration:none">${v.nickname}</a>`}</div><div class="small sub">${when(v.created_at)}</div></div>
      ${v.mine ? h`${aiState(v)}<span class="state ${v.hidden ? 'bad' : v.visibility === 'private' ? 'off' : ''}">${v.hidden ? '운영자 숨김' : VIS[v.visibility]}</span>` : ''}${v.spoiler && h`<span class="state wait">스포일러</span>`}</div>
    <div class="row nw"><button class="play" data-act="play" data-id="${v.id}" aria-label="${v.title} 재생">${icon('play')}</button>
      <div class="grow"><h3><a href="/voice/${v.id}">${v.title}</a></h3><div class="small sub">${v.book_title ? h`${v.book_title}${v.page_from ? ` · ${v.page_from}~${v.page_to}쪽` : ''} · ` : ''}<span class="num">${mmss(v.duration)}</span></div></div></div>
    ${v.summary && h`<div class="ai"><small>${aiLabel(v)}</small>${v.summary}</div>`}
    ${v.keywords.length ? h`<div class="row" style="gap:6px">${v.keywords.map((k) => h`<a class="tag" href="${v.mine ? '/archive' : '/explore'}?keyword=${encodeURIComponent(k)}">#${k}</a>`)}</div>` : ''}
    <div class="row between"><div class="row" style="gap:0;margin-left:-10px">
      ${v.visibility !== 'private' || !v.mine ? h`<button class="act ${v.liked && 'on'}" data-act="like" data-id="${v.id}" aria-pressed="${v.liked ? 'true' : 'false'}">${icon('heart')}<span>공감 ${v.likes || ''}</span></button><a class="act" href="/voice/${v.id}#comments">${icon('talk')}댓글 ${v.comments || ''}</a>` : ''}
      <button class="act ${v.saved && 'on'}" data-act="save" data-id="${v.id}" aria-pressed="${v.saved ? 'true' : 'false'}">${icon('save')}<span>${v.saved ? '저장됨' : '저장'}</span></button></div>
      <button class="icon" data-act="voiceMenu" data-id="${v.id}" aria-label="더 보기">${icon('more')}</button></div>
  </article>`;
}

// ── 하단 플레이어 (이어듣기) ─────────────────────────────
const audio = new Audio();
audio.preload = 'metadata';
let queue = [], at = -1, counted;
const cur = () => queue[at];
const len = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : cur()?.duration || 1);
function draw() {
  const el = $('#player'), v = cur();
  el.hidden = !v;
  if (!v) return;
  el.innerHTML = h`<div class="row nw" style="gap:4px"><button class="icon" data-p="toggle" aria-label="재생 또는 멈춤">${icon(audio.paused ? 'play' : 'pause')}</button>
    <div class="grow"><a href="/voice/${v.id}" class="clip strong" style="display:block;color:inherit;text-decoration:none">${v.title}</a><div class="clip small sub">${v.mine ? '나' : v.nickname}${v.book_title ? ' · ' + v.book_title : ''}${queue.length > 1 ? ` · ${at + 1}/${queue.length}` : ''}</div></div>
    <button class="btn s num" data-p="speed" aria-label="재생 속도">${audio.playbackRate}배</button>
    ${at < queue.length - 1 && h`<button class="icon" data-p="next" aria-label="다음 생각소리">${icon('next')}</button>`}<button class="icon" data-p="close" aria-label="플레이어 닫기">${icon('x')}</button></div>
    <div class="row nw small num"><span data-t>0:00</span><input type="range" min="0" max="1000" value="0" aria-label="재생 위치"><span>${mmss(len())}</span></div>`;
  tick();
}
function tick() {
  const r = $('#player input'), t = $('#player [data-t]');
  if (!r) return;
  if (document.activeElement !== r || !r.matches(':active')) r.value = (audio.currentTime / len()) * 1000;
  t.textContent = mmss(audio.currentTime);
}
async function start(i) {
  const v = queue[i];
  if (!v) return;
  if (v.warn && !v.okay) {
    if (!(await ask({ title: '아직 읽지 않은 내용일 수 있어요', body: h`<p>${v.warn}</p>`, ok: '그래도 듣기' }))) return;
    v.okay = true;
  }
  at = i; counted = false;
  const rate = audio.playbackRate;
  audio.src = v.audio;
  audio.playbackRate = rate;
  draw();
  audio.play().catch(() => toast('재생할 수 없어요. 비공개로 바뀌었거나 삭제된 음성일 수 있어요.', true));
}
export const playList = (list) => { queue = [...list]; return start(0); };
audio.ontimeupdate = tick; audio.onplay = audio.onpause = audio.onloadedmetadata = draw;
audio.onplaying = () => { if (!counted) { counted = true; post(`/voices/${cur().id}/play`).catch(() => {}); } };
audio.onended = () => (at < queue.length - 1 ? start(at + 1) : draw());
$('#player').addEventListener('click', (e) => {
  const p = e.target.closest('[data-p]')?.dataset.p;
  if (p === 'toggle') audio.paused ? audio.play() : audio.pause();
  if (p === 'speed') { const s = [1, 1.25, 1.5, 2, 0.75]; audio.playbackRate = s[(s.indexOf(audio.playbackRate) + 1) % s.length]; draw(); }
  if (p === 'next') start(at + 1);
  if (p === 'close') stopPlayer();
});
$('#player').addEventListener('input', (e) => { audio.currentTime = (e.target.value / 1000) * len(); });
export function stopPlayer() { audio.pause(); audio.removeAttribute('src'); audio.load(); queue = []; at = -1; draw(); }
export const pausePlayer = () => audio.pause();

// ── 생각소리 공통 동작 ──────────────────────────────────
const vid = (el) => known.get(Number(el.dataset.id));
actions.play = (el) => (cur()?.id === Number(el.dataset.id) ? (audio.paused ? audio.play() : audio.pause()) : playList([vid(el)]));
actions.like = async (el) => {
  const v = vid(el), r = await putJ(`/voices/${v.id}/like`, { on: !v.liked });
  v.liked = !v.liked; v.likes = r.likes;
  el.classList.toggle('on', v.liked); el.setAttribute('aria-pressed', v.liked); $('span', el).textContent = `공감 ${v.likes || ''}`;
};
actions.save = async (el) => {
  const v = vid(el);
  await putJ(`/voices/${v.id}/save`, { on: !v.saved });
  v.saved = !v.saved;
  el.classList.toggle('on', v.saved); el.setAttribute('aria-pressed', v.saved); $('span', el).textContent = v.saved ? '저장됨' : '저장';
  toast(v.saved ? '저장 목록에 담았어요.' : '저장을 취소했어요.');
};
actions.follow = async (el) => {
  const on = el.dataset.on === '1';
  await putJ(`/users/${el.dataset.id}/follow`, { on });
  toast(on ? '팔로우했어요. 새 소식을 알려 드릴게요.' : '팔로우를 해제했어요.');
  refresh();
};
const menuBtn = (act, id, text, bad) => h`<button type="button" class="btn wide ${bad && 'danger'}" data-act="${act}" data-id="${id}" data-close>${text}</button>`;
actions.voiceMenu = (el) => {
  const v = vid(el);
  ask({
    title: v.title, ok: '닫기', cancel: '', body: h`<div class="stack s">
      ${cur() && cur().id !== v.id ? menuBtn('queue', v.id, '이어듣기에 추가') : ''}
      ${v.mine ? h`${menuBtn('share', v.id, '공개 범위 바꾸기')}<a class="btn wide" href="/voice/${v.id}">내용 수정</a><a class="btn wide" href="${v.audio}" download="${v.title}">음성 파일 내려받기</a>${menuBtn('delVoice', v.id, '삭제', true)}`
        : h`${v.book_id && h`<a class="btn wide" href="/book/${v.book_id}">이 책의 다른 생각 듣기</a>`}${menuBtn('report', v.id, '신고', true)}${menuBtn('block', v.user_id, `${v.nickname} 님 차단`, true)}`}</div>`,
  });
};
actions.queue = (el) => { queue.push(vid(el)); draw(); toast('이어듣기에 추가했어요.'); };
actions.delVoice = async (el) => {
  const v = vid(el);
  if (!(await ask({ title: '이 생각소리를 삭제할까요?', body: h`<p>음성 파일과 원문, 정리한 내용이 모두 지워지고 되돌릴 수 없어요. 이미 받은 미션 점수는 유지돼요.</p>`, ok: '삭제', danger: true, onSubmit: () => del(`/voices/${v.id}`) }))) return;
  if (cur()?.id === v.id) stopPlayer();
  toast('삭제했어요.');
  location.pathname === `/voice/${v.id}` ? go('/archive') : refresh();
};
export const visFields = (v, challenges) => h`<fieldset style="border:0;padding:0;margin:0"><legend class="strong">공개 범위</legend>
  <label class="check"><input type="radio" name="visibility" value="private" ${v.visibility === 'private' && h`checked`}><span>나만 보기<br><small class="sub">나 말고는 아무도 듣거나 찾을 수 없어요.</small></span></label>
  ${challenges.length ? h`<label class="check"><input type="radio" name="visibility" value="challenge" ${v.visibility === 'challenge' && h`checked`}><span class="grow">챌린지 회원<br><select name="challenge_id" aria-label="챌린지 선택">${challenges.map((c) => h`<option value="${c.id}" ${c.id === v.challenge_id && h`selected`}>${c.title}</option>`)}</select></span></label>` : ''}
  <label class="check"><input type="radio" name="visibility" value="public" ${v.visibility === 'public' && h`checked`}><span>전체 회원 공개<br><small class="sub">로그인한 회원이 음성, 정리, 키워드를 듣고 볼 수 있어요.</small></span></label></fieldset>
  <label class="check"><input type="checkbox" name="spoiler" ${v.spoiler && h`checked`}><span>스포일러가 있어요</span></label>
  <label class="check"><input type="checkbox" name="share_transcript" ${v.share_transcript && h`checked`}><span>말한 내용 전체(원문)도 공개하고 검색에 포함하기</span></label>`;
export const myChallenges = async () => (await api('/challenges')).items.filter((c) => c.joined);
actions.share = async (el) => {
  const v = vid(el), cs = await myChallenges();
  const r = await ask({
    title: '공개 범위', ok: '저장', body: h`${visFields(v, cs)}${v.visibility !== 'private' && h`<label class="check"><input type="checkbox" name="reshare"><span>팔로워에게 업데이트로 다시 알리기</span></label>`}<p class="hint">책의 긴 낭독이나 다른 사람의 개인정보, 목소리가 담긴 음성은 공개하지 말아 주세요.</p>`,
    onSubmit: (b) => patch(`/voices/${v.id}`, b),
  });
  if (r) { toast(r.visibility === 'private' ? '나만 볼 수 있게 바꿨어요.' : '공유했어요.'); refresh(); }
};
const REASONS = ['저작물을 길게 낭독했어요', '개인정보나 목소리를 무단으로 공개했어요', '괴롭힘 또는 혐오 표현이에요', '스팸 또는 광고예요', '그 밖의 이유'];
export const reportDialog = async (type, id) => {
  if (await ask({ title: '신고하기', ok: '신고', body: h`<label class="f">신고 사유<select name="reason">${REASONS.map((r) => h`<option>${r}</option>`)}</select></label><label class="f">자세한 내용 (선택)<textarea name="detail" maxlength="500"></textarea></label>`, onSubmit: (b) => post('/reports', { ...b, type, id }) })) toast('신고를 접수했어요. 운영자가 확인할게요.');
};
actions.report = (el) => reportDialog('voice', Number(el.dataset.id));
actions.reportUser = (el) => reportDialog('user', Number(el.dataset.id));
actions.reportComment = (el) => reportDialog('comment', Number(el.dataset.id));
actions.block = async (el) => {
  if (await ask({ title: '이 회원을 차단할까요?', body: h`<p>서로의 생각소리, 댓글, 프로필이 보이지 않고 팔로우도 해제돼요. 마이페이지에서 언제든 해제할 수 있어요.</p>`, ok: '차단', danger: true, onSubmit: () => putJ(`/users/${el.dataset.id}/block`, { on: true }) })) { toast('차단했어요.'); location.pathname.startsWith('/u/') || location.pathname.startsWith('/voice/') ? go('/feed') : refresh(); }
};
