import { $, h, icon, logo, state, api, loadMe, match, nav, go, actions, forms, toast, values, post } from './core.js';
import { stopPlayer } from './ui.js';
import './pages-start.js';
import './pages-read.js';
import './pages-social.js';
import './pages-me.js';
import './pages-admin.js';

// 표지 이미지를 불러오지 못하면 책 제목이 적힌 기본 표지로 바꿉니다.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG' || !img.parentElement?.classList.contains('cover')) return;
  const s = document.createElement('span');
  s.textContent = img.alt.replace(/ 표지$/, '');
  img.replaceWith(s);
}, true);

const MENU = [
  ['/', 'home', '내 대시보드'], ['/books', 'search', '도서 검색'], ['/library', 'book', '내 서재'], ['/calendar', 'cal', '독서 달력'], ['/record', 'mic', '생각소리 녹음'], ['/archive', 'box', '생각 보관함'], ['/report', 'chart', '월간 리포트'], null,
  ['/feed', 'people', '커뮤니티'], ['/explore', 'talk', '회원 생각 탐색'], ['/ranking', 'cup', '랭킹'], ['/challenges', 'flag', '챌린지'], null,
  ['/notifications', 'bell', '새소식'], ['/me', 'user', '마이페이지'],
];
const BOTTOM = [['/', 'home', '홈'], ['/library', 'book', '서재'], ['/record', 'mic', '녹음', 'mid'], ['/feed', 'people', '커뮤니티'], ['/me', 'user', '마이']];
const isOn = (p) => (p === '/' ? location.pathname === '/' : location.pathname.startsWith(p));
const badge = () => (state.me.unread ? h`<span class="count" aria-label="읽지 않은 새소식 ${state.me.unread}건">${state.me.unread > 99 ? '99+' : state.me.unread}</span>` : '');

function shell(content) {
  const link = ([p, i, t]) => h`<a href="${p}" class="${isOn(p) && 'on'}" ${isOn(p) ? h`aria-current="page"` : ''}>${icon(i)}${t}${p === '/notifications' && badge()}</a>`;
  return h`<div class="shell"><aside class="side"><a class="brand" href="/">${logo}생각소리</a><nav aria-label="주 메뉴">${MENU.map((m) => (m ? link(m) : h`<hr>`))}${state.me.admin && h`<hr>${link(['/admin', 'gear', '관리자 센터'])}`}</nav></aside>
    <div><div class="top"><a class="brand" href="/">${logo}생각소리</a><div class="row" style="gap:0"><a class="icon" href="/explore" aria-label="회원 생각 탐색">${icon('search')}</a><a class="icon" href="/notifications" aria-label="새소식">${icon('bell')}${badge()}</a></div></div>
    <main id="main" tabindex="-1">${content}${state.config.yes24 && h`<p class="credit">도서 정보 제공: <a href="https://www.yes24.com" target="_blank" rel="noopener">예스24</a></p>`}</main></div>
    <nav class="bottom" aria-label="빠른 메뉴">${BOTTOM.map(([p, i, t, c]) => h`<a href="${p}" class="${c} ${isOn(p) && 'on'}">${icon(i)}${t}</a>`)}</nav></div>`;
}

let token = 0, cleanup;
nav.render = async (moved) => {
  const my = ++token, app = $('#app');
  const r = match(location.pathname);
  if (moved && $('#dialog').open) $('#dialog').close();
  let out, mount;
  try {
    if (!state.config) state.config = await api('/config');
    if (!r?.open || r.meOptional) { try { await loadMe(); } catch (e) { if (e.status !== 401) throw e; state.me = null; if (!r?.open) return go('/login' + (location.pathname === '/' ? '' : '?next=' + encodeURIComponent(location.pathname + location.search)), true); } }
    if (r?.meOptional && state.me) return go('/', true);
    if (!r) throw new Error('찾을 수 없는 화면이에요.');
    const res = await r.fn(r.params, Object.fromEntries(new URLSearchParams(location.search)));
    if (Array.isArray(res)) [out, mount] = res; else out = res;
  } catch (e) {
    out = h`<div class="empty" role="alert"><b>화면을 불러오지 못했어요</b><p>${e.message}</p><button class="btn main" data-act="reload">다시 시도</button></div>`;
  }
  if (my !== token) return;
  cleanup?.(); cleanup = null;
  const y = scrollY;
  app.innerHTML = r?.open || !state.me ? String(out) : String(shell(out));
  document.title = (($('h1')?.textContent || '') + ' · 생각소리').replace(/^ · /, '');
  cleanup = mount?.($('#main') || app);
  if (moved) {
    const t = location.hash && document.getElementById(location.hash.slice(1));
    if (t) t.scrollIntoView(); else scrollTo(0, 0);
    $('#main')?.focus({ preventScroll: true });
  } else scrollTo(0, y);
};
actions.reload = () => nav.render(false);
actions.logout = async () => { await post('/auth/logout'); stopPlayer(); state.me = null; go('/login'); };

document.addEventListener('click', async (e) => {
  const a = e.target.closest('a[href]');
  if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.button && a.origin === location.origin && !a.hasAttribute('download') && !a.target && !/^\/(auth|api)\//.test(a.pathname)) {
    e.preventDefault();
    return go(a.pathname + a.search + a.hash);
  }
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  b.disabled = true;
  // close 이벤트는 늦게 오므로, 다 닫힌 뒤에 다음 창을 열어야 새 창이 지워지지 않습니다.
  const d = $('#dialog');
  if ('close' in b.dataset && d.open) await new Promise((r) => { d.addEventListener('close', r, { once: true }); d.close(); });
  try { await actions[b.dataset.act](b); } catch (x) { toast(x.message, true); } finally { b.disabled = false; }
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  const b = f.querySelector('button:not([type=button])');
  if (b?.disabled) return;
  if (b) b.disabled = true;
  try { await forms[f.dataset.form](values(f), f); } catch (x) { toast(x.message, true); } finally { if (b) b.disabled = false; }
});
document.addEventListener('change', (e) => { const f = e.target.closest('form[data-auto]'); if (f) f.requestSubmit(); });
addEventListener('popstate', () => nav.render(true));
// 자정이 지나거나 오래 비운 뒤 돌아오면 새 미션을 불러옵니다.
let seen = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { seen = Date.now(); return; }
  if (Date.now() - seen > 600000 && ['/', '/calendar', '/feed', '/notifications'].includes(location.pathname) && !$('#dialog').open) nav.render(false);
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
nav.render(true);
