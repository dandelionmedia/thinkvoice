// 공개 범위 판정, 활동 피드, 알림, 팔로우 (기획안 7·12장)
import { get, all, run, insert, val } from './db.js';
import { json, kstDate, nowIso, notFound, forbidden, bad } from './util.js';
import { badgesOf, BADGES } from './points.js';

export const DEFAULT_SETTINGS = {
  remind_on: true, remind: '20:00', notify_follow: true, notify_social: true,
  share_progress: false, share_finish: false, share_badges: false, share_rate: false, share_follows: false, rank: false,
};
export const settingsOf = (u) => ({ ...DEFAULT_SETTINGS, ...json(u.settings, {}) });
const setting = (col, key) => `COALESCE(json_extract(${col}.settings,'$.${key}'),${DEFAULT_SETTINGS[key] ? 1 : 0})=1`;
export const sqlSetting = setting;

const MEMBER = (c, u) => `EXISTS(SELECT 1 FROM challenge_members cm WHERE cm.challenge_id=${c} AND cm.user_id=${u} AND cm.left_at IS NULL)`;
export const NOT_BLOCKED = (u) => `NOT EXISTS(SELECT 1 FROM blocks bl WHERE (bl.user_id=:me AND bl.target=${u}) OR (bl.user_id=${u} AND bl.target=:me))`;
/** 다른 회원에게 보이는 생각소리 조건. 목록·검색·재생·저장·알림이 모두 이 조건 하나를 씁니다. (v=voices, u=작성자, :me=보는 회원) */
export const SHARED = `(v.deleted_at IS NULL AND v.hidden=0 AND u.status='active' AND ${NOT_BLOCKED('v.user_id')}
  AND (v.visibility='public' OR (v.visibility='challenge' AND ${MEMBER('v.challenge_id', ':me')} AND ${MEMBER('v.challenge_id', 'v.user_id')})))`;
export const VISIBLE = `(v.deleted_at IS NULL AND (v.user_id=:me OR ${SHARED}))`;

export const CARD = `SELECT v.*, u.nickname, u.avatar, b.title book_title, b.author book_author, b.cover, b.work_key, b.publisher,
  (SELECT COUNT(*) FROM likes l JOIN users lu ON lu.id=l.user_id AND lu.status='active' WHERE l.voice_id=v.id) likes,
  (SELECT COUNT(*) FROM comments c JOIN users cu ON cu.id=c.user_id AND cu.status='active' WHERE c.voice_id=v.id AND c.hidden=0) comments,
  EXISTS(SELECT 1 FROM likes l WHERE l.voice_id=v.id AND l.user_id=:me) liked,
  EXISTS(SELECT 1 FROM saves s WHERE s.voice_id=v.id AND s.user_id=:me) saved,
  EXISTS(SELECT 1 FROM follows f WHERE f.follower=:me AND f.followee=v.user_id) following,
  (SELECT MAX(p.current_page) FROM plans p WHERE p.user_id=:me AND p.book_id=v.book_id) my_page,
  EXISTS(SELECT 1 FROM plans p JOIN books pb ON pb.id=p.book_id WHERE p.user_id=:me AND pb.work_key=b.work_key AND p.status IN ('active','overdue')) my_work
  FROM voices v JOIN users u ON u.id=v.user_id LEFT JOIN books b ON b.id=v.book_id`;

export function voiceView(v, me) {
  const mine = v.user_id === me;
  let warn = '';
  if (!mine) {
    if (v.spoiler) warn = '작성자가 스포일러를 표시한 생각소리예요.';
    else if (v.my_page != null && v.page_to > v.my_page) warn = `내가 읽은 ${v.my_page}쪽 뒤의 내용(${v.page_to}쪽까지)이 담겨 있어요.`;
    else if (v.my_page == null && v.my_work) warn = '같은 책의 다른 판본이에요. 아직 읽지 않은 내용이 있을 수 있어요.';
  }
  return {
    id: v.id, user_id: v.user_id, nickname: v.nickname, avatar: v.avatar, mine, kind: v.kind, title: v.title,
    book_id: v.book_id, book_title: v.book_title, book_author: v.book_author, publisher: v.publisher, cover: v.cover, page_from: v.page_from, page_to: v.page_to,
    duration: v.duration, summary: v.summary, keywords: json(v.keywords, []), idea: mine ? v.idea : '', ai_status: mine ? v.ai_status : 'done', ai_source: v.ai_source,
    ai_edited: !!v.ai_edited, visibility: v.visibility, challenge_id: v.challenge_id, spoiler: !!v.spoiler, share_transcript: !!v.share_transcript,
    transcript: mine || v.share_transcript ? v.transcript : null, transcript_source: mine ? v.transcript_source : undefined,
    hidden: mine ? !!v.hidden : undefined, hidden_reason: mine ? v.hidden_reason : undefined, mission_id: mine ? v.mission_id : undefined,
    created_at: v.created_at, record_date: v.record_date, likes: v.likes, comments: v.comments, plays: v.plays, liked: !!v.liked, saved: !!v.saved,
    following: !!v.following, warn, audio: `/api/voices/${v.id}/audio`,
  };
}
export function visibleVoice(id, me) {
  const v = get(`${CARD} WHERE v.id=:id AND ${VISIBLE}`, { id, me });
  if (!v) throw notFound('볼 수 없는 생각소리예요. 비공개로 바뀌었거나 삭제되었을 수 있어요.');
  return v;
}
export const isBlocked = (a, b) => !!val('SELECT 1 FROM blocks WHERE (user_id=? AND target=?) OR (user_id=? AND target=?)', a, b, b, a);

export function assertActive(user) {
  if (user.status !== 'active') throw forbidden('이용이 제한된 계정이라 공개 활동을 할 수 없어요. 내 독서 기록은 계속 이용할 수 있어요.');
}

export function notify(uid, { key, type, actor, voice_id, activity_id, text, link }) {
  return insert('notifications', { user_id: uid, key, type, actor, voice_id, activity_id, text, link, created_at: nowIso() }, true);
}
export function notifySocial(uid, actor, n) {
  if (uid === actor || isBlocked(uid, actor)) return;
  const u = get('SELECT * FROM users WHERE id=?', uid);
  if (u && settingsOf(u).notify_social) notify(uid, { ...n, actor });
}

const ACT_TEXT = {
  voice: '새 생각소리를 공유했어요', book_start: '새 책을 읽기 시작했어요', finish: '책 한 권을 완독했어요',
  badge: '배지를 받았어요', challenge: '챌린지를 완주했어요',
};
const ACT_SETTING = { book_start: 'share_progress', finish: 'share_finish', badge: 'share_badges', challenge: 'share_rate' };

/** 활동은 항상 기록하고, 보여줄지는 조회 시점의 공개 설정으로 판단합니다. */
export function recordActivity(uid, type, ref, { voice_id, book_id, text, reshare } = {}) {
  const at = nowIso();
  let act = get('SELECT * FROM activities WHERE user_id=? AND type=? AND ref=?', uid, type, ref);
  if (act) {
    if (!reshare) return;
    run('UPDATE activities SET updated=1, sort_at=? WHERE id=?', at, act.id);
  } else {
    const id = insert('activities', { user_id: uid, type, ref, voice_id, book_id, text, created_at: at, sort_at: at });
    act = { id };
  }
  const me = get('SELECT * FROM users WHERE id=?', uid);
  if (ACT_SETTING[type] && !settingsOf(me)[ACT_SETTING[type]]) return;
  const v = voice_id && get('SELECT * FROM voices WHERE id=?', voice_id);
  for (const f of all('SELECT u.* FROM follows f JOIN users u ON u.id=f.follower WHERE f.followee=? AND f.muted=0 AND u.status<>?', uid, 'withdrawn')) {
    if (!settingsOf(f).notify_follow || isBlocked(uid, f.id)) continue;
    if (v?.visibility === 'challenge' && !val(`SELECT ${MEMBER('?', '?')}`, v.challenge_id, f.id)) continue;
    notify(f.id, {
      key: reshare ? `act:${act.id}:${kstDate()}` : `act:${act.id}`, type: 'follow_new', actor: uid, voice_id, activity_id: act.id,
      text: `${me.nickname} 님이 ${reshare ? '생각소리를 고쳐 다시 공유했어요' : ACT_TEXT[type]}`, link: voice_id ? `/voice/${voice_id}` : `/u/${uid}`,
    });
  }
}

const actVisible = `(CASE a.type WHEN 'voice' THEN ${VISIBLE}
  WHEN 'book_start' THEN (a.user_id=:me OR ${setting('u', 'share_progress')})
  WHEN 'finish' THEN (a.user_id=:me OR ${setting('u', 'share_finish')})
  WHEN 'badge' THEN (a.user_id=:me OR ${setting('u', 'share_badges')})
  ELSE (a.user_id=:me OR ${setting('u', 'share_rate')}) END)`;

export function feed(me, { tab = 'all', offset = 0, user, limit = 20 }) {
  const p = { me, limit, offset };
  let where = `u.status='active' AND ${NOT_BLOCKED('a.user_id')} AND (a.type<>'voice' OR v.visibility<>'private') AND ${actVisible}`;
  if (tab === 'following') where += ' AND EXISTS(SELECT 1 FROM follows f WHERE f.follower=:me AND f.followee=a.user_id)';
  if (tab === 'book') where += ` AND b.work_key IN (SELECT b2.work_key FROM plans p2 JOIN books b2 ON b2.id=p2.book_id WHERE p2.user_id=:me AND p2.status IN ('active','overdue','done'))`;
  if (user) { where += ' AND a.user_id=:user'; p.user = user; }
  const rows = all(`SELECT a.*, u.nickname, u.avatar, b.title book_title, b.author book_author, b.cover FROM activities a JOIN users u ON u.id=a.user_id
    LEFT JOIN voices v ON v.id=a.voice_id LEFT JOIN books b ON b.id=COALESCE(a.book_id, v.book_id)
    WHERE ${where} ORDER BY a.sort_at DESC, a.id DESC LIMIT :limit OFFSET :offset`, p);
  return rows.map((a) => ({
    id: a.id, type: a.type, user_id: a.user_id, nickname: a.nickname, avatar: a.avatar, at: a.sort_at, updated: !!a.updated, book_id: a.book_id,
    book_title: a.book_title, book_author: a.book_author, cover: a.cover,
    text: a.type === 'badge' ? `‘${BADGES[a.text]?.name || '실천'}’ ${ACT_TEXT.badge}` : a.type === 'challenge' ? `‘${a.text}’ ${ACT_TEXT.challenge}` : ACT_TEXT[a.type],
    voice: a.voice_id ? voiceView(visibleVoice(a.voice_id, me), me) : null,
  }));
}

const NOTI_FROM = `FROM notifications n LEFT JOIN voices v ON v.id=n.voice_id LEFT JOIN users u ON u.id=v.user_id
  LEFT JOIN users ac ON ac.id=n.actor LEFT JOIN activities a ON a.id=n.activity_id
  WHERE n.user_id=:me AND (n.voice_id IS NULL OR ${VISIBLE}) AND (n.actor IS NULL OR (ac.status='active' AND ${NOT_BLOCKED('n.actor')}))
  AND (n.type<>'follow_new' OR (EXISTS(SELECT 1 FROM follows f WHERE f.follower=:me AND f.followee=n.actor)
    AND (CASE a.type WHEN 'book_start' THEN ${setting('ac', 'share_progress')} WHEN 'finish' THEN ${setting('ac', 'share_finish')}
      WHEN 'badge' THEN ${setting('ac', 'share_badges')} WHEN 'challenge' THEN ${setting('ac', 'share_rate')} ELSE 1 END)))`;
export const notifications = (me) => all(`SELECT n.*, ac.nickname, ac.avatar ${NOTI_FROM} ORDER BY n.id DESC LIMIT 60`, { me });
export const unreadCount = (me) => val(`SELECT COUNT(*) ${NOTI_FROM} AND n.read=0`, { me });

export function follow(me, id, on) {
  if (me.id === id) throw bad('나 자신은 팔로우할 수 없어요.');
  if (!on) return run('DELETE FROM follows WHERE follower=? AND followee=?', me.id, id);
  assertActive(me);
  const t = get("SELECT * FROM users WHERE id=? AND status='active'", id);
  if (!t || isBlocked(me.id, id)) throw notFound('팔로우할 수 없는 회원이에요.');
  if (insert('follows', { follower: me.id, followee: id, created_at: nowIso() }, true)) {
    notifySocial(id, me.id, { key: `follow:${me.id}`, type: 'follow', text: `${me.nickname} 님이 팔로우하기 시작했어요`, link: `/u/${me.id}` });
  }
}

export function profile(me, id) {
  const u = get("SELECT * FROM users WHERE id=? AND status='active'", id);
  if (!u || isBlocked(me, id)) throw notFound('볼 수 없는 회원이에요.');
  const s = settingsOf(u), self = me === id;
  const out = {
    id: u.id, nickname: u.nickname, avatar: u.avatar, bio: u.bio, self, following: !!val('SELECT 1 FROM follows WHERE follower=? AND followee=?', me, id),
    muted: !!val('SELECT muted FROM follows WHERE follower=? AND followee=?', me, id),
    voices: val(`SELECT COUNT(*) FROM voices v JOIN users u ON u.id=v.user_id WHERE v.user_id=:id AND v.visibility<>'private' AND ${SHARED}`, { id, me }),
  };
  if (self || s.share_follows) {
    out.followers = val("SELECT COUNT(*) FROM follows f JOIN users u ON u.id=f.follower WHERE f.followee=? AND u.status='active'", id);
    out.followings = val("SELECT COUNT(*) FROM follows f JOIN users u ON u.id=f.followee WHERE f.follower=? AND u.status='active'", id);
  }
  if (self || s.share_progress) {
    const p = get("SELECT p.*, b.title, b.author, b.cover FROM plans p JOIN books b ON b.id=p.book_id WHERE p.user_id=? AND p.status IN ('active','overdue')", id);
    out.reading = p ? { title: p.title, author: p.author, cover: p.cover, percent: Math.floor(((p.current_page - p.start_page + 1) / (p.end_page - p.start_page + 1)) * 100) } : null;
  }
  if (self || s.share_finish) out.finished = val("SELECT COUNT(*) FROM plans WHERE user_id=? AND status='done'", id);
  if (self || s.share_rate) out.rate = get('SELECT COUNT(*) days, COALESCE(SUM(read_ok AND voice_ok),0) both FROM missions WHERE user_id=? AND settled=1 AND exempt=0', id);
  if (self || s.share_badges) out.badges = badgesOf(id);
  return out;
}

export function followList(me, id, kind, q = '') {
  const u = get("SELECT * FROM users WHERE id=? AND status='active'", id);
  if (!u || isBlocked(me, id) || (me !== id && !settingsOf(u).share_follows)) throw forbidden('이 회원의 목록은 공개되어 있지 않아요.');
  const [a, b] = kind === 'followers' ? ['f.follower', 'f.followee'] : ['f.followee', 'f.follower'];
  return all(`SELECT u.id, u.nickname, u.avatar, u.bio, ${kind === 'followings' ? 'f.muted' : '0 muted'},
    EXISTS(SELECT 1 FROM follows x WHERE x.follower=:me AND x.followee=u.id) following
    FROM follows f JOIN users u ON u.id=${a} WHERE ${b}=:id AND u.status='active' AND ${NOT_BLOCKED('u.id')} AND instr(u.nickname,:q)>0 ORDER BY f.created_at DESC LIMIT 200`, { me, id, q });
}

/** 같은 책·같은 키워드를 공유한 공개 회원 추천 */
export function suggest(me) {
  const keys = new Set(all('SELECT keywords FROM voices WHERE user_id=? AND deleted_at IS NULL', me).flatMap((v) => json(v.keywords, [])));
  const works = new Set(all('SELECT b.work_key FROM plans p JOIN books b ON b.id=p.book_id WHERE p.user_id=?', me).map((b) => b.work_key));
  const m = new Map();
  for (const v of all(`${CARD} WHERE v.user_id<>:me AND v.visibility='public' AND ${SHARED} ORDER BY v.id DESC LIMIT 300`, { me })) {
    if (v.following) continue;
    const r = m.get(v.user_id) || { id: v.user_id, nickname: v.nickname, avatar: v.avatar, score: 0, common: new Set(), n: 0 };
    r.n++;
    if (works.has(v.work_key)) { r.score += 3; r.common.add(v.book_title); }
    for (const k of json(v.keywords, [])) if (keys.has(k)) { r.score++; r.common.add('#' + k); }
    m.set(v.user_id, r);
  }
  return [...m.values()].sort((a, b) => b.score - a.score || b.n - a.n).slice(0, 5).map((r) => ({ ...r, common: [...r.common].slice(0, 3) }));
}
