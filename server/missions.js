// 독서 계획, 일일 미션, 마감 정산 (기획안 4·5장)
import { get, all, run, insert, update, tx, val } from './db.js';
import { addDays, asDate, asInt, bad, diffDays, forbidden, kstDate, mondayOf, notFound, nowIso, AppError } from './util.js';
import { schedule, describe, distribute } from './planner.js';
import { policy, post, floorBalance, grantBadge } from './points.js';
import { recordActivity } from './social.js';

const OPEN = "('active','overdue')";
const history = (p, reason, detail) => insert('plan_history', { plan_id: p.id, at: nowIso(), date: kstDate(), reason, detail });

export const openPlan = (uid) => get(`SELECT * FROM plans WHERE user_id=? AND status IN ${OPEN}`, uid);
export const todayMission = (uid) => get('SELECT * FROM missions WHERE user_id=? AND date=?', uid, kstDate());

function settle(m) {
  const p = policy(m.policy_id);
  const readOk = m.actual_to >= m.goal_to;
  const voiceOk = !!m.voice_id && m.read_pages > 0;
  applyResult(m, readOk, voiceOk, !!m.exempt, p, '', `m${m.id}`);
  run('UPDATE missions SET settled=1 WHERE id=?', m.id);
  weekly(m.user_id, m.date, p);
  if (streak(m.user_id).current >= 7) badge(m.user_id, 'steady_7');
}

/** 이전 확정 점수와의 차액만 원장에 남기므로 최초 정산과 관리자 정정이 같은 경로를 씁니다. */
function applyResult(m, readOk, voiceOk, exempt, p, note, key) {
  const readPts = exempt ? 0 : readOk ? p.read_ok : p.read_fail;
  const voicePts = exempt ? 0 : voiceOk ? p.voice_ok : p.voice_fail;
  const type = note ? 'mission_fix' : 'mission';
  const rows = [
    ['read', readPts - m.read_pts, note || (exempt ? '미션 면제' : readOk ? '독서 목표 달성' : m.read_pages > 0 ? '독서 목표 일부만 달성' : '독서 미완료')],
    ['voice', voicePts - m.voice_pts, note || (exempt ? '미션 면제' : voiceOk ? '생각소리 제출' : '생각소리 미제출')],
  ].filter((r) => r[1] !== 0).sort((a, b) => b[1] - a[1]);
  for (const [k, amount, reason] of rows) {
    post(m.user_id, { type, amount, reason, key: `${key}:${k}`, mission_id: m.id, mission_date: m.date });
  }
  floorBalance(m.user_id, `${key}:floor`, m.date);
  update('missions', m.id, { read_ok: readOk && !exempt, voice_ok: voiceOk && !exempt, exempt, read_pts: readPts, voice_pts: voicePts });
}

function weekly(uid, date, p) {
  const mon = mondayOf(date);
  const n = val('SELECT COUNT(*) FROM missions WHERE user_id=? AND date BETWEEN ? AND ? AND settled=1 AND read_ok=1 AND voice_ok=1', uid, mon, addDays(mon, 6));
  if (n === 7) post(uid, { type: 'bonus_week', amount: p.week, reason: '주간 실천 달성 (월~일 모두 완료)', key: `week:${uid}:${mon}` });
}
function badge(uid, code) {
  if (grantBadge(uid, code)) recordActivity(uid, 'badge', Object.keys(BADGE_REF).indexOf(code), { text: code });
}
const BADGE_REF = { first_voice: 1, steady_7: 1, first_finish: 1, collector_30: 1, together: 1 };
export { badge as awardBadge };

export function streak(uid) {
  const rows = all('SELECT read_ok, voice_ok, exempt FROM missions WHERE user_id=? AND settled=1 ORDER BY date', uid);
  let cur = 0, best = 0;
  for (const r of rows) {
    if (r.exempt) continue;
    cur = r.read_ok && r.voice_ok ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  return { current: cur, best };
}

/** 지난 날짜를 순서대로 마감하고 오늘 미션까지 생성합니다. 몇 번을 실행해도 결과가 같습니다. */
export function syncUser(uid) {
  return tx(() => {
    const today = kstDate();
    const settlePast = () => all('SELECT * FROM missions WHERE user_id=? AND settled=0 AND date<? ORDER BY date', uid, today).forEach(settle);
    settlePast();
    const p = openPlan(uid);
    if (!p || p.status !== 'active') return;
    while (p.next_date <= today && p.next_date <= p.end_date) {
      const goal = distribute(p.end_page - p.current_page, diffDays(p.next_date, p.end_date) + 1)[0];
      insert('missions', {
        plan_id: p.id, user_id: uid, date: p.next_date, goal_from: p.current_page + 1, goal_to: p.current_page + goal,
        actual_to: p.current_page, policy_id: policy().id,
      }, true);
      if (p.next_date < today) {
        settlePast();
        const left = describe(schedule(p.current_page, p.end_page, addDays(p.next_date, 1), p.end_date));
        insert('plan_history', {
          plan_id: p.id, at: nowIso(), date: p.next_date, reason: '하루 마감 재조정',
          detail: `실제 ${p.current_page}쪽까지 반영 · ${groupText(left)}`,
        });
      }
      p.next_date = addDays(p.next_date, 1);
    }
    if (today > p.end_date) p.status = 'overdue';
    update('plans', p.id, { next_date: p.next_date, status: p.status });
  });
}
const groupText = (g) => (g.length ? g.map((x) => `${x.days}일 ${x.pages}쪽`).join(', 이후 ') : '남은 배정 없음');

export function syncAll() {
  const today = kstDate();
  const ids = all(`SELECT DISTINCT user_id FROM missions WHERE settled=0 AND date<?
    UNION SELECT user_id FROM plans WHERE status='active' AND next_date<=?`, today, today);
  const failed = [];
  for (const { user_id } of ids) {
    try { syncUser(user_id); } catch (e) { failed.push(user_id); console.error('[마감 실패] user', user_id, e); }
  }
  return failed;
}

export function createPlan(uid, b) {
  syncUser(uid);
  const today = kstDate();
  const start = asDate(b.start_date, '시작일'), end = asDate(b.end_date, '완료 예정일');
  const endPage = asInt(b.end_page, '목표 마지막 쪽', 1, 20000);
  const startPage = asInt(b.start_page ?? 1, '시작 쪽', 1, 20000);
  if (startPage > endPage) throw bad('시작 쪽은 목표 마지막 쪽보다 클 수 없어요.');
  if (start < today) throw bad('시작일은 오늘부터 선택할 수 있어요.');
  if (end < start) throw bad('완료 예정일은 시작일과 같거나 늦어야 해요.');
  if (diffDays(start, end) > 365) throw bad('계획 기간은 최대 1년까지 설정할 수 있어요.');
  if (diffDays(today, start) > 60) throw bad('시작일은 60일 이내로 선택해 주세요.');
  return tx(() => {
    const book = get('SELECT * FROM books WHERE id=? AND (owner_id IS NULL OR owner_id=?)', asInt(b.book_id, '도서', 1, 1e12), uid);
    if (!book) throw notFound('도서를 찾을 수 없어요.');
    if (openPlan(uid)) throw new AppError(409, '이미 진행 중인 책이 있어요. 완독하거나 보관한 뒤 새 책을 등록해 주세요.');
    if (start === today && todayMission(uid)) throw new AppError(409, '오늘 미션이 이미 있어요. 새 책은 내일부터 시작할 수 있어요.', { code: 'START_TOMORROW' });
    const n = val("SELECT COUNT(*) FROM plans WHERE user_id=? AND substr(start_date,1,7)=? AND status<>'archived'", uid, start.slice(0, 7));
    if (n >= policy().monthly_plans) throw new AppError(409, '이번 달 도서는 이미 등록했어요. 다음 달 시작일을 선택하거나 읽고 싶은 책에 담아 두세요.');
    const id = insert('plans', {
      user_id: uid, book_id: book.id, start_date: start, end_date: end, start_page: startPage, end_page: endPage,
      current_page: startPage - 1, next_date: start, created_at: nowIso(),
    });
    history({ id }, '계획 등록', `${startPage}~${endPage}쪽 · ${start} ~ ${end}`);
    run('DELETE FROM wishes WHERE user_id=? AND book_id=?', uid, book.id);
    recordActivity(uid, 'book_start', id, { book_id: book.id });
    syncUser(uid);
    return get('SELECT * FROM plans WHERE id=?', id);
  });
}

export function savePage(uid, planId, b) {
  syncUser(uid);
  return tx(() => {
    const p = get('SELECT * FROM plans WHERE id=? AND user_id=?', planId, uid);
    if (!p) throw notFound();
    const m = get('SELECT * FROM missions WHERE plan_id=? AND date=?', p.id, kstDate());
    if (!m || p.status !== 'active') {
      if (p.status === 'overdue') throw new AppError(409, '계획 기간이 끝났어요. 완료 예정일을 연장하면 이어서 기록할 수 있어요.', { code: 'EXTEND' });
      throw new AppError(409, p.status === 'done' ? '이미 완독한 책이에요.' : '아직 시작 전이거나 진행 중이 아닌 계획이에요.');
    }
    const page = asInt(b.page, '읽은 마지막 쪽', 0, 20000);
    if (page > p.end_page) throw bad(`목표 마지막 쪽(${p.end_page}쪽)을 넘을 수 없어요.`);
    if (page < m.goal_from - 1) throw bad(`이미 마감된 분량보다 앞쪽이에요. ${m.goal_from}쪽 이상을 입력하거나 정정을 신청해 주세요.`);
    if (page === p.current_page) throw bad('이미 저장된 쪽수예요. 더 읽은 마지막 쪽을 입력해 주세요.');
    if (page < p.current_page && !b.confirm) throw new AppError(409, `지금 기록(${p.current_page}쪽)보다 앞쪽이에요. 오늘 기록을 ${page}쪽으로 고칠까요?`, { code: 'CONFIRM_BACK' });
    const read = page - (m.goal_from - 1);
    update('missions', m.id, { actual_to: page, read_pages: read });
    const done = page === p.end_page;
    update('plans', p.id, { current_page: page, ...(done ? { status: 'done', finished_at: nowIso() } : {}) });
    const left = describe(schedule(page, p.end_page, addDays(m.date, 1), p.end_date));
    history(p, page < p.current_page ? '오늘 기록 수정' : '진도 저장', `${p.current_page}쪽 → ${page}쪽 · ${groupText(left)}`);
    if (done) {
      post(uid, { type: 'bonus_finish', amount: policy().finish, reason: '한 권 완독', key: `finish:${p.id}` });
      badge(uid, 'first_finish');
      recordActivity(uid, 'finish', p.id, { book_id: p.book_id });
    }
    const days = Math.max(0, diffDays(m.date, p.end_date));
    return {
      done, read, goal_met: page >= m.goal_to,
      message: done ? '마지막 쪽까지 읽었어요. 완독을 축하해요!'
        : days ? `오늘 읽은 ${read}쪽을 반영해 남은 ${days}일의 목표를 다시 계산했어요.`
          : `오늘 읽은 ${read}쪽을 저장했어요. 오늘이 계획의 마지막 날이에요.`,
    };
  });
}

export function editPlan(uid, planId, b) {
  syncUser(uid);
  return tx(() => {
    const p = get(`SELECT * FROM plans WHERE id=? AND user_id=? AND status IN ${OPEN}`, planId, uid);
    if (!p) throw notFound('수정할 수 있는 계획이 없어요.');
    const today = kstDate();
    const end = asDate(b.end_date ?? p.end_date, '완료 예정일');
    const endPage = asInt(b.end_page ?? p.end_page, '목표 마지막 쪽', 1, 20000);
    if (end < today || end < p.start_date) throw bad('완료 예정일은 오늘과 시작일 이후로 선택해 주세요.');
    if (diffDays(p.start_date, end) > 730) throw bad('계획 기간이 너무 길어요.');
    if (endPage <= p.current_page) throw bad(`이미 읽은 ${p.current_page}쪽보다 큰 쪽수를 입력해 주세요.`);
    const m = get('SELECT * FROM missions WHERE plan_id=? AND date=?', p.id, today);
    if (m && endPage < m.goal_to) throw bad(`오늘 목표(${m.goal_to}쪽)보다 작게 바꿀 수 없어요. 내일 다시 시도해 주세요.`);
    update('plans', p.id, {
      end_date: end, end_page: endPage, version: p.version + 1, status: 'active',
      next_date: p.next_date < today ? today : p.next_date,
    });
    history(p, end > p.end_date ? '기간 연장' : '계획 수정', `${p.end_date} → ${end}, ${p.end_page}쪽 → ${endPage}쪽`);
    syncUser(uid);
    return get('SELECT * FROM plans WHERE id=?', p.id);
  });
}

export function archivePlan(uid, planId) {
  syncUser(uid);
  return tx(() => {
    const p = get(`SELECT * FROM plans WHERE id=? AND user_id=? AND status IN ${OPEN}`, planId, uid);
    if (!p) throw notFound('보관할 수 있는 계획이 없어요.');
    const ms = all('SELECT * FROM missions WHERE plan_id=?', p.id);
    // 등록 당일, 아무 기록이 없으면 잘못 등록한 것으로 보고 미션까지 취소합니다.
    const fresh = ms.every((m) => !m.settled && !m.read_pages && !m.voice_id && kstDate(Date.parse(p.created_at)) === m.date);
    if (fresh) {
      run('DELETE FROM missions WHERE plan_id=?', p.id);
      run("DELETE FROM activities WHERE user_id=? AND type='book_start' AND ref=?", uid, p.id);
    }
    update('plans', p.id, { status: 'archived' });
    history(p, '계획 보관', fresh ? '등록 취소' : `${p.current_page}쪽에서 중단`);
    return { message: fresh ? '등록을 취소했어요.' : ms.some((m) => !m.settled) ? '계획을 보관했어요. 오늘 미션은 자정에 그대로 마감돼요.' : '계획을 보관했어요.' };
  });
}

/** 운영자 정정: 기존 원장은 그대로 두고 차액만 추가합니다. */
export function fixMission(id, { read_ok, voice_ok, exempt }, reason) {
  return tx(() => {
    const m = get('SELECT * FROM missions WHERE id=?', id);
    if (!m) throw notFound('미션을 찾을 수 없어요.');
    if (!m.settled) {
      if (!exempt) throw forbidden('아직 마감 전인 미션은 면제만 설정할 수 있어요.');
      update('missions', id, { exempt: 1 });
      return m;
    }
    const n = val("SELECT COUNT(*) FROM ledger WHERE mission_id=? AND type='mission_fix'", id);
    applyResult(m, !!read_ok, !!voice_ok, !!exempt, policy(m.policy_id), `정정: ${reason}`, `m${id}:fix${n}`);
    weekly(m.user_id, m.date, policy(m.policy_id));
    return m;
  });
}

const missionView = (m, today) => ({
  id: m.id, date: m.date, goal_from: m.goal_from, goal_to: m.goal_to, goal: m.goal_to - m.goal_from + 1, actual_to: m.actual_to,
  read_pages: m.read_pages, voice: !!m.voice_id, settled: !!m.settled, exempt: !!m.exempt, points: m.settled ? m.read_pts + m.voice_pts : null,
  read_state: m.exempt ? 'exempt' : m.actual_to >= m.goal_to ? 'done' : m.read_pages > 0 ? 'partial' : m.date < today ? 'missed' : 'todo',
});

export function calendar(uid, month) {
  const today = kstDate(), from = `${month}-01`, to = `${month}-31`;
  const days = all(`SELECT m.*, b.title FROM missions m JOIN plans p ON p.id=m.plan_id JOIN books b ON b.id=p.book_id
    WHERE m.user_id=? AND m.date BETWEEN ? AND ? ORDER BY m.date`, uid, from, to).map((m) => ({ ...missionView(m, today), title: m.title }));
  const p = openPlan(uid);
  let future = [];
  if (p?.status === 'active') {
    const title = val('SELECT title FROM books WHERE id=?', p.book_id);
    future = schedule(p.current_page, p.end_page, p.next_date, p.end_date).filter((d) => d.date >= from && d.date <= to)
      .map((d) => ({ date: d.date, goal_from: d.from, goal_to: d.to, goal: d.pages, future: true, title }));
  }
  const changes = all(`SELECT h.*, b.title FROM plan_history h JOIN plans p ON p.id=h.plan_id JOIN books b ON b.id=p.book_id
    WHERE p.user_id=? AND h.date BETWEEN ? AND ? ORDER BY h.id DESC LIMIT 100`, uid, from, to);
  return { month, today, days: [...days, ...future], history: changes };
}

export function planView(p) {
  if (!p) return null;
  const today = kstDate();
  const book = get('SELECT * FROM books WHERE id=?', p.book_id);
  const m = get('SELECT * FROM missions WHERE plan_id=? AND date=?', p.id, today);
  const upcoming = p.status === 'active' ? schedule(p.current_page, p.end_page, p.next_date, p.end_date) : [];
  const total = p.end_page - p.start_page + 1, read = p.current_page - p.start_page + 1;
  return {
    ...p, book, total, read, percent: Math.floor((read / total) * 100), pages_left: p.end_page - p.current_page,
    days_left: p.status === 'active' ? Math.max(0, diffDays(today > p.start_date ? today : p.start_date, p.end_date) + 1) : 0,
    mission: m ? missionView(m, today) : null, next: upcoming[0] || null, groups: describe(upcoming),
    reviewed: !!val("SELECT 1 FROM ledger WHERE key=?", `review:${p.id}`),
  };
}
