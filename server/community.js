// 랭킹, 챌린지, 리포트, 서비스 내 알림 (기획안 9·10·11장)
import { get, all, run, insert, update, val, tx } from './db.js';
import { addDays, AppError, asDate, asInt, asText, bad, forbidden, kstDate, kstTime, mondayOf, monthRange, prevMonth, notFound, nowIso, oneOf, token, json, isDate } from './util.js';
import { sqlSetting, notify, settingsOf, recordActivity, assertActive } from './social.js';
import { awardBadge, streak, syncAll } from './missions.js';
import { balance, badgesOf } from './points.js';

const rateOf = (both, days) => (days ? Math.round((both / days) * 1000) / 10 : null);
/** 공동 순위: 1, 1, 3 */
function ranked(rows, key) {
  let rank = 0, prev;
  rows.forEach((r, i) => { if (r[key] !== prev) { rank = i + 1; prev = r[key]; } r.rank = rank; });
  return rows;
}
const STAT = `COUNT(*) days, SUM(m.read_ok AND m.voice_ok) both_days, SUM(m.read_ok) read_days, SUM(m.voice_ok) voice_days, SUM(m.read_pts+m.voice_pts) score`;

export function ranking(uid, { period = 'month', metric = 'score', date }) {
  const today = kstDate();
  const d = isDate(date) && date <= today ? date : today;
  const [from, to] = period === 'week' ? [mondayOf(d), addDays(mondayOf(d), 6)] : monthRange(d.slice(0, 7));
  const rows = all(`SELECT u.id, u.nickname, u.avatar, substr(u.created_at,1,10) joined, ${STAT} FROM missions m JOIN users u ON u.id=m.user_id
    WHERE m.settled=1 AND m.exempt=0 AND m.date BETWEEN ? AND ? AND u.status='active' AND (${sqlSetting('u', 'rank')} OR u.id=?) GROUP BY u.id`, from, to, uid)
    .map((r) => ({ ...r, rate: rateOf(r.both_days, r.days) }));
  const joined = settingsOf(get('SELECT * FROM users WHERE id=?', uid)).rank;
  const mine = rows.find((r) => r.id === uid);
  let list = rows.filter((r) => r.id !== uid || joined);
  const key = metric === 'rate' ? 'rate' : metric === 'streak' ? 'streak' : 'score';
  if (key === 'rate') list = list.filter((r) => r.days >= 7);
  if (key === 'streak') [...list, mine].filter(Boolean).forEach((r) => { r.streak = streak(r.id).current; });
  list = ranked(list.sort((a, b) => b[key] - a[key] || a.id - b.id), key);
  return { from, to, period, metric: key, joined, mine: mine ? { ...mine, rank: list.find((r) => r.id === uid)?.rank ?? null } : null, items: list.slice(0, 100), total: list.length };
}

export const CHALLENGE_TYPES = { monthly: '월간 한 권', fixed_book: '지정도서', seven_day: '7일 실천', team: '팀 챌린지', topic: '주제 챌린지' };
const canManage = (u, c) => u.role === 'superadmin' || (u.role === 'operator' && json(u.perms, []).includes('challenges')) || (u.role === 'host' && c.created_by === u.id);
export const canHost = (u) => u.role === 'superadmin' || u.role === 'host' || (u.role === 'operator' && json(u.perms, []).includes('challenges'));

function memberStats(c) {
  const book = c.book_id && val('SELECT work_key FROM books WHERE id=?', c.book_id);
  return all(`SELECT cm.user_id id, cm.team, cm.joined_at, u.nickname, u.avatar FROM challenge_members cm JOIN users u ON u.id=cm.user_id
    WHERE cm.challenge_id=? AND cm.left_at IS NULL AND u.status='active'`, c.id).map((m) => {
    const j = kstDate(Date.parse(m.joined_at));
    const s = get(`SELECT ${STAT} FROM missions m JOIN plans p ON p.id=m.plan_id JOIN books b ON b.id=p.book_id
      WHERE m.user_id=? AND m.settled=1 AND m.exempt=0 AND m.date BETWEEN ? AND ? ${book ? 'AND b.work_key=?' : ''}`, ...[m.id, j > c.start_date ? j : c.start_date, c.end_date, book].filter((x) => x));
    return { ...m, joined_at: j, days: s.days, both_days: s.both_days || 0, score: s.score || 0, rate: rateOf(s.both_days || 0, s.days) };
  });
}
const COUNT = "(SELECT COUNT(*) FROM challenge_members cm JOIN users u ON u.id=cm.user_id WHERE cm.challenge_id=c.id AND cm.left_at IS NULL AND u.status='active')";
const CH = `SELECT c.*, b.title book_title, b.author book_author, b.cover, ${COUNT} members, (SELECT nickname FROM users WHERE id=c.created_by) host FROM challenges c LEFT JOIN books b ON b.id=c.book_id`;

function view(c, u) {
  const m = get('SELECT * FROM challenge_members WHERE challenge_id=? AND user_id=?', c.id, u.id);
  const manage = canManage(u, c), today = kstDate();
  const { invite, ...pub } = c;
  return { ...pub, ...(manage || (m && !m.left_at) ? { invite } : {}), type_name: CHALLENGE_TYPES[c.type], joined: !!m && !m.left_at, manage, phase: today < c.start_date ? '모집 중' : today > c.end_date ? '종료' : '진행 중' };
}
export const listChallenges = (u) => all(`${CH} WHERE c.status<>'deleted' AND (c.is_public=1 OR c.created_by=? OR EXISTS(SELECT 1 FROM challenge_members x WHERE x.challenge_id=c.id AND x.user_id=? AND x.left_at IS NULL)) ORDER BY c.end_date DESC, c.id DESC LIMIT 100`, u.id, u.id).map((c) => view(c, u));

export function challengeDetail(u, id, invite) {
  const c = get(`${CH} WHERE c.id=? AND c.status<>'deleted'`, id);
  if (!c) throw notFound('챌린지를 찾을 수 없어요.');
  const v = view(c, u);
  if (!c.is_public && !v.joined && !v.manage && invite !== c.invite) throw notFound('초대받은 회원만 볼 수 있는 챌린지예요.');
  if (v.joined || v.manage) {
    const ms = memberStats(c);
    v.list = ranked(ms.sort((a, b) => b.score - a.score), 'score');
    v.me = v.list.find((m) => m.id === u.id) || null;
    if (c.type === 'team') {
      const t = {};
      ms.forEach((m) => { (t[m.team || '팀 미정'] ||= []).push(m); });
      v.teams = Object.entries(t).map(([name, list]) => {
        const r = list.filter((x) => x.rate != null);
        return { name, members: list.length, rate: r.length ? Math.round((r.reduce((s, x) => s + x.rate, 0) / r.length) * 10) / 10 : null };
      }).sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
    }
  } else v.team_names = all("SELECT DISTINCT team FROM challenge_members WHERE challenge_id=? AND left_at IS NULL AND team<>''", id).map((t) => t.team);
  v.notices = all('SELECT title, body, publish_at FROM notices WHERE challenge_id=? AND deleted=0 AND publish_at<=? ORDER BY id DESC LIMIT 10', id, nowIso());
  return v;
}

export function saveChallenge(u, b, id) {
  const old = id && get("SELECT * FROM challenges WHERE id=? AND status<>'deleted'", id);
  if (id && !old) throw notFound();
  if (id ? !canManage(u, old) : !canHost(u)) throw forbidden('챌린지 진행 권한이 필요해요.');
  const r = {
    type: oneOf(b.type, Object.keys(CHALLENGE_TYPES), '챌린지 유형'), title: asText(b.title, '챌린지 이름', 60, true), intro: asText(b.intro, '소개', 1000),
    topic: asText(b.topic, '주제', 40), start_date: asDate(b.start_date, '시작일'), end_date: asDate(b.end_date, '종료일'), capacity: asInt(b.capacity, '정원', 2, 1000),
    is_public: !!b.is_public, club_only: !!b.club_only, book_id: null,
  };
  if (r.end_date < r.start_date) throw bad('종료일은 시작일 이후로 선택해 주세요.');
  if (r.type === 'seven_day') r.end_date = addDays(r.start_date, 6);
  if (r.type === 'fixed_book') {
    r.book_id = asInt(b.book_id, '지정도서', 1, 1e12);
    if (!val('SELECT 1 FROM books WHERE id=? AND (owner_id IS NULL OR owner_id=?)', r.book_id, u.id)) throw bad('지정도서를 선택해 주세요.');
    run('UPDATE books SET owner_id=NULL WHERE id=?', r.book_id); // 참가자가 같은 판본을 등록할 수 있도록 공개
  }
  if (old) {
    if (old.start_date <= kstDate() && (r.start_date !== old.start_date || r.type !== old.type || r.book_id !== old.book_id)) throw bad('시작한 챌린지는 시작일, 유형, 지정도서를 바꿀 수 없어요.');
    update('challenges', id, r);
    return id;
  }
  if (r.end_date < kstDate()) throw bad('이미 지난 기간이에요.');
  return insert('challenges', { ...r, invite: token(9), created_by: u.id, created_at: nowIso() });
}
export function joinChallenge(u, id, b) {
  assertActive(u);
  return tx(() => {
    const c = get(`${CH} WHERE c.id=? AND c.status<>'deleted'`, id);
    if (!c || (!c.is_public && b.invite !== c.invite)) throw notFound('초대 링크를 확인해 주세요.');
    if (kstDate() > c.end_date) throw bad('이미 종료된 챌린지예요.');
    if (c.club_only && u.plan !== 'CLUB') throw forbidden('CLUB 회원 전용 챌린지예요.');
    if (!b.agree) throw bad('참여 안내에 동의해 주세요.');
    const m = get('SELECT * FROM challenge_members WHERE challenge_id=? AND user_id=?', id, u.id);
    if (m && !m.left_at) throw bad('이미 참여 중이에요.');
    if (m?.removed) throw forbidden('운영자가 참여를 제한한 챌린지예요.');
    if (c.members >= c.capacity) throw new AppError(409, '정원이 모두 찼어요.');
    const team = c.type === 'team' ? asText(b.team, '팀 이름', 20, true) : '';
    run('INSERT OR REPLACE INTO challenge_members VALUES(?,?,?,?,NULL,0)', id, u.id, team, nowIso());
  });
}
export const leaveChallenge = (id, uid, removed = 0) => run('UPDATE challenge_members SET left_at=?, removed=? WHERE challenge_id=? AND user_id=? AND left_at IS NULL', nowIso(), removed, id, uid);
export function assertManage(u, id) {
  const c = get("SELECT * FROM challenges WHERE id=? AND status<>'deleted'", id);
  if (!c) throw notFound();
  if (!canManage(u, c)) throw forbidden();
  return c;
}

export function report(uid, month) {
  const one = (m) => {
    const [from, to] = monthRange(m);
    const s = get(`SELECT COUNT(*) days, COALESCE(SUM(read_pages),0) pages, SUM(read_pages>0) reading_days, SUM(read_ok) read_days, SUM(voice_ok) voice_days, SUM(read_ok AND voice_ok) both_days
      FROM missions WHERE user_id=? AND settled=1 AND exempt=0 AND date BETWEEN ? AND ?`, uid, from, to);
    // 아직 마감 전인 오늘 읽은 분량도 독서량에는 포함합니다.
    const open = val('SELECT COALESCE(SUM(read_pages),0) FROM missions WHERE user_id=? AND settled=0 AND date BETWEEN ? AND ?', uid, from, to);
    return {
      days: s.days, pages: s.pages + open, reading_days: s.reading_days || 0, read_days: s.read_days || 0, voice_days: s.voice_days || 0, both_days: s.both_days || 0,
      read_rate: rateOf(s.read_days || 0, s.days), voice_rate: rateOf(s.voice_days || 0, s.days), both_rate: rateOf(s.both_days || 0, s.days),
      finished: val("SELECT COUNT(*) FROM plans WHERE user_id=? AND status='done' AND substr(datetime(finished_at,'+9 hours'),1,7)=?", uid, m),
    };
  };
  const [from, to] = monthRange(month);
  const kw = new Map();
  all('SELECT keywords FROM voices WHERE user_id=? AND deleted_at IS NULL AND record_date BETWEEN ? AND ?', uid, from, to)
    .forEach((v) => json(v.keywords, []).forEach((k) => kw.set(k, (kw.get(k) || 0) + 1)));
  const ai = get('SELECT * FROM ai_reports WHERE user_id=? AND month=?', uid, month);
  return {
    month, now: one(month), prev: one(prevMonth(month)), streak: streak(uid),
    daily: all('SELECT date, read_pages, goal_to-goal_from+1 goal, voice_ok, voice_id IS NOT NULL voice, settled, read_pts+voice_pts points FROM missions WHERE user_id=? AND date BETWEEN ? AND ? ORDER BY date', uid, from, to),
    keywords: [...kw].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([word, n]) => ({ word, n })),
    ai: ai ? { ...json(ai.data, {}), created_at: ai.created_at } : null,
  };
}

export function summary(uid) {
  const m = kstDate().slice(0, 7), r = report(uid, m);
  return { ...r.now, streak: r.streak, finished_total: val("SELECT COUNT(*) FROM plans WHERE user_id=? AND status='done'", uid), balance: balance(uid), badges: badgesOf(uid) };
}

const reminded = new Set();
/** 1분마다: 지난 날짜 마감, 챌린지 종료 처리, 서비스 내 독서 알림 */
export function tick() {
  const failed = syncAll();
  const today = kstDate();
  if (!failed.length) {
    for (const c of all("SELECT * FROM challenges WHERE status='open' AND end_date<?", today)) {
      tx(() => {
        for (const m of memberStats(c)) {
          if (m.days && m.rate >= 80) { awardBadge(m.id, 'together'); recordActivity(m.id, 'challenge', c.id, { text: c.title }); }
        }
        update('challenges', c.id, { status: 'closed' });
      });
    }
  }
  const now = kstTime();
  if (reminded.day !== today) { reminded.clear(); reminded.day = today; }
  for (const m of all('SELECT m.*, u.settings FROM missions m JOIN users u ON u.id=m.user_id WHERE m.date=? AND m.settled=0', today)) {
    if (reminded.has(m.id)) continue;
    const s = settingsOf(m);
    if (!s.remind_on || now < s.remind) continue;
    reminded.add(m.id);
    const readDone = m.actual_to >= m.goal_to;
    if (readDone && m.voice_id) continue;
    const text = !readDone ? `오늘은 ${m.goal_from}~${m.goal_to}쪽을 읽을 차례예요.` : '독서는 완료했어요. 오늘의 생각을 목소리로 남겨주세요.';
    notify(m.user_id, { key: `remind:${today}`, type: 'remind', text, link: readDone ? '/record' : '/' });
  }
  return failed;
}
export { rateOf };
