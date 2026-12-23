import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { audioDir, get, all, run, insert, update, val, tx } from './db.js';
import { AppError, asInt, asText, bad, forbidden, json, kstDate, notFound, nowIso, oneOf, rateLimit, isDate, norm } from './util.js';
import * as auth from './auth.js';
import * as M from './missions.js';
import * as V from './voices.js';
import * as S from './social.js';
import * as C from './community.js';
import * as A from './admin.js';
import { searchBooks, pickBook, yes24On } from './books.js';
import { aiMode, aiUsage, monthlyReview } from './ai.js';
import { policy, balance } from './points.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const HEAD = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

const routes = [];
// opt.auth=false: 비회원 허용 / opt.admin: 관리자 권한 이름(true면 관리자 공통)
const on = (method, pattern, fn, opt = {}) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, opt });
const id = (c, k = 'id') => { const n = Number(c.p[k]); if (!Number.isSafeInteger(n) || n < 1) throw notFound(); return n; };
const offset = (c) => Math.max(0, Number(c.q.get('offset')) || 0);
const query = (c) => Object.fromEntries(c.q);

// ── 인증 ───────────────────────────────────────────────
on('GET', '/api/config', () => ({
  providers: Object.fromEntries(Object.keys(auth.PROVIDERS).map((p) => [p, auth.enabled(p)])), email: auth.emailEnabled(), demo: config.demo, yes24: yes24On(), ai: aiMode,
  demo_users: config.demo ? all("SELECT id, nickname, role FROM users WHERE id IN (SELECT user_id FROM auth_accounts WHERE provider='demo') ORDER BY id LIMIT 3") : [],
}), { auth: false });
on('POST', '/api/auth/email', (c) => auth.sendCode(c.b.email, c.ip), { auth: false });
on('POST', '/api/auth/email/verify', (c) => {
  rateLimit('verify:' + c.ip, 200, 600000);
  const ident = auth.verifyCode(c.b.email, c.b.code);
  if (c.b.link) {
    if (!c.user) throw new AppError(401, '로그인이 필요해요.');
    auth.linkAccount(c.user.id, ident);
    if (!c.user.email) update('users', c.user.id, { email: ident.email });
    return { linked: true };
  }
  return entered(c, auth.signIn(ident));
}, { auth: false });
on('POST', '/api/auth/demo', (c) => {
  const uid = config.demo && val("SELECT user_id FROM auth_accounts WHERE provider='demo' AND user_id=?", Number(c.b.id) || 0);
  if (!uid) throw notFound();
  return entered(c, { session: auth.createSession(uid) });
}, { auth: false });
on('POST', '/api/auth/signup', (c) => { c.cookie('tv_session', auth.completeSignup(c.cookies.tv_signup, c.b), 30 * 86400); c.cookie('tv_signup', '', 0); return { ok: true }; }, { auth: false });
on('POST', '/api/auth/logout', (c) => { run('DELETE FROM sessions WHERE token=?', c.session.token); c.cookie('tv_session', '', 0); });
function entered(c, r) {
  if (r.session) { c.cookie('tv_session', r.session, 30 * 86400); return { ok: true }; }
  c.cookie('tv_signup', r.signup, 1800);
  return { signup: true };
}
on('GET', '/auth/:p', (c) => {
  const link = c.q.get('link') === '1';
  if (link && !c.user) throw new AppError(401, '로그인이 필요해요.');
  const r = auth.startOAuth(c.p.p, c.base, link ? c.user.id : null);
  c.cookie('tv_oauth', r.cookie, 900);
  c.redirect(r.url);
}, { auth: false, page: '/login' });
on('GET', '/auth/:p/callback', async (c) => {
  const { ident, linkUser } = await auth.finishOAuth(c.p.p, c.base, c.q, c.cookies.tv_oauth);
  c.cookie('tv_oauth', '', 0);
  if (linkUser) {
    if (c.user?.id !== linkUser) throw bad('로그인 상태가 바뀌었어요. 다시 시도해 주세요.');
    auth.linkAccount(linkUser, ident);
    return c.redirect('/me?linked=1');
  }
  c.redirect(entered(c, auth.signIn(ident)).signup ? '/signup' : '/');
}, { auth: false, page: '/login' });

// ── 내 정보 ─────────────────────────────────────────────
const meView = (u, session) => ({
  id: u.id, nickname: u.nickname, email: u.email, avatar: u.avatar, bio: u.bio, role: u.role, status: u.status, plan: u.plan, settings: S.settingsOf(u), unread: S.unreadCount(u.id),
  can_host: C.canHost(u), admin: A.isAdmin(u) ? { perms: u.role === 'superadmin' ? Object.keys(A.PERMS) : json(u.perms, []), mfa: !config.adminMfa || session.mfa_at > Date.now() - 8 * 3600000 } : null,
});
on('GET', '/api/me', (c) => ({ ...meView(c.user, c.session), today: kstDate(), policy: policy(), ai: aiMode, usage: aiUsage(c.user), accounts: all('SELECT provider, linked_at FROM auth_accounts WHERE user_id=?', c.user.id) }));
on('PATCH', '/api/me', (c) => {
  const r = {};
  if ('nickname' in c.b && c.b.nickname !== c.user.nickname) r.nickname = auth.checkNickname(c.b.nickname, c.user.id);
  if ('bio' in c.b) r.bio = asText(c.b.bio, '소개', 120);
  if ('avatar' in c.b) { if (!/^#[0-9A-Fa-f]{6}$/.test(c.b.avatar)) throw bad('색상을 확인해 주세요.'); r.avatar = c.b.avatar; }
  if (c.b.settings) {
    const s = S.settingsOf(c.user);
    for (const k of Object.keys(S.DEFAULT_SETTINGS)) {
      if (!(k in c.b.settings)) continue;
      if (k === 'remind') { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(c.b.settings.remind)) throw bad('알림 시간을 확인해 주세요.'); s.remind = c.b.settings.remind; } else s[k] = !!c.b.settings[k];
    }
    r.settings = JSON.stringify(s);
  }
  update('users', c.user.id, r);
});
on('DELETE', '/api/me/accounts/:p', (c) => auth.unlinkAccount(c.user.id, c.p.p));
on('POST', '/api/me/withdraw', (c) => {
  if (c.b.confirm !== c.user.nickname) throw bad('확인을 위해 내 닉네임을 정확히 입력해 주세요.');
  if (c.user.role === 'superadmin' && val("SELECT COUNT(*) FROM users WHERE role='superadmin'") < 2) throw bad('마지막 최고 관리자는 탈퇴할 수 없어요. 먼저 다른 회원에게 권한을 넘겨 주세요.');
  const u = c.user.id, files = all('SELECT file FROM voices WHERE user_id=?', u).map((v) => v.file);
  tx(() => {
    for (const t of ['likes', 'saves', 'comments', 'notifications', 'activities']) run(`DELETE FROM ${t} WHERE voice_id IN (SELECT id FROM voices WHERE user_id=?)`, u);
    run('DELETE FROM plan_history WHERE plan_id IN (SELECT id FROM plans WHERE user_id=?)', u);
    for (const t of ['voices', 'plans', 'missions', 'ledger', 'badges', 'wishes', 'likes', 'saves', 'comments', 'notifications', 'activities', 'challenge_members', 'inquiries', 'ai_reports', 'logins', 'sessions', 'auth_accounts', 'blocks']) run(`DELETE FROM ${t} WHERE user_id=?`, u);
    run('DELETE FROM blocks WHERE target=?', u); run('DELETE FROM follows WHERE follower=? OR followee=?', u, u); run('DELETE FROM notifications WHERE actor=?', u);
    update('users', u, { nickname: '탈퇴회원' + u, email: null, bio: '', status: 'withdrawn', role: 'member', perms: '[]', totp: null, settings: '{}' });
  });
  files.forEach((f) => f && fs.rmSync(path.join(audioDir, f), { force: true }));
  c.cookie('tv_session', '', 0);
});
on('GET', '/api/me/export', (c) => {
  const u = c.user.id;
  const strip = ({ file, sha, idx_all, idx_pub, ...v }) => ({ ...v, keywords: json(v.keywords, []) });
  return {
    exported_at: nowIso(), profile: { nickname: c.user.nickname, email: c.user.email, bio: c.user.bio, plan: c.user.plan, created_at: c.user.created_at },
    plans: all('SELECT p.*, b.title, b.author, b.isbn FROM plans p JOIN books b ON b.id=p.book_id WHERE p.user_id=?', u), missions: all('SELECT * FROM missions WHERE user_id=? ORDER BY date', u),
    voices: all('SELECT * FROM voices WHERE user_id=? AND deleted_at IS NULL ORDER BY id', u).map(strip), points: all('SELECT mission_date, type, amount, balance, reason, created_at FROM ledger WHERE user_id=? ORDER BY id', u),
    comments: all('SELECT body, created_at FROM comments WHERE user_id=?', u), saves: all('SELECT voice_id, collection, memo FROM saves WHERE user_id=?', u),
  };
});

// ── 홈·독서 ─────────────────────────────────────────────
on('GET', '/api/home', (c) => {
  const u = c.user.id;
  const p = M.openPlan(u) || get("SELECT * FROM plans WHERE user_id=? AND status='done' ORDER BY finished_at DESC LIMIT 1", u);
  return {
    plan: M.planView(p), summary: C.summary(u), calendar: M.calendar(u, kstDate().slice(0, 7)), recent: V.searchVoices(u, { tab: 'mine', limit: 3 }).items,
    news: S.feed(u, { tab: 'following', limit: 3 }), notices: all('SELECT id, title, body, publish_at FROM notices WHERE deleted=0 AND challenge_id IS NULL AND publish_at<=? ORDER BY publish_at DESC LIMIT 3', nowIso()),
    challenges: C.listChallenges(c.user).filter((x) => x.joined && x.phase !== '종료').slice(0, 3),
  };
});
on('GET', '/api/books/search', (c) => { rateLimit('book:' + c.user.id, 60, 60000); return searchBooks(c.user.id, c.q.get('q')); });
on('POST', '/api/books', async (c) => {
  const b = await pickBook(c.user.id, c.b);
  if (!b) throw notFound('도서를 찾을 수 없어요.');
  return b;
});
on('GET', '/api/books/:id', (c) => {
  const b = get('SELECT * FROM books WHERE id=?', id(c));
  if (!b) throw notFound('도서를 찾을 수 없어요.');
  const mine = b.owner_id === c.user.id || val('SELECT 1 FROM plans WHERE user_id=? AND book_id=?', c.user.id, b.id);
  const voices = V.searchVoices(c.user.id, { tab: 'members', book: b.id });
  if (b.owner_id && !mine && !voices.total) throw notFound('도서를 찾을 수 없어요.');
  const same = V.searchVoices(c.user.id, { tab: 'members', work: b.work_key });
  return { book: b, voices: voices.items, total: voices.total, others: same.items.filter((v) => v.book_id !== b.id), wished: !!val('SELECT 1 FROM wishes WHERE user_id=? AND book_id=?', c.user.id, b.id), plan: M.openPlan(c.user.id) || null, can_start_today: !M.todayMission(c.user.id) };
});
on('PUT', '/api/books/:id/wish', (c) => {
  if (!c.b.on) return void run('DELETE FROM wishes WHERE user_id=? AND book_id=?', c.user.id, id(c));
  if (!val('SELECT 1 FROM books WHERE id=? AND (owner_id IS NULL OR owner_id=?)', id(c), c.user.id)) throw notFound();
  insert('wishes', { user_id: c.user.id, book_id: id(c), created_at: nowIso() }, true);
});
on('GET', '/api/library', (c) => ({
  plans: all('SELECT * FROM plans WHERE user_id=? ORDER BY id DESC', c.user.id).map((p) => ({ ...M.planView(p), voices: val('SELECT COUNT(*) FROM voices WHERE plan_id=? AND deleted_at IS NULL', p.id) })),
  wishes: all('SELECT b.* FROM wishes w JOIN books b ON b.id=w.book_id WHERE w.user_id=? ORDER BY w.created_at DESC', c.user.id),
}));
on('POST', '/api/plans', (c) => M.planView(M.createPlan(c.user.id, c.b)));
on('POST', '/api/plans/:id/page', (c) => M.savePage(c.user.id, id(c), c.b));
on('PATCH', '/api/plans/:id', (c) => M.planView(M.editPlan(c.user.id, id(c), c.b)));
on('POST', '/api/plans/:id/archive', (c) => M.archivePlan(c.user.id, id(c)));
on('GET', '/api/calendar', (c) => M.calendar(c.user.id, month(c)));
on('GET', '/api/report', (c) => C.report(c.user.id, month(c)));
on('POST', '/api/report/ai', async (c) => {
  if (!['PLUS', 'CLUB'].includes(c.user.plan)) throw forbidden('AI 심층 월간 리포트는 PLUS·CLUB 회원에게 제공돼요.');
  const m = /^\d{4}-\d{2}$/.test(c.b.month) ? c.b.month : kstDate().slice(0, 7);
  rateLimit('aireport:' + c.user.id, 5, 86400000);
  const vs = all('SELECT v.*, b.title book_title FROM voices v LEFT JOIN books b ON b.id=v.book_id WHERE v.user_id=? AND v.deleted_at IS NULL AND substr(v.record_date,1,7)=? ORDER BY v.id', c.user.id, m);
  if (vs.filter((v) => v.transcript || v.summary).length < 3) throw bad('글로 정리된 생각소리가 3개 이상 모이면 리포트를 만들 수 있어요.');
  let r;
  try { r = await monthlyReview(vs); } catch (e) { console.error('[AI 리포트]', e.message); throw new AppError(502, '리포트를 만들지 못했어요. 잠시 후 다시 시도해 주세요.'); }
  run('INSERT OR REPLACE INTO ai_reports VALUES(?,?,?,?,?)', c.user.id, m, JSON.stringify(r), r.source, nowIso());
  return r;
});
const month = (c) => { const m = c.q.get('month') || kstDate().slice(0, 7); if (!isDate(m + '-01')) throw bad('월을 확인해 주세요.'); return m; };
on('GET', '/api/points', (c) => ({ balance: balance(c.user.id), items: all('SELECT id, mission_id, mission_date, type, amount, balance, reason, created_at FROM ledger WHERE user_id=? ORDER BY id DESC LIMIT 50 OFFSET ?', c.user.id, offset(c)), policy: policy() }));

// ── 생각소리 ────────────────────────────────────────────
on('POST', '/api/voices', (c) => { rateLimit('voice:' + c.user.id, 30, 3600000); return V.saveVoice(c.user, c.file, c.b); }, { upload: true });
on('GET', '/api/voices', (c) => V.searchVoices(c.user.id, { ...query(c), offset: offset(c), limit: 20 }));
on('GET', '/api/voices/facets', (c) => ({
  books: all('SELECT DISTINCT b.id, b.title FROM voices v JOIN books b ON b.id=v.book_id WHERE v.user_id=? AND v.deleted_at IS NULL', c.user.id),
  keywords: all("SELECT k.value word, COUNT(*) n FROM voices v, json_each(v.keywords) k WHERE v.user_id=? AND v.deleted_at IS NULL GROUP BY word ORDER BY n DESC LIMIT 20", c.user.id),
}));
on('GET', '/api/voices/:id', (c) => {
  const v = S.voiceView(S.visibleVoice(id(c), c.user.id), c.user.id);
  return {
    voice: v, similar: v.keywords.length ? V.searchVoices(c.user.id, { tab: v.mine ? 'mine' : 'members', keyword: v.keywords[0], limit: 6 }).items.filter((x) => x.id !== v.id).slice(0, 4) : [],
    comments: all(`SELECT c.id, c.body, c.created_at, c.user_id, u.nickname, u.avatar FROM comments c JOIN users u ON u.id=c.user_id WHERE c.voice_id=:v AND c.hidden=0 AND u.status='active' AND ${S.NOT_BLOCKED('c.user_id')} ORDER BY c.id`, { v: v.id, me: c.user.id }),
  };
});
on('PATCH', '/api/voices/:id', (c) => V.editVoice(c.user, id(c), c.b));
on('DELETE', '/api/voices/:id', (c) => V.deleteOwnVoice(c.user.id, id(c)));
on('POST', '/api/voices/:id/analyze', (c) => { rateLimit('ai:' + c.user.id, 20, 3600000); V.retryAi(c.user, id(c)); });
on('GET', '/api/voices/:id/audio', (c) => c.audio(S.visibleVoice(id(c), c.user.id)));
on('POST', '/api/voices/:id/play', (c) => { const v = S.visibleVoice(id(c), c.user.id); if (v.user_id !== c.user.id) run('UPDATE voices SET plays=plays+1 WHERE id=?', v.id); });
on('PUT', '/api/voices/:id/like', (c) => {
  const v = S.visibleVoice(id(c), c.user.id);
  if (c.b.on) {
    S.assertActive(c.user);
    if (insert('likes', { user_id: c.user.id, voice_id: v.id, created_at: nowIso() }, true)) S.notifySocial(v.user_id, c.user.id, { key: `like:${v.id}:${c.user.id}`, type: 'like', voice_id: v.id, text: `${c.user.nickname} 님이 ‘${v.title}’에 공감했어요`, link: `/voice/${v.id}` });
  } else run('DELETE FROM likes WHERE user_id=? AND voice_id=?', c.user.id, v.id);
  return { likes: S.visibleVoice(v.id, c.user.id).likes };
});
on('PUT', '/api/voices/:id/save', (c) => {
  const v = S.visibleVoice(id(c), c.user.id);
  if (c.b.on === false) return void run('DELETE FROM saves WHERE user_id=? AND voice_id=?', c.user.id, v.id);
  const old = get('SELECT * FROM saves WHERE user_id=? AND voice_id=?', c.user.id, v.id);
  run('INSERT OR REPLACE INTO saves VALUES(?,?,?,?,?)', c.user.id, v.id, 'collection' in c.b ? asText(c.b.collection, '모음 이름', 20, true) : old?.collection || '나중에 듣기', 'memo' in c.b ? asText(c.b.memo, '메모', 1000) : old?.memo || '', old?.created_at || nowIso());
});
on('GET', '/api/saves', (c) => all(`${S.CARD.replace('SELECT v.*', 'SELECT sv.collection, sv.memo, v.*')} JOIN saves sv ON sv.voice_id=v.id AND sv.user_id=:me WHERE ${S.VISIBLE} ORDER BY sv.created_at DESC`, { me: c.user.id }).map((v) => ({ ...S.voiceView(v, c.user.id), collection: v.collection, memo: v.memo })));
on('POST', '/api/voices/:id/comments', (c) => {
  S.assertActive(c.user);
  rateLimit('comment:' + c.user.id, 10, 60000);
  const v = S.visibleVoice(id(c), c.user.id), body = asText(c.b.body, '댓글', 300, true);
  if (v.visibility === 'private') throw bad('비공개 기록에는 댓글을 쓸 수 없어요.');
  const cid = insert('comments', { voice_id: v.id, user_id: c.user.id, body, created_at: nowIso() });
  S.notifySocial(v.user_id, c.user.id, { key: `comment:${cid}`, type: 'comment', voice_id: v.id, text: `${c.user.nickname} 님이 댓글을 남겼어요`, link: `/voice/${v.id}` });
});
on('DELETE', '/api/comments/:id', (c) => {
  if (!run('DELETE FROM comments WHERE id=? AND (user_id=? OR voice_id IN (SELECT id FROM voices WHERE user_id=?))', id(c), c.user.id, c.user.id).changes) throw notFound();
});
on('GET', '/api/search', (c) => {
  const o = query(c), q = o.q || '', u = c.user.id;
  return {
    ...V.searchVoices(u, { ...o, tab: 'members', offset: offset(c), limit: 20 }),
    people: norm(q) ? all(`SELECT u.id, u.nickname, u.avatar, u.bio, EXISTS(SELECT 1 FROM follows f WHERE f.follower=:me AND f.followee=u.id) following FROM users u WHERE u.status='active' AND u.id<>:me AND instr(lower(u.nickname),lower(:q))>0 AND ${S.NOT_BLOCKED('u.id')} LIMIT 6`, { me: u, q: q.trim() }) : [],
    books: norm(q) ? all('SELECT id, title, author, cover, isbn FROM books WHERE owner_id IS NULL ORDER BY id DESC LIMIT 3000').filter((b) => norm(b.title + b.author + b.isbn).includes(norm(q))).slice(0, 6) : [],
  };
});
on('GET', '/api/search/suggest', (c) => V.suggestTerms(c.user.id, c.q.get('q') || ''));

// ── 커뮤니티 ────────────────────────────────────────────
on('GET', '/api/feed', (c) => ({ items: S.feed(c.user.id, { tab: c.q.get('tab') || 'all', offset: offset(c) }), suggest: offset(c) ? [] : S.suggest(c.user.id) }));
on('GET', '/api/users/:id', (c) => ({ ...S.profile(c.user.id, id(c)), feed: S.feed(c.user.id, { user: id(c), limit: 30 }) }));
on('GET', '/api/users/:id/:kind', (c) => S.followList(c.user.id, id(c), oneOf(c.p.kind, ['followers', 'followings'], '목록'), c.q.get('q') || ''));
on('PUT', '/api/users/:id/follow', (c) => { S.follow(c.user, id(c), !!c.b.on); });
on('PUT', '/api/users/:id/mute', (c) => { run('UPDATE follows SET muted=? WHERE follower=? AND followee=?', !!c.b.on, c.user.id, id(c)); });
on('GET', '/api/blocks', (c) => all('SELECT u.id, u.nickname, u.avatar FROM blocks b JOIN users u ON u.id=b.target WHERE b.user_id=?', c.user.id));
on('PUT', '/api/users/:id/block', (c) => {
  const t = id(c);
  if (t === c.user.id) throw bad('나 자신은 차단할 수 없어요.');
  if (!c.b.on) return void run('DELETE FROM blocks WHERE user_id=? AND target=?', c.user.id, t);
  if (!val('SELECT 1 FROM users WHERE id=?', t)) throw notFound();
  tx(() => { insert('blocks', { user_id: c.user.id, target: t, created_at: nowIso() }, true); run('DELETE FROM follows WHERE (follower=? AND followee=?) OR (follower=? AND followee=?)', c.user.id, t, t, c.user.id); });
});
on('POST', '/api/reports', (c) => {
  rateLimit('report:' + c.user.id, 20, 3600000);
  const type = oneOf(c.b.type, ['voice', 'comment', 'user'], '신고 대상'), tid = asInt(c.b.id, '신고 대상', 1, 1e12);
  let owner;
  if (type === 'voice') owner = S.visibleVoice(tid, c.user.id).user_id;
  if (type === 'comment') { const m = get('SELECT * FROM comments WHERE id=?', tid); if (m) { S.visibleVoice(m.voice_id, c.user.id); owner = m.user_id; } }
  if (type === 'user') owner = S.profile(c.user.id, tid).id;
  if (!owner) throw notFound();
  if (owner === c.user.id) throw bad('내 콘텐츠는 신고할 수 없어요.');
  if (!insert('reports', { reporter: c.user.id, target_type: type, target_id: tid, target_user: owner, reason: asText(c.b.reason, '신고 사유', 40, true), detail: asText(c.b.detail, '상세 내용', 500), created_at: nowIso() }, true)) throw new AppError(409, '이미 신고한 내용이에요. 운영자가 확인하고 있어요.');
});
on('GET', '/api/notifications', (c) => S.notifications(c.user.id));
on('POST', '/api/notifications/read', (c) => { if (c.b.id) run('UPDATE notifications SET read=1 WHERE user_id=? AND id=?', c.user.id, Number(c.b.id) || 0); else run('UPDATE notifications SET read=1 WHERE user_id=?', c.user.id); });
on('GET', '/api/ranking', (c) => C.ranking(c.user.id, query(c)));
on('GET', '/api/challenges', (c) => ({ items: C.listChallenges(c.user), types: C.CHALLENGE_TYPES }));
on('POST', '/api/challenges', (c) => ({ id: C.saveChallenge(c.user, c.b) }));
on('PATCH', '/api/challenges/:id', (c) => ({ id: C.saveChallenge(c.user, c.b, id(c)) }));
on('GET', '/api/challenges/:id', (c) => { const d = C.challengeDetail(c.user, id(c), c.q.get('invite')); return { ...d, feed: d.joined ? V.searchVoices(c.user.id, { tab: 'members', challenge: d.id, limit: 30 }).items : [] }; });
on('POST', '/api/challenges/:id/join', (c) => C.joinChallenge(c.user, id(c), c.b));
on('POST', '/api/challenges/:id/leave', (c) => { C.leaveChallenge(id(c), c.user.id); });
on('POST', '/api/challenges/:id/remove', (c) => { C.assertManage(c.user, id(c)); const t = asInt(c.b.user_id, '회원', 1, 1e12), reason = asText(c.b.reason, '사유', 300, true); C.leaveChallenge(id(c), t, 1); A.audit(c.user, 'challenge.remove', 'user:' + t, reason, { challenge: id(c) }); });
on('POST', '/api/challenges/:id/notice', (c) => { C.assertManage(c.user, id(c)); A.saveNotice(c.user, { title: c.b.title, body: c.b.body, challenge_id: id(c) }); });
on('GET', '/api/inquiries', (c) => all('SELECT i.*, m.date mission_date FROM inquiries i LEFT JOIN missions m ON m.id=i.mission_id WHERE i.user_id=? ORDER BY i.id DESC LIMIT 50', c.user.id));
on('POST', '/api/inquiries', (c) => {
  rateLimit('inq:' + c.user.id, 10, 3600000);
  const type = oneOf(c.b.type, ['correction', 'appeal', 'question', 'plan'], '문의 유형');
  let mid = null;
  if (type === 'correction') { mid = val('SELECT id FROM missions WHERE user_id=? AND date=?', c.user.id, c.b.date); if (!mid) throw bad('해당 날짜의 미션이 없어요. 날짜를 확인해 주세요.'); }
  insert('inquiries', { user_id: c.user.id, type, mission_id: mid, body: asText(c.b.body, '내용', 1000, true), created_at: nowIso() });
});

// ── 관리자 ──────────────────────────────────────────────
on('POST', '/api/admin/mfa', (c) => {
  if (!A.isAdmin(c.user)) throw forbidden();
  rateLimit('mfa:' + c.user.id, 10, 600000);
  if (!c.b.code) {
    if (c.user.totp && !c.user.totp.startsWith('new:')) return { enrolled: true };
    const s = c.user.totp?.slice(4) || auth.newTotp();
    update('users', c.user.id, { totp: 'new:' + s });
    return { secret: s, uri: `otpauth://totp/${encodeURIComponent('생각소리:' + c.user.nickname)}?secret=${s}&issuer=${encodeURIComponent('생각소리')}` };
  }
  const s = (c.user.totp || '').replace('new:', '');
  if (!s || !auth.checkTotp(s, c.b.code)) throw bad('인증 코드가 맞지 않아요.');
  update('users', c.user.id, { totp: s });
  run('UPDATE sessions SET mfa_at=? WHERE token=?', Date.now(), c.session.token);
});
on('GET', '/api/admin/dashboard', (c) => A.dashboard(query(c)), { admin: true });
on('GET', '/api/admin/members', (c) => A.members(query(c)), { admin: 'members' });
on('POST', '/api/admin/members/export', (c) => c.send(200, A.membersCsv(c.user, c.b), { 'Content-Type': 'text/csv; charset=utf-8' }), { admin: 'members' });
on('GET', '/api/admin/members/:id', (c) => ({ ...A.member(id(c)), all_perms: A.PERMS }), { admin: 'members' });
on('POST', '/api/admin/members/:id', (c) => A.memberAction(c.user, id(c), c.b), { admin: true });
on('POST', '/api/admin/missions/:id', (c) => A.missionFix(c.user, id(c), c.b), { admin: 'points' });
on('GET', '/api/admin/voices', (c) => A.contents(query(c)), { admin: 'content' });
on('GET', '/api/admin/voices/:id/audio', (c) => c.audio(A.openVoice(id(c)) || (() => { throw notFound(); })()), { admin: 'content' });
on('POST', '/api/admin/voices/:id', (c) => A.contentAction(c.user, id(c), c.b), { admin: 'content' });
on('POST', '/api/admin/ai/retry', (c) => ({ count: A.retryAi(c.user) }), { admin: 'content' });
on('GET', '/api/admin/reports', (c) => A.reports(c.q.get('status')), { admin: 'content' });
on('POST', '/api/admin/reports/:id', (c) => A.handleReport(c.user, id(c), c.b), { admin: 'content' });
on('GET', '/api/admin/inquiries', (c) => A.inquiries(c.q.get('status')), { admin: 'notices' });
on('POST', '/api/admin/inquiries/:id', (c) => A.replyInquiry(c.user, id(c), c.b), { admin: 'notices' });
on('GET', '/api/admin/notices', () => all('SELECT * FROM notices WHERE deleted=0 ORDER BY id DESC LIMIT 60'), { admin: 'notices' });
on('POST', '/api/admin/notices', (c) => ({ id: A.saveNotice(c.user, c.b, Number(c.b.id) || null) }), { admin: 'notices' });
on('DELETE', '/api/admin/notices/:id', (c) => { update('notices', id(c), { deleted: 1 }); A.audit(c.user, 'notice.delete', 'notice:' + id(c)); }, { admin: 'notices' });
on('GET', '/api/admin/policy', () => A.policies(), { admin: 'settings' });
on('POST', '/api/admin/policy', (c) => A.savePolicy(c.user, c.b), { admin: 'settings' });
on('GET', '/api/admin/books', (c) => A.booksAdmin(c.q.get('q') || ''), { admin: 'content' });
on('POST', '/api/admin/books/:id', (c) => A.fixBook(c.user, id(c), c.b), { admin: 'content' });
on('GET', '/api/admin/audit', (c) => A.audits(offset(c)), { admin: 'settings' });
on('POST', '/api/admin/settle', (c) => { const failed = C.tick(); A.audit(c.user, 'settle.run', 'system', '마감 재실행', { failed }); return { failed: failed.length }; }, { admin: 'settings' });

// ── HTTP ───────────────────────────────────────────────
async function readBody(req, max) {
  const chunks = []; let n = 0;
  for await (const ch of req) {
    if ((n += ch.length) > max) throw new AppError(413, `파일이 너무 커요. 최대 ${Math.floor(max / 1048576)}MB까지 올릴 수 있어요.`);
    chunks.push(ch);
  }
  return Buffer.concat(chunks);
}
function sendAudio(req, res, v) {
  const f = path.join(audioDir, v.file);
  if (!v.file || !fs.existsSync(f)) throw notFound('음성 파일을 찾을 수 없어요.');
  const size = fs.statSync(f).size;
  const h = { ...HEAD, 'Content-Type': v.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let s = 0, e = size - 1;
  if (m && (m[1] || m[2])) {
    if (m[1]) { s = Number(m[1]); if (m[2]) e = Math.min(e, Number(m[2])); } else s = Math.max(0, size - Number(m[2]));
    if (s > e) { res.writeHead(416, { ...h, 'Content-Range': `bytes */${size}` }); return res.end(); }
    h['Content-Range'] = `bytes ${s}-${e}/${size}`;
  }
  res.writeHead(m ? 206 : 200, { ...h, 'Content-Length': e - s + 1 });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(f, { start: s, end: e }).on('error', () => res.destroy()).pipe(res);
}
function sendStatic(res, pathname) {
  const f = path.normalize(path.join(PUBLIC, pathname));
  const ok = f.startsWith(PUBLIC + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile();
  if (!ok && path.extname(pathname)) { res.writeHead(404, HEAD); return res.end(); }
  const file = ok ? f : path.join(PUBLIC, 'index.html'), ext = path.extname(file);
  res.writeHead(200, { ...HEAD, 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': ext === '.woff2' ? 'public, max-age=31536000, immutable' : 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

export async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
  if (pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
  const isApi = pathname.startsWith('/api/') || pathname.startsWith('/auth/');
  if (!isApi) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return sendStatic(res, pathname);
  }
  const cookies = Object.fromEntries((req.headers.cookie || '').split(';').map((s) => s.trim().split('=')).filter((x) => x.length === 2));
  const proto = (config.trustProxy && req.headers['x-forwarded-proto']?.split(',')[0]) || 'http';
  const base = config.baseUrl || `${proto}://${req.headers.host}`;
  const setCookies = [];
  const method = req.method === 'HEAD' ? 'GET' : req.method;
  let route;
  const send = (status, body, h = {}) => { res.writeHead(status, { ...HEAD, 'Cache-Control': 'no-store', 'Set-Cookie': setCookies, ...h }); res.end(body); };
  const sendJson = (status, data) => send(status, JSON.stringify(data ?? { ok: true }), { 'Content-Type': 'application/json; charset=utf-8' });
  try {
    let p;
    for (const r of routes) { const m = r.method === method && r.re.exec(pathname); if (m) { route = r; p = m.groups || {}; break; } }
    if (!route) throw notFound();
    // 다른 사이트에서 보낸 변경 요청 차단
    if (method !== 'GET' && req.headers.origin && new URL(req.headers.origin === 'null' ? 'http://null' : req.headers.origin).host !== new URL(base).host) throw forbidden('허용되지 않은 요청이에요.');
    const xff = config.trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim();
    const s = auth.sessionUser(cookies.tv_session);
    const c = {
      p, q: url.searchParams, cookies, base, user: s?.user, session: s?.session, ip: xff || req.socket.remoteAddress, b: {},
      cookie: (k, v, age) => setCookies.push(`${k}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${base.startsWith('https') ? '; Secure' : ''}`),
      redirect: (to) => send(302, '', { Location: to }), audio: (v) => sendAudio(req, res, v), send,
    };
    if (route.opt.auth !== false && !c.user) throw new AppError(401, '로그인이 필요해요.');
    const ad = route.opt.admin;
    if (ad) {
      if (!A.isAdmin(c.user) || !A.hasPerm(c.user, ad === true ? null : ad)) throw forbidden();
      if (config.adminMfa && !(c.session.mfa_at > Date.now() - 8 * 3600000)) throw new AppError(403, '관리자 2단계 인증이 필요해요.', { code: 'MFA' });
    }
    if (route.opt.upload) {
      const buf = await readBody(req, 20 * 1048576);
      let form;
      try { form = await new Response(buf, { headers: { 'Content-Type': req.headers['content-type'] || '' } }).formData(); } catch { throw bad('업로드 형식을 확인해 주세요.'); }
      for (const [k, v] of form) if (typeof v === 'string') c.b[k] = v;
      const f = form.get('file');
      if (f && typeof f !== 'string') c.file = Buffer.from(await f.arrayBuffer());
    } else if (method !== 'GET') {
      const raw = await readBody(req, 1048576);
      if (raw.length) { try { c.b = JSON.parse(raw); } catch { throw bad('요청 형식을 확인해 주세요.'); } }
      if (!c.b || typeof c.b !== 'object' || Array.isArray(c.b)) throw bad('요청 형식을 확인해 주세요.');
    }
    if (c.user) M.syncUser(c.user.id);
    const out = await route.fn(c);
    if (!res.headersSent) sendJson(200, out);
  } catch (e) {
    if (!(e instanceof AppError)) console.error('[오류]', method, pathname, e);
    if (res.headersSent) return res.destroy();
    const status = e instanceof AppError ? e.status : 500, message = e instanceof AppError ? e.message : '일시적인 문제가 생겼어요. 잠시 후 다시 시도해 주세요.';
    if (route?.opt.page) return send(302, '', { Location: `${s2(cookies) ? '/me' : route.opt.page}?error=${encodeURIComponent(message)}` });
    if (status === 413) res.setHeader('Connection', 'close');
    sendJson(status, { error: message, ...e.extra });
  }
}
const s2 = (cookies) => auth.sessionUser(cookies.tv_session);
export const createServer = () => http.createServer((req, res) => handle(req, res).catch((e) => { console.error(e); res.destroy(); }));
