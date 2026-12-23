// 관리자 센터 (기획안 12장). 권한은 요청마다 서버에서 검사하고, 비공개 음성은 어떤 경로로도 내려주지 않습니다.
import { get, all, insert, update, val, tx } from './db.js';
import { addDays, AppError, asInt, asText, bad, forbidden, json, kstDate, kstStart, like, notFound, nowIso, oneOf, isDate } from './util.js';
import { policy, post, floorBalance, balance, DEFAULT_POLICY, badgesOf } from './points.js';
import { fixMission } from './missions.js';
import { deleteVoice } from './voices.js';
import { enqueue } from './ai.js';
import { notify } from './social.js';
import { rateOf } from './community.js';

export const PERMS = { members: '회원', content: '콘텐츠·신고', challenges: '챌린지', points: '포인트 정정', notices: '공지·문의', settings: '운영 정책', billing: '구독 등급' };
export const hasPerm = (u, p) => u.role === 'superadmin' || (u.role === 'operator' && (!p || json(u.perms, []).includes(p)));
export const isAdmin = (u) => u.role === 'superadmin' || u.role === 'operator';

export const audit = (actor, action, target, reason, detail) => insert('audit', { actor: actor.id, action, target, reason, detail: detail && JSON.stringify(detail), created_at: nowIso() });
const why = (b) => asText(b.reason, '처리 사유', 300, true);

export function dashboard(q) {
  const today = kstDate();
  const to = isDate(q.to) ? q.to : today, from = isDate(q.from) && q.from <= to ? q.from : addDays(to, -29);
  const a = kstStart(from), z = kstStart(addDays(to, 1));
  const ch = Number(q.challenge) || null;
  const M = ch ? ' AND user_id IN (SELECT user_id FROM challenge_members WHERE challenge_id=:ch AND left_at IS NULL)' : '';
  const n = (sql, p = {}) => val(sql, ch && sql.includes(':ch') ? { ...p, ch } : p);
  const ms = get(`SELECT COUNT(*) total, COALESCE(SUM(read_ok),0) read, COALESCE(SUM(voice_ok),0) voice FROM missions WHERE settled=1 AND exempt=0 AND date BETWEEN :from AND :to${M}`, ch ? { from, to, ch } : { from, to });
  const by = (sql, p) => Object.fromEntries(all(sql, p).map((r) => [r.k, r.n]));
  const p = { from, to, ...(ch ? { ch } : {}) };
  const reads = by(`SELECT date k, SUM(read_pages) n FROM missions WHERE date BETWEEN :from AND :to${M} GROUP BY date`, p);
  const voices = by(`SELECT record_date k, COUNT(*) n FROM voices WHERE record_date BETWEEN :from AND :to${M} GROUP BY record_date`, p);
  const joins = by("SELECT date(created_at,'+9 hours') k, COUNT(*) n FROM users WHERE created_at>=:a AND created_at<:z GROUP BY k", { a, z });
  const trend = [];
  for (let d = from; d <= to && trend.length < 366; d = addDays(d, 1)) trend.push({ date: d, pages: reads[d] || 0, voices: voices[d] || 0, joins: joins[d] || 0 });
  return {
    from, to, trend, challenges: all("SELECT id, title FROM challenges WHERE status<>'deleted' ORDER BY id DESC"),
    members: {
      total: n('SELECT COUNT(*) FROM users'), joined: n('SELECT COUNT(*) FROM users WHERE created_at>=:a AND created_at<:z', { a, z }),
      active7: n('SELECT COUNT(DISTINCT user_id) FROM logins WHERE date>:d', { d: addDays(today, -7) }), active30: n('SELECT COUNT(DISTINCT user_id) FROM logins WHERE date>:d', { d: addDays(today, -30) }),
      restricted: n("SELECT COUNT(*) FROM users WHERE status='restricted'"), withdrawn: n("SELECT COUNT(*) FROM users WHERE status='withdrawn'"),
      plans: by("SELECT plan k, COUNT(*) n FROM users WHERE status<>'withdrawn' GROUP BY plan", {}),
    },
    reading: {
      books: n('SELECT COUNT(*) FROM books'), active: n(`SELECT COUNT(*) FROM plans WHERE status='active'${M}`), overdue: n(`SELECT COUNT(*) FROM plans WHERE status='overdue'${M}`),
      done: n(`SELECT COUNT(*) FROM plans WHERE status='done' AND finished_at>=:a AND finished_at<:z${M}`, { a, z }), missions: ms.total, read_ok: ms.read, read_rate: rateOf(ms.read, ms.total),
    },
    voices: {
      uploads: n(`SELECT COUNT(*) FROM voices WHERE record_date BETWEEN :from AND :to${M}`, { from, to }), voice_ok: ms.voice, voice_rate: rateOf(ms.voice, ms.total),
      open: n("SELECT COUNT(*) FROM voices WHERE deleted_at IS NULL AND visibility='public'"), plays: n('SELECT COALESCE(SUM(plays),0) FROM voices WHERE deleted_at IS NULL'),
    },
    alerts: {
      reports: n("SELECT COUNT(*) FROM reports WHERE status='open'"), inquiries: n("SELECT COUNT(*) FROM inquiries WHERE status='open'"),
      ai_failed: n("SELECT COUNT(*) FROM voices WHERE ai_status='failed' AND deleted_at IS NULL"), unsettled: n('SELECT COUNT(*) FROM missions WHERE settled=0 AND date<:t', { t: today }),
      storage_mb: Math.round(n('SELECT COALESCE(SUM(size),0) FROM voices WHERE deleted_at IS NULL') / 1048576 * 10) / 10, ai_minutes: Math.ceil(n('SELECT COALESCE(SUM(duration),0) FROM voices WHERE ai_month=:m', { m: today.slice(0, 7) }) / 60),
    },
  };
}

export function members({ q = '', status, plan, role, offset }) {
  const p = {}; let w = '1=1';
  if (q) { w += " AND (nickname LIKE :q ESCAPE '\\' OR id=:id OR email LIKE :q ESCAPE '\\')"; p.q = like(q); p.id = Number(q) || 0; }
  for (const [k, v] of Object.entries({ status, plan, role })) if (v) { w += ` AND ${k}=:${k}`; p[k] = v; }
  return {
    total: val(`SELECT COUNT(*) FROM users WHERE ${w}`, p),
    items: all(`SELECT id, nickname, email, status, plan, role, created_at, last_login, (SELECT group_concat(provider) FROM auth_accounts a WHERE a.user_id=users.id) providers FROM users WHERE ${w} ORDER BY id DESC LIMIT 30 OFFSET :o`, { ...p, o: Number(offset) || 0 }),
  };
}
export function member(id) {
  const u = get('SELECT id, nickname, email, status, plan, role, perms, created_at, last_login, terms_at FROM users WHERE id=?', id);
  if (!u) throw notFound();
  return {
    ...u, perms: json(u.perms, []), balance: balance(id), badges: badgesOf(id), providers: all('SELECT provider, linked_at FROM auth_accounts WHERE user_id=?', id),
    plans: all('SELECT p.*, b.title FROM plans p JOIN books b ON b.id=p.book_id WHERE user_id=? ORDER BY p.id DESC LIMIT 12', id),
    missions: all('SELECT * FROM missions WHERE user_id=? ORDER BY date DESC LIMIT 40', id), ledger: all('SELECT * FROM ledger WHERE user_id=? ORDER BY id DESC LIMIT 60', id),
    challenges: all('SELECT c.id, c.title, m.joined_at, m.left_at FROM challenge_members m JOIN challenges c ON c.id=m.challenge_id WHERE m.user_id=?', id),
    voices: val('SELECT COUNT(*) FROM voices WHERE user_id=? AND deleted_at IS NULL', id),
    audit: all("SELECT a.*, u.nickname FROM audit a LEFT JOIN users u ON u.id=a.actor WHERE target=? ORDER BY a.id DESC LIMIT 30", 'user:' + id),
  };
}
export function memberAction(actor, id, b) {
  const t = get("SELECT * FROM users WHERE id=? AND status<>'withdrawn'", id);
  if (!t) throw notFound();
  const reason = why(b), action = oneOf(b.action, ['warn', 'restrict', 'release', 'plan', 'role', 'points'], '작업');
  const need = { plan: 'billing', points: 'points', role: null }[action];
  if (action === 'role' ? actor.role !== 'superadmin' : !hasPerm(actor, need || 'members')) throw forbidden();
  if (t.role === 'superadmin' && actor.role !== 'superadmin') throw forbidden('최고 관리자 계정은 변경할 수 없어요.');
  if (t.id === actor.id && ['role', 'restrict', 'points'].includes(action)) throw bad('본인 계정에는 할 수 없는 작업이에요.');
  tx(() => {
    let detail, msg;
    if (action === 'warn') msg = `운영 안내: ${reason}`;
    if (action === 'restrict') { update('users', id, { status: 'restricted' }); msg = `계정의 공개 활동이 제한되었어요. 사유: ${reason}`; }
    if (action === 'release') { update('users', id, { status: 'active' }); msg = '계정 이용 제한이 해제되었어요.'; }
    if (action === 'plan') { const plan = oneOf(b.plan, ['FREE', 'PLUS', 'CLUB'], '등급'); update('users', id, { plan }); detail = { from: t.plan, to: plan }; msg = `회원 등급이 ${plan}(으)로 변경되었어요.`; }
    if (action === 'role') {
      const role = oneOf(b.role, ['member', 'host', 'operator', 'superadmin'], '역할');
      const perms = role === 'operator' ? (b.perms || []).filter((p) => p in PERMS) : [];
      update('users', id, { role, perms: JSON.stringify(perms) });
      detail = { from: t.role, to: role, perms };
    }
    if (action === 'points') {
      const amount = asInt(b.amount, '보정 포인트', -10000, 10000);
      if (!amount) throw bad('0이 아닌 값을 입력해 주세요.');
      const key = 'adj:' + asText(b.request_id, '요청 번호', 60, true);
      if (!post(id, { type: 'adjust', amount, reason: `운영 보정: ${reason}`, key })) throw new AppError(409, '이미 처리된 요청이에요.');
      floorBalance(id, key + ':floor');
      detail = { amount }; msg = `포인트 ${amount > 0 ? '+' : ''}${amount}P가 보정되었어요. 사유: ${reason}`;
    }
    const aid = audit(actor, 'member.' + action, 'user:' + id, reason, detail);
    if (msg) notify(id, { key: 'admin:' + aid, type: 'admin', text: msg, link: action === 'points' ? '/points' : '/support' });
  });
}
export function missionFix(actor, id, b) {
  const reason = why(b);
  return tx(() => {
    const before = get('SELECT read_ok, voice_ok, exempt, read_pts, voice_pts FROM missions WHERE id=?', id);
    const m = fixMission(id, b, reason);
    const aid = audit(actor, 'mission.fix', 'user:' + m.user_id, reason, { mission: id, date: m.date, before, after: { read_ok: !!b.read_ok, voice_ok: !!b.voice_ok, exempt: !!b.exempt } });
    notify(m.user_id, { key: 'admin:' + aid, type: 'admin', text: `${m.date} 미션 기록이 정정되었어요. 사유: ${reason}`, link: '/points' });
  });
}

// 공개되었거나 신고된 뒤에도 공개 상태인 생각소리만 대상입니다. 비공개 기록은 존재 여부도 나타나지 않습니다.
const OPENV = "v.deleted_at IS NULL AND (v.visibility<>'private')";
export function contents({ q = '', filter, offset }) {
  const p = {}; let w = OPENV;
  if (q) { w += " AND (v.title LIKE :q ESCAPE '\\' OR u.nickname LIKE :q ESCAPE '\\' OR b.title LIKE :q ESCAPE '\\' OR v.keywords LIKE :q ESCAPE '\\')"; p.q = like(q); }
  if (filter === 'hidden') w += ' AND v.hidden=1';
  if (filter === 'reported') w += " AND EXISTS(SELECT 1 FROM reports r WHERE r.target_type='voice' AND r.target_id=v.id AND r.status='open')";
  const F = 'FROM voices v JOIN users u ON u.id=v.user_id LEFT JOIN books b ON b.id=v.book_id WHERE ' + w;
  return {
    total: val('SELECT COUNT(*) ' + F, p),
    items: all(`SELECT v.id, v.title, v.summary, v.keywords, v.hidden, v.hidden_reason, v.visibility, v.duration, v.created_at, v.plays, u.id user_id, u.nickname, b.title book_title ${F} ORDER BY v.id DESC LIMIT 30 OFFSET :o`, { ...p, o: Number(offset) || 0 }).map((v) => ({ ...v, keywords: json(v.keywords, []) })),
    // 실패 건은 비공개일 수 있으므로 내용 없이 번호와 상태만 제공합니다.
    ai_failed: all("SELECT id, record_date, duration FROM voices WHERE ai_status='failed' AND deleted_at IS NULL ORDER BY id DESC LIMIT 50"),
  };
}
export const openVoice = (id) => get(`SELECT v.* FROM voices v WHERE v.id=? AND ${OPENV}`, id);
export function contentAction(actor, id, b) {
  const v = openVoice(id);
  if (!v) throw notFound('공개된 생각소리만 관리할 수 있어요.');
  const reason = why(b), action = oneOf(b.action, ['hide', 'restore', 'delete'], '작업');
  if (action === 'delete') deleteVoice(id);
  else update('voices', id, { hidden: action === 'hide', hidden_reason: action === 'hide' ? reason : null });
  const aid = audit(actor, 'voice.' + action, 'voice:' + id, reason, { user: v.user_id });
  notify(v.user_id, { key: 'admin:' + aid, type: 'admin', text: `‘${v.title}’ 생각소리가 ${{ hide: '숨김 처리되었어요', restore: '다시 공개되었어요', delete: '삭제되었어요' }[action]}. 사유: ${reason}`, link: '/support' });
}
export function retryAi(actor) {
  const ids = all("SELECT id FROM voices WHERE ai_status='failed' AND deleted_at IS NULL");
  ids.forEach((v) => { update('voices', v.id, { ai_status: 'pending' }); enqueue(v.id); });
  audit(actor, 'ai.retry', 'system', 'AI 처리 실패 재시도', { count: ids.length });
  return ids.length;
}

export const reports = (status) => all(`SELECT r.*, a.nickname reporter_name, t.nickname target_name,
  CASE r.target_type WHEN 'voice' THEN (SELECT title FROM voices v WHERE v.id=r.target_id AND ${OPENV}) WHEN 'comment' THEN (SELECT body FROM comments WHERE id=r.target_id) END content,
  CASE r.target_type WHEN 'voice' THEN (SELECT hidden FROM voices v WHERE v.id=r.target_id) WHEN 'comment' THEN (SELECT hidden FROM comments WHERE id=r.target_id) END hidden
  FROM reports r LEFT JOIN users a ON a.id=r.reporter LEFT JOIN users t ON t.id=r.target_user WHERE r.status=? ORDER BY r.id DESC LIMIT 100`, status === 'done' ? 'done' : 'open');
export function handleReport(actor, id, b) {
  const r = get("SELECT * FROM reports WHERE id=? AND status='open'", id);
  if (!r) throw notFound('이미 처리된 신고예요.');
  const reason = why(b), action = oneOf(b.action, ['dismiss', 'hide', 'warn', 'restrict'], '조치');
  if (action === 'restrict' && !hasPerm(actor, 'members')) throw forbidden('회원 관리 권한이 필요해요.');
  tx(() => {
    if (action === 'hide') {
      if (r.target_type === 'voice') { if (openVoice(r.target_id)) contentAction(actor, r.target_id, { action: 'hide', reason }); }
      else if (r.target_type === 'comment') update('comments', r.target_id, { hidden: 1 });
      else throw bad('회원 신고는 경고 또는 이용 제한으로 처리해 주세요.');
    }
    if (action === 'restrict') memberAction(actor, r.target_user, { action, reason });
    if (action === 'warn') notify(r.target_user, { key: 'report:' + id, type: 'admin', text: `운영 안내: ${reason}`, link: '/support' });
    update('reports', id, { status: 'done', result: `${{ dismiss: '문제 없음', hide: '숨김', warn: '경고', restrict: '이용 제한' }[action]} · ${reason}`, handled_at: nowIso() });
    audit(actor, 'report.' + action, r.target_type + ':' + r.target_id, reason, { report: id });
    notify(r.reporter, { key: 'reportdone:' + id, type: 'admin', text: '신고하신 내용을 검토하고 처리했어요. 알려주셔서 고맙습니다.', link: '/support' });
  });
}

export const inquiries = (status) => all('SELECT i.*, u.nickname, m.date mission_date, m.settled FROM inquiries i JOIN users u ON u.id=i.user_id LEFT JOIN missions m ON m.id=i.mission_id WHERE i.status=? ORDER BY i.id DESC LIMIT 100', status === 'done' ? 'done' : 'open');
export function replyInquiry(actor, id, b) {
  const q = get('SELECT * FROM inquiries WHERE id=?', id);
  if (!q) throw notFound();
  const reply = asText(b.reply, '답변', 1000, true);
  update('inquiries', id, { reply, status: 'done', handled_at: nowIso() });
  audit(actor, 'inquiry.reply', 'user:' + q.user_id, reply, { inquiry: id });
  notify(q.user_id, { key: 'inq:' + id + ':' + nowIso(), type: 'admin', text: '문의에 답변이 등록되었어요.', link: '/support' });
}

export function saveNotice(actor, b, id) {
  const at = b.publish_at ? new Date(b.publish_at) : new Date(nowIso());
  if (Number.isNaN(+at)) throw bad('게시 시각을 확인해 주세요.');
  const r = { title: asText(b.title, '제목', 100, true), body: asText(b.body, '내용', 3000, true), challenge_id: Number(b.challenge_id) || null, publish_at: at.toISOString() };
  if (id) update('notices', id, r); else id = insert('notices', { ...r, created_by: actor.id, created_at: nowIso() });
  audit(actor, 'notice.save', 'notice:' + id, r.title);
  return id;
}
export function savePolicy(actor, b) {
  const reason = why(b), data = {};
  const range = { read_fail: [-100, 0], voice_fail: [-100, 0], min_voice_sec: [1, 120], review_min_sec: [1, 300], max_voice_sec: [60, 1800], monthly_plans: [1, 10] };
  for (const k of Object.keys(DEFAULT_POLICY)) data[k] = asInt(b.data?.[k], k, ...(range[k] || [0, 10000]));
  const before = policy();
  const id = insert('policies', { data: JSON.stringify(data), reason, created_by: actor.id, created_at: nowIso() });
  audit(actor, 'policy.save', 'policy:' + id, reason, { before, after: data });
}
export const policies = () => ({ current: policy(), history: all('SELECT p.*, u.nickname FROM policies p LEFT JOIN users u ON u.id=p.created_by ORDER BY p.id DESC LIMIT 20').map((p) => ({ ...p, data: json(p.data) })) });
export const audits = (offset) => all('SELECT a.*, u.nickname FROM audit a LEFT JOIN users u ON u.id=a.actor ORDER BY a.id DESC LIMIT 60 OFFSET ?', Number(offset) || 0);

export const booksAdmin = (q = '') => all(`SELECT b.*, (SELECT COUNT(*) FROM plans p WHERE p.book_id=b.id) plans FROM books b WHERE b.title LIKE ? ESCAPE '\\' OR b.isbn LIKE ? ESCAPE '\\' ORDER BY (b.pages IS NULL) DESC, b.id DESC LIMIT 60`, like(q), like(q));
export function fixBook(actor, id, b) {
  const old = get('SELECT * FROM books WHERE id=?', id);
  if (!old) throw notFound();
  const r = { title: asText(b.title, '제목', 200, true), author: asText(b.author, '저자', 200), publisher: asText(b.publisher, '출판사', 100), pages: b.pages ? asInt(b.pages, '쪽수', 1, 20000) : null };
  update('books', id, r);
  audit(actor, 'book.fix', 'book:' + id, why(b), { before: { title: old.title, pages: old.pages }, after: r });
}

export function membersCsv(actor, b) {
  const reason = why(b);
  // 스프레드시트에서 수식으로 실행되지 않도록 앞에 '를 붙입니다.
  const c = (v) => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
  const rows = all('SELECT id, nickname, status, plan, role, created_at, last_login FROM users ORDER BY id');
  audit(actor, 'member.export', 'users', reason, { count: rows.length });
  return '\ufeff회원ID,닉네임,상태,등급,역할,가입일,최근 로그인\n' + rows.map((r) => Object.values(r).map(c).join(',')).join('\n');
}
