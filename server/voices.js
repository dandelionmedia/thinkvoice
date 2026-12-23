import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { audioDir, get, all, run, insert, update, tx, val } from './db.js';
import { AppError, bad, asText, asInt, json, kstDate, like, norm, notFound, nowIso, oneOf, sha256, token, isDate } from './util.js';
import { policy, post } from './points.js';
import { syncUser, todayMission, openPlan, awardBadge } from './missions.js';
import { CARD, SHARED, assertActive, recordActivity, voiceView, visibleVoice } from './social.js';
import { enqueue } from './ai.js';

const EXT = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };
/** 확장자나 브라우저가 보낸 형식을 믿지 않고 파일 앞부분으로 판별합니다. */
export function sniffAudio(b) {
  const s = b.subarray(0, 12).toString('latin1');
  if (b.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm';
  if (s.startsWith('OggS')) return 'audio/ogg';
  if (s.slice(4, 8) === 'ftyp') return 'audio/mp4';
  if (s.startsWith('ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WAVE') return 'audio/wav';
  return null;
}

/** 검색 색인: 본인용(원문 포함)과 공개용(원문은 별도 동의 시에만) */
export function reindex(id) {
  const v = get('SELECT v.*, b.title bt, b.author ba, b.isbn FROM voices v LEFT JOIN books b ON b.id=v.book_id WHERE v.id=?', id);
  const base = [v.title, v.bt, v.ba, v.isbn, ...json(v.keywords, []), v.summary];
  update('voices', id, {
    idx_all: norm([...base, v.transcript, v.idea].join(' ')),
    idx_pub: v.visibility === 'private' ? '' : norm([...base, v.share_transcript ? v.transcript : ''].join(' ')),
  });
}

function visibility(user, b) {
  const vis = oneOf(b.visibility || 'private', ['private', 'challenge', 'public'], '공개 범위');
  if (vis === 'private') return { visibility: vis, challenge_id: null };
  assertActive(user);
  if (vis === 'public') return { visibility: vis, challenge_id: null };
  const cid = asInt(b.challenge_id, '챌린지', 1, 1e12);
  if (!val('SELECT 1 FROM challenge_members WHERE challenge_id=? AND user_id=? AND left_at IS NULL', cid, user.id)) throw bad('참여 중인 챌린지를 선택해 주세요.');
  return { visibility: vis, challenge_id: cid };
}

export function saveVoice(user, buf, b) {
  const p = policy(), uid = user.id;
  if (!buf?.length || buf.length < 100) throw bad('녹음된 소리가 없어요. 다시 녹음해 주세요.');
  const mime = sniffAudio(buf);
  if (!mime) throw bad('지원하지 않는 파일이에요. mp3, m4a, wav, webm, ogg 파일을 올려 주세요.');
  const duration = Math.round(Number(b.duration));
  if (!(duration > 0)) throw bad('음성 길이를 확인할 수 없어요. 다른 파일로 시도해 주세요.');
  if (duration > p.max_voice_sec + 5) throw bad(`음성은 최대 ${p.max_voice_sec / 60}분까지 올릴 수 있어요.`);
  let kind = oneOf(b.kind || 'mission', ['mission', 'free', 'review'], '기록 종류');
  const vis = visibility(user, b);
  syncUser(uid);
  const sha = sha256(buf);
  if (val('SELECT 1 FROM voices WHERE user_id=? AND sha=?', uid, sha)) throw new AppError(409, '이미 제출한 음성과 같은 파일이에요.');

  const m = todayMission(uid);
  let plan = m ? get('SELECT * FROM plans WHERE id=?', m.plan_id) : openPlan(uid);
  if (kind === 'mission') {
    if (!m || m.voice_id) kind = 'free';
    else if (duration < p.min_voice_sec) throw bad(`오늘의 생각소리는 ${p.min_voice_sec}초 이상 녹음해 주세요.`);
  }
  if (kind === 'review') {
    plan = get("SELECT * FROM plans WHERE id=? AND user_id=? AND status='done'", asInt(b.plan_id, '완독한 책', 1, 1e12), uid);
    if (!plan) throw bad('완독한 책에만 종합 서평을 남길 수 있어요.');
    if (duration < p.review_min_sec) throw bad(`종합 서평은 ${p.review_min_sec}초 이상 녹음해 주세요.`);
  }
  const book = plan && get('SELECT * FROM books WHERE id=?', plan.book_id);
  const from = kind === 'review' ? plan.start_page : m && m.read_pages > 0 ? m.goal_from : null;
  const to = kind === 'review' ? plan.end_page : m && m.read_pages > 0 ? m.actual_to : plan?.current_page || null;
  const transcript = asText(b.transcript, '음성 원문', 20000);
  const title = asText(b.title, '제목', 80) || (kind === 'review' ? `『${book.title}』 완독 서평` : from ? `${from}~${to}쪽을 읽고` : `${kstDate().slice(5).replace('-', '월 ')}일의 생각`);
  const file = `${token(18)}.${EXT[mime]}`;
  fs.writeFileSync(path.join(audioDir, file), buf);
  try {
    const out = tx(() => {
      const at = nowIso();
      const id = insert('voices', {
        user_id: uid, plan_id: plan?.id, book_id: plan?.book_id, mission_id: kind === 'mission' ? m.id : null, kind, file, mime, size: buf.length, duration, sha, title,
        page_from: from, page_to: to, transcript, transcript_source: transcript ? 'browser' : '', ...vis,
        spoiler: b.spoiler === '1' || b.spoiler === true, share_transcript: b.share_transcript === '1' || b.share_transcript === true,
        record_date: kstDate(), created_at: at, shared_at: vis.visibility === 'private' ? null : at,
      });
      let message = '생각소리를 보관함에 저장했어요.';
      if (kind === 'mission') {
        update('missions', m.id, { voice_id: id, voice_at: at });
        message = m.read_pages > 0 ? '오늘의 생각소리를 제출했어요.' : '생각소리를 받았어요. 오늘 1쪽 이상 읽고 기록하면 미션으로 인정돼요.';
      }
      if (kind === 'review' && post(uid, { type: 'bonus_review', amount: p.review, reason: '완독 종합 음성 서평', key: `review:${plan.id}` })) message = `완독 서평을 저장하고 ${p.review}P를 받았어요.`;
      if (duration >= p.min_voice_sec) awardBadge(uid, 'first_voice');
      if (val('SELECT COUNT(DISTINCT record_date) FROM voices WHERE user_id=? AND duration>=? AND deleted_at IS NULL', uid, p.min_voice_sec) >= 30) awardBadge(uid, 'collector_30');
      reindex(id);
      if (vis.visibility !== 'private') recordActivity(uid, 'voice', id, { voice_id: id });
      return { id, message };
    });
    enqueue(out.id);
    return out;
  } catch (e) {
    fs.rmSync(path.join(audioDir, file), { force: true });
    throw e;
  }
}

const own = (uid, id) => get('SELECT * FROM voices WHERE id=? AND user_id=? AND deleted_at IS NULL', id, uid) || (() => { throw notFound(); })();

export function editVoice(user, id, b) {
  return tx(() => {
    const v = own(user.id, id), r = {};
    if ('title' in b) r.title = asText(b.title, '제목', 80, true);
    if ('summary' in b) { r.summary = asText(b.summary, '요약', 1000); r.ai_edited = 1; }
    if ('idea' in b) r.idea = asText(b.idea, '실행 아이디어', 300);
    if ('keywords' in b) {
      if (!Array.isArray(b.keywords)) throw bad('키워드를 확인해 주세요.');
      r.keywords = JSON.stringify([...new Set(b.keywords.map((k) => asText(k, '키워드', 20).replace(/^#/, '')).filter(Boolean))].slice(0, 10));
    }
    if ('transcript' in b && b.transcript !== v.transcript) { r.transcript = asText(b.transcript, '음성 원문', 20000); r.transcript_source = 'manual'; }
    if ('spoiler' in b) r.spoiler = !!b.spoiler;
    if ('share_transcript' in b) r.share_transcript = !!b.share_transcript;
    if ('visibility' in b) {
      Object.assign(r, visibility(user, b));
      if (r.visibility !== 'private' && v.hidden) throw bad('운영자가 숨긴 생각소리는 공개할 수 없어요. 문의에서 이의를 신청해 주세요.');
    }
    update('voices', id, r);
    reindex(id);
    const opened = r.visibility && r.visibility !== 'private';
    if (opened && !v.shared_at) {
      update('voices', id, { shared_at: nowIso() });
      recordActivity(user.id, 'voice', id, { voice_id: id });
    } else if (b.reshare && (r.visibility || v.visibility) !== 'private') {
      assertActive(user);
      recordActivity(user.id, 'voice', id, { voice_id: id, reshare: true });
    }
    return voiceView(visibleVoice(id, user.id), user.id);
  });
}

export function deleteVoice(id) {
  const v = get('SELECT * FROM voices WHERE id=?', id);
  tx(() => {
    // 제출 사실(missions.voice_id)과 확정 점수는 남기고 내용과 파일, 색인을 지웁니다.
    update('voices', id, { deleted_at: nowIso(), transcript: '', summary: '', keywords: '[]', idea: '', idx_all: '', idx_pub: '', title: '', visibility: 'private' });
    for (const t of ['likes', 'saves', 'comments', 'notifications', 'activities']) run(`DELETE FROM ${t} WHERE voice_id=?`, id);
  });
  fs.rmSync(path.join(audioDir, v.file), { force: true });
}
export const deleteOwnVoice = (uid, id) => { own(uid, id); deleteVoice(id); };

export function retryAi(user, id) {
  const v = own(user.id, id);
  if (!v.transcript && !config.stt.key) throw bad('먼저 말한 내용을 글로 입력해 주세요.');
  update('voices', id, { ai_status: 'pending' });
  enqueue(id);
}

export function searchVoices(me, { tab = 'mine', q = '', book, work, from, to, len, sort, challenge, keyword, offset = 0, limit = 20 }) {
  const p = { me };
  let w = tab === 'mine' ? 'v.user_id=:me AND v.deleted_at IS NULL' : `v.user_id<>:me AND v.visibility<>'private' AND ${SHARED}`;
  const idx = tab === 'mine' ? 'v.idx_all' : 'v.idx_pub';
  const words = q.split(/\s+/).map(norm).filter(Boolean).slice(0, 6);
  words.forEach((x, i) => {
    p['q' + i] = like(x);
    w += ` AND (${idx} LIKE :q${i} ESCAPE '\\'${tab === 'mine' ? '' : ` OR lower(u.nickname) LIKE :q${i} ESCAPE '\\'`})`;
  });
  if (keyword) { w += ' AND EXISTS(SELECT 1 FROM json_each(v.keywords) WHERE value=:kw)'; p.kw = keyword; }
  if (book) { w += ' AND v.book_id=:book'; p.book = Number(book) || 0; }
  if (work) { w += ' AND b.work_key=:work'; p.work = work; }
  if (challenge) { w += ' AND v.challenge_id=:ch'; p.ch = Number(challenge) || 0; }
  if (isDate(from)) { w += ' AND v.record_date>=:from'; p.from = from; }
  if (isDate(to)) { w += ' AND v.record_date<=:to'; p.to = to; }
  if (len === 'short') w += ' AND v.duration<60';
  if (len === 'mid') w += ' AND v.duration BETWEEN 60 AND 180';
  if (len === 'long') w += ' AND v.duration>180';
  let order = 'v.created_at DESC';
  if (sort === 'likes') order = 'likes DESC, v.created_at DESC';
  else if (words.length && sort !== 'new') order = `(CASE WHEN lower(replace(v.keywords,' ','')) LIKE :q0 ESCAPE '\\' THEN 2 ELSE 0 END)+(CASE WHEN lower(replace(b.title,' ','')) LIKE :q0 ESCAPE '\\' THEN 3 ELSE 0 END) DESC, v.created_at DESC`;
  const total = val(`SELECT COUNT(*) FROM voices v JOIN users u ON u.id=v.user_id LEFT JOIN books b ON b.id=v.book_id WHERE ${w}`, p);
  const rows = all(`${CARD} WHERE ${w} ORDER BY ${order} LIMIT :limit OFFSET :offset`, { ...p, limit, offset });
  return { total, items: rows.map((v) => voiceView(v, me)) };
}

/** 공개 정보에서만 만드는 자동완성 */
export function suggestTerms(me, q) {
  const n = norm(q);
  if (!n) return [];
  const out = new Map();
  for (const v of all(`${CARD} WHERE (v.user_id=:me OR v.visibility='public') AND (v.user_id=:me OR ${SHARED}) AND v.deleted_at IS NULL ORDER BY v.id DESC LIMIT 500`, { me })) {
    if (norm(v.book_title).includes(n)) out.set(v.book_title, '도서');
    for (const k of json(v.keywords, [])) if (norm(k).includes(n)) out.set(k, '키워드');
    if (v.user_id !== me && norm(v.nickname).includes(n)) out.set(v.nickname, '회원');
  }
  return [...out].slice(0, 8).map(([text, type]) => ({ text, type }));
}
