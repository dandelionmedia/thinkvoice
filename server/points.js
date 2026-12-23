import { get, insert, val, all, run } from './db.js';
import { nowIso, json } from './util.js';

export const DEFAULT_POLICY = {
  read_ok: 10, read_fail: -10, voice_ok: 20, voice_fail: -10, week: 50, finish: 100, review: 100,
  min_voice_sec: 10, review_min_sec: 30, max_voice_sec: 300, monthly_plans: 1,
  ai_minutes_free: 100, ai_minutes_plus: 300, ai_minutes_club: 300,
};
export function policy(id) {
  const r = id ? get('SELECT * FROM policies WHERE id=?', id) : get('SELECT * FROM policies ORDER BY id DESC LIMIT 1');
  if (r) return { ...DEFAULT_POLICY, ...json(r.data, {}), id: r.id };
  const nid = insert('policies', { data: JSON.stringify(DEFAULT_POLICY), reason: '초기 정책', created_at: nowIso() });
  return { ...DEFAULT_POLICY, id: nid };
}

export const balance = (uid) => val('SELECT balance FROM ledger WHERE user_id=? ORDER BY id DESC LIMIT 1', uid) ?? 0;

/** 원장 기록. key가 같으면 한 번만 기록되어 배치를 다시 돌려도 중복되지 않습니다. */
export function post(uid, { type, amount, reason, key, mission_id, mission_date }) {
  return insert('ledger', {
    user_id: uid, mission_id, mission_date, type, amount, reason, key, balance: balance(uid) + amount, created_at: nowIso(),
  }, true);
}
/** 표시 잔액은 0P 아래로 내려가지 않습니다. 조정 내역도 원장에 남깁니다. */
export function floorBalance(uid, key, date) {
  const b = balance(uid);
  if (b < 0) post(uid, { type: 'floor', amount: -b, reason: '잔액 0P 하한 조정', key, mission_date: date });
}

export const BADGES = {
  first_voice: { name: '첫 생각소리', desc: '첫 유효 녹음 제출' },
  steady_7: { name: '꾸준한 독서가', desc: '두 미션 7활성일 연속 달성' },
  first_finish: { name: '한 권의 여정', desc: '첫 계획 완독' },
  collector_30: { name: '생각 수집가', desc: '서로 다른 날짜의 유효 음성 30건' },
  together: { name: '함께 성장', desc: '챌린지 양쪽 미션 80% 이상 완료' },
};
export const badgesOf = (uid) => all('SELECT code, at FROM badges WHERE user_id=? ORDER BY at', uid)
  .map((b) => ({ ...b, ...BADGES[b.code] }));
export const grantBadge = (uid, code) => run('INSERT OR IGNORE INTO badges VALUES(?,?,?)', uid, code, nowIso()).changes > 0;
