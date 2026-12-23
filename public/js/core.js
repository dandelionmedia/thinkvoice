class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Safe(s);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const put = (v) => (v == null || v === false || v === true ? '' : Array.isArray(v) ? v.map(put).join('') : v instanceof Safe ? v.s : esc(v));
/** 값을 자동으로 이스케이프하는 템플릿 */
export const h = (s, ...v) => new Safe(s.reduce((a, x, i) => a + put(v[i - 1]) + x));
export const $ = (q, el = document) => el.querySelector(q);

export const state = { me: null, config: null };

export async function api(url, { method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch('/api' + url, { method, headers: body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
  } catch { throw Object.assign(new Error('인터넷 연결을 확인한 뒤 다시 시도해 주세요. 저장되지 않았을 수 있어요.'), { offline: true }); }
  const d = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text();
  if (!r.ok) {
    if (r.status === 401 && state.me) { state.me = null; go('/login', true); }
    throw Object.assign(new Error(d.error || '요청을 처리하지 못했어요.'), { status: r.status, code: d.code });
  }
  return d;
}
export const post = (u, body = {}) => api(u, { method: 'POST', body });
export const putJ = (u, body = {}) => api(u, { method: 'PUT', body });
export const patch = (u, body) => api(u, { method: 'PATCH', body });
export const del = (u) => api(u, { method: 'DELETE' });
export const loadMe = async () => (state.me = await api('/me'));

export function toast(msg, bad) {
  const d = document.createElement('div');
  d.textContent = msg; if (bad) d.className = 'bad';
  $('#toast').append(d);
  setTimeout(() => d.remove(), bad ? 6500 : 4200);
}

/** 대화상자. 제출하면 FormData 객체, 닫으면 null */
export function ask({ title, body = '', ok = '확인', danger, cancel = '취소', onSubmit }) {
  const d = $('#dialog');
  d.innerHTML = h`<form class="stack" method="dialog"><h2 id="dialog-title">${title}</h2>${body}<p class="note bad" data-err hidden role="alert"></p>
    <div class="row" style="justify-content:flex-end">${cancel && h`<button type="button" class="btn" data-x>${cancel}</button>`}<button class="btn ${danger ? 'danger' : 'main'}">${ok}</button></div></form>`;
  return new Promise((resolve) => {
    let out = null;
    const f = $('form', d);
    if (cancel) $('[data-x]', d).onclick = () => d.close();
    d.onclose = () => { d.innerHTML = ''; resolve(out); };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const v = values(f), b = $('button:not([type])', f), er = $('[data-err]', f);
      b.disabled = true; er.hidden = true;
      try { if (onSubmit) await onSubmit(v); out = v; d.close(); } catch (x) { er.textContent = x.message; er.hidden = false; b.disabled = false; }
    };
    d.showModal();
  });
}
export function values(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') { if (el.dataset.list) (o[el.name] ||= []).push(...(el.checked ? [el.value] : [])); else o[el.name] = el.checked; } else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; } else o[el.name] = el.value;
  }
  return o;
}

// 라우터
const pages = [];
export const page = (path, fn, opt = {}) => pages.push({ re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>\\d+)') + '$'), fn, ...opt });
export const match = (p) => { for (const r of pages) { const m = r.re.exec(p); if (m) return { ...r, params: m.groups || {} }; } };
export const nav = { render: null };
export function go(url, replace) { history[replace ? 'replaceState' : 'pushState']({}, '', url); return nav.render(true); }
export const refresh = () => nav.render(false);

export const actions = {};
export const forms = {};

export const pad = (n) => String(n).padStart(2, '0');
export const mmss = (s) => `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}`;
export const ymd = (d) => { const [, m, x] = d.split('-').map(Number); return `${m}월 ${x}일`; };
export const dow = (d) => '일월화수목금토'[new Date(d + 'T00:00:00Z').getUTCDay()];
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export const monthEnd = (d) => { const [y, m] = d.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
export const addMonth = (m, n) => { const [y, x] = m.split('-').map(Number); return new Date(Date.UTC(y, x - 1 + n, 1)).toISOString().slice(0, 7); };
export const when = (iso) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return '방금'; if (s < 3600) return `${Math.floor(s / 60)}분 전`; if (s < 86400) return `${Math.floor(s / 3600)}시간 전`; if (s < 604800) return `${Math.floor(s / 86400)}일 전`;
  return new Date(iso).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });
};
export const dt = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' }) : '-');
export const pt = (n) => `${n > 0 ? '+' : ''}${n}P`;
export const pct = (v) => (v == null ? '데이터 없음' : `${v}%`);
export const qs = (o) => { const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '')); return p.size ? '?' + p : ''; };

const I = {
  home: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19a2 2 0 0 0 2 2h13', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3', box: 'M4 8h16v12H4zM3 4h18v4H3zM10 12h4', people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.500 20a6.500 6.500 0 0 1 13 0M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500a6.500 6.500 0 0 1 3.500 5.500',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4', cup: 'M7 4h10v6a5 5 0 0 1-10 0zM7 6H4c0 3 1 5 3 5M17 6h3c0 3-1 5-3 5M12 15v5M8 20h8', flag: 'M5 21V4h13l-3 4 3 4H5', chart: 'M4 20h16M7 16v-5M12 16V6M17 16v-8',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0', bell: 'M6 17V11a6 6 0 0 1 12 0v6l2 1H4zM10 21h4', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', heart: 'M12 20S4 15 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z',
  talk: 'M4 5h16v11H10l-5 4v-4H4z', save: 'M6 4h12v17l-6-4-6 4z', more: 'M5 12h.01M12 12h.01M19 12h.01', check: 'M5 12l5 5 9-10', x: 'M6 6l12 12M18 6L6 18', play: 'M7 4l13 8-13 8z', pause: 'M7 4h4v16H7zM13 4h4v16h-4z',
  stop: 'M6 6h12v12H6z', next: 'M5 4l10 8-10 8zM18 4v16', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', down: 'M12 4v11M7 11l5 5 5-5M4 20h16', point: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM10 16V8h3a2.500 2.500 0 0 1 0 5h-3',
};
export const icon = (n) => raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>`);
export const logo = raw('<svg viewBox="0 0 32 32" aria-hidden="true" fill="#FFE066"><rect x="2" y="12" width="4" height="8" rx="2"/><rect x="8" y="7" width="4" height="18" rx="2"/><rect x="14" y="3" width="4" height="26" rx="2"/><rect x="20" y="9" width="4" height="14" rx="2"/><rect x="26" y="13" width="4" height="6" rx="2"/></svg>');
