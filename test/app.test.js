// 기획안 16~17장 인수 기준 검증
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-'));
Object.assign(process.env, { DATA_DIR: dir, DEV_LOGIN: '1', ADMIN_EMAILS: 'boss@test.kr', ADMIN_MFA: 'on', NODE_ENV: 'test' });
for (const k of ['ANTHROPIC_API_KEY', 'STT_API_KEY', 'BASE_URL', 'DEMO_MODE']) process.env[k] = '';
const { clock } = await import('../server/config.js');
const { createServer } = await import('../server/app.js');
const { schedule, describe: groups } = await import('../server/planner.js');
const { get, all, val, run, insert } = await import('../server/db.js');
const { addDays } = await import('../server/util.js');
const { tick } = await import('../server/community.js');
const { totpAt } = await import('../server/auth.js');
const { basicAnalyze } = await import('../server/ai.js');

let base, server;
const setDay = (d, t = '10:00') => { const ms = Date.parse(`${d}T${t}:00+09:00`); clock.now = () => ms; };
before(async () => { server = createServer().listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); server.closeAllConnections(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows는 열린 DB 파일을 지우지 못합니다. 임시 폴더라 남아도 괜찮습니다. */ } });

function client() {
  let jar = {};
  const call = async (method, url, body, headers = {}) => {
    const form = body instanceof FormData;
    const r = await fetch(base + url, { method, redirect: 'manual', headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(form ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body ? (form ? body : JSON.stringify(body)) : undefined });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar[k] = v; }
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  return { call, get: (u, h) => call('GET', u, null, h), post: (u, b = {}) => call('POST', u, b), patch: (u, b) => call('PATCH', u, b), put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u) };
}
async function member(nickname, email = `${nickname}@test.kr`) {
  const c = client();
  const { body: { dev_code } } = await c.post('/api/auth/email', { email });
  assert.equal((await c.post('/api/auth/email/verify', { email, code: dev_code })).body.signup, true);
  assert.equal((await c.post('/api/auth/signup', { nickname, terms: true, privacy: true })).status, 200);
  c.id = (await c.get('/api/me')).body.id;
  return c;
}
let seq = 0;
function wav(extra = {}) {
  const b = Buffer.alloc(2044); b.write('RIFF'); b.write('WAVE', 8); b.writeInt32LE(++seq, 100);
  const f = new FormData();
  f.append('file', new Blob([b], { type: 'audio/wav' }), 'a.wav');
  for (const [k, v] of Object.entries({ duration: 60, kind: 'mission', ...extra })) f.append(k, String(v));
  return f;
}
async function withPlan(name, pages = 427, start = '2026-11-01', end = '2026-11-30') {
  setDay(start);
  const c = await member(name);
  const b = (await c.post('/api/books', { provider: 'manual', title: '1984', author: '조지 오웰', pages })).body;
  const p = await c.post('/api/plans', { book_id: b.id, start_date: start, end_date: end, start_page: 1, end_page: pages });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  c.plan = p.body.id; c.book = b.id;
  return c;
}
const today = async (c) => (await c.get('/api/home')).body.plan;

test('기획안 4장 표: 427쪽/30일 배정과 재조정', () => {
  const g = (cur, from) => groups(schedule(cur, 427, from, '2026-11-30')).map((x) => [x.days, x.pages]);
  assert.deepEqual(g(0, '2026-11-01'), [[7, 15], [23, 14]]);
  assert.deepEqual(g(15, '2026-11-02'), [[6, 15], [23, 14]]);
  assert.deepEqual(g(5, '2026-11-02'), [[16, 15], [13, 14]]);
  assert.deepEqual(g(0, '2026-11-02'), [[21, 15], [8, 14]]);
  assert.deepEqual(g(25, '2026-11-02'), [[25, 14], [4, 13]]);
  for (const [r, d] of [[427, 30], [3, 10], [1, 1], [999, 31]]) assert.equal(schedule(0, r, '2026-01-01', addDays('2026-01-01', d - 1)).reduce((s, x) => s + x.pages, 0), r);
});

test('가입: 재로그인 시 같은 회원, 잘못된 코드·중복 닉네임 차단', async () => {
  const a = await member('재방문');
  const again = client(), email = '재방문@test.kr';
  const code = (await again.post('/api/auth/email', { email })).body.dev_code;
  assert.equal((await again.post('/api/auth/email/verify', { email, code: code === '000000' ? '111111' : '000000' })).status, 400);
  assert.equal((await again.post('/api/auth/email/verify', { email, code })).body.ok, true);
  assert.equal((await again.get('/api/me')).body.id, a.id);
  const dup = client(); const c2 = (await dup.post('/api/auth/email', { email: 'x@test.kr' })).body.dev_code;
  await dup.post('/api/auth/email/verify', { email: 'x@test.kr', code: c2 });
  assert.equal((await dup.post('/api/auth/signup', { nickname: '재방문', terms: true, privacy: true })).status, 409);
  assert.equal((await a.del('/api/me/accounts/email')).status, 400, '마지막 로그인 수단 해제 차단');
  assert.equal((await client().get('/api/home')).status, 401);
  assert.equal((await a.call('PATCH', '/api/me', { bio: 'x' }, { origin: 'https://evil.example' })).status, 403);
});

test('일일 결과 네 가지 점수와 진도 재조정', async () => {
  const c = await withPlan('점수확인');
  assert.equal((await today(c)).mission.goal, 15);
  await c.post(`/api/plans/${c.plan}/page`, { page: 15 });
  assert.equal((await c.post('/api/voices', wav())).status, 200);           // 1일 +30
  setDay('2026-11-02'); assert.equal((await today(c)).mission.goal, 15);
  await c.post(`/api/plans/${c.plan}/page`, { page: 30 });                    // 2일 0
  setDay('2026-11-03'); await today(c);
  await c.post(`/api/plans/${c.plan}/page`, { page: 31 });
  await c.post('/api/voices', wav());                                         // 3일 +10
  setDay('2026-11-05');                                                       // 4일 -20 (접속 없이 지나감)
  const h = await today(c);
  assert.deepEqual(all('SELECT read_pts+voice_pts n FROM missions WHERE user_id=? AND settled=1 ORDER BY date', c.id).map((x) => x.n), [30, 0, 10, -20]);
  assert.equal(h.mission.goal_from, 32, '읽은 다음 쪽부터');
  assert.equal(h.mission.goal, Math.ceil((427 - 31) / 26));
  assert.equal((await c.get('/api/points')).body.balance, 20);
  const n = val('SELECT COUNT(*) FROM ledger'); tick(); tick();
  assert.equal(val('SELECT COUNT(*) FROM ledger'), n, '배치 재실행 시 중복 없음');
});

test('잔액은 0P 아래로 내려가지 않지만 경쟁 점수는 음수를 유지', async () => {
  const c = await withPlan('하한확인');
  setDay('2026-11-04'); await today(c);
  assert.equal((await c.get('/api/points')).body.balance, 0);
  assert.equal((await c.get('/api/ranking')).body.mine.score, -60);
  assert.equal(val("SELECT SUM(amount) FROM ledger WHERE user_id=? AND type='floor'", c.id), 60);
});

test('독서 없이 녹음하면 음성 점수 없음, 같은 파일 재제출 차단', async () => {
  const c = await withPlan('음성만');
  const f = wav(); assert.equal((await c.post('/api/voices', f)).status, 200);
  assert.equal((await c.post('/api/voices', f)).status, 409);
  assert.equal((await c.post('/api/voices', wav({ duration: 400 }))).status, 400);
  const bogus = new FormData(); bogus.append('file', new Blob(['<html>'.padEnd(300)])); bogus.append('duration', '30');
  assert.equal((await c.post('/api/voices', bogus)).status, 400);
  setDay('2026-11-02'); await today(c);
  assert.equal(get('SELECT voice_pts FROM missions WHERE user_id=? AND settled=1', c.id).voice_pts, -10);
});

test('주간 보상·완독 보상·서평 보상은 한 번만', async () => {
  const c = await withPlan('주간보상', 70, '2026-11-02', '2026-11-11'); // 월요일 시작, 하루 7쪽
  for (let i = 0; i < 7; i++) {
    setDay(addDays('2026-11-02', i));
    await c.post(`/api/plans/${c.plan}/page`, { page: (i + 1) * 7 });
    await c.post('/api/voices', wav());
  }
  setDay('2026-11-09');
  const r = await c.post(`/api/plans/${c.plan}/page`, { page: 70 });
  assert.equal(r.body.done, true);
  assert.equal((await c.get('/api/points')).body.balance, 7 * 30 + 50 + 100);
  assert.equal((await c.post(`/api/plans/${c.plan}/page`, { page: 70 })).status, 409);
  for (let i = 0; i < 2; i++) await c.post('/api/voices', wav({ kind: 'review', plan_id: c.plan }));
  assert.equal(val("SELECT COUNT(*) FROM ledger WHERE user_id=? AND type='bonus_review'", c.id), 1);
  assert.ok((await today(c)).status === 'done');
  assert.deepEqual(all('SELECT code FROM badges WHERE user_id=? ORDER BY code', c.id).map((b) => b.code), ['first_finish', 'first_voice', 'steady_7']);
  setDay('2026-11-12'); await today(c);
  assert.equal(val('SELECT COUNT(*) FROM missions WHERE user_id=?', c.id), 8, '완독 후에는 새 미션 없음');
});

test('역행 입력 확인, 초과 입력 차단, 기한 초과 연장', async () => {
  const c = await withPlan('기한초과', 30, '2026-11-01', '2026-11-03');
  await c.post(`/api/plans/${c.plan}/page`, { page: 12 });
  assert.equal((await c.post(`/api/plans/${c.plan}/page`, { page: 9 })).body.code, 'CONFIRM_BACK');
  assert.equal((await c.post(`/api/plans/${c.plan}/page`, { page: 9, confirm: true })).status, 200);
  assert.equal((await c.post(`/api/plans/${c.plan}/page`, { page: 31 })).status, 400);
  setDay('2026-11-06');
  const h = await today(c);
  assert.equal(h.status, 'overdue');
  assert.equal(val('SELECT COUNT(*) FROM missions WHERE plan_id=?', c.plan), 3, '종료일 뒤에는 미션·감점 없음');
  assert.equal((await c.post(`/api/plans/${c.plan}/page`, { page: 20 })).body.code, 'EXTEND');
  assert.equal((await c.patch(`/api/plans/${c.plan}`, { end_date: '2026-11-08' })).status, 200);
  assert.equal((await today(c)).mission.goal, 7);
});

test('등록 당일 취소와 월 1권 제한', async () => {
  const c = await withPlan('취소확인');
  assert.equal((await c.post('/api/plans', { book_id: c.book, start_date: '2026-11-01', end_date: '2026-11-30', end_page: 100 })).status, 409);
  await c.post(`/api/plans/${c.plan}/archive`);
  assert.equal(val('SELECT COUNT(*) FROM missions WHERE user_id=?', c.id), 0);
  assert.equal((await c.post('/api/plans', { book_id: c.book, start_date: '2026-11-01', end_date: '2026-11-30', end_page: 100 })).status, 200);
});

test('공개 범위: 비공개·철회·차단·삭제가 검색·피드·재생·저장·알림에 즉시 반영', async () => {
  const a = await withPlan('공유자'), b = await member('청취자');
  await b.put(`/api/users/${a.id}/follow`, { on: true });
  assert.equal((await b.put(`/api/users/${b.id}/follow`, { on: true })).status, 400);
  await a.post(`/api/plans/${a.plan}/page`, { page: 15 });
  const { id } = (await a.post('/api/voices', wav({ transcript: '감시 사회에서 자유는 어떻게 지켜지는가. 비밀단어 호두과자.' }))).body;
  await new Promise((r) => setTimeout(r, 60));
  await a.patch(`/api/voices/${id}`, { keywords: ['자유', '감시'], summary: '자유와 감시에 대한 생각' });
  const seen = async (q = '자유') => {
    const [s, f, n, au, sv] = [await b.get('/api/search?q=' + encodeURIComponent(q)), await b.get('/api/feed?tab=following'), await b.get('/api/me'), await b.get(`/api/voices/${id}/audio`), await b.get('/api/saves')];
    return [s.body.total, f.body.items.length, n.body.unread, au.status, sv.body.length];
  };
  assert.deepEqual(await seen(), [0, 0, 0, 404, 0]);
  await a.patch(`/api/voices/${id}`, { visibility: 'public' });
  await b.put(`/api/voices/${id}/save`, { on: true });
  assert.deepEqual(await seen(), [1, 1, 1, 200, 1]);
  assert.equal((await b.get('/api/search?q=' + encodeURIComponent('호두과자'))).body.total, 0, '원문은 동의 전 검색 불가');
  assert.equal((await b.get(`/api/voices/${id}`)).body.voice.transcript, null);
  assert.equal((await b.get(`/api/voices/${id}/audio`, { range: 'bytes=0-9' })).body.length, 10);
  assert.equal((await b.patch(`/api/voices/${id}`, { title: 'x' })).status, 404);
  assert.equal((await b.del(`/api/voices/${id}`)).status, 404);
  await a.patch(`/api/voices/${id}`, { visibility: 'public', reshare: true });
  await a.patch(`/api/voices/${id}`, { visibility: 'public', reshare: true });
  assert.deepEqual((await seen()).slice(1, 3), [1, 2], '재공유는 같은 카드, 알림은 하루 한 번');
  await a.patch(`/api/voices/${id}`, { visibility: 'private' });
  assert.deepEqual(await seen(), [0, 0, 0, 404, 0]);
  await a.patch(`/api/voices/${id}`, { visibility: 'public' });
  await a.put(`/api/users/${b.id}/block`, { on: true });
  assert.deepEqual(await seen(), [0, 0, 0, 404, 0]);
  assert.equal((await b.get(`/api/users/${a.id}`)).status, 404);
  await a.put(`/api/users/${b.id}/block`, { on: false });
  assert.equal((await seen())[3], 200);
  const file = get('SELECT file FROM voices WHERE id=?', id).file;
  await a.del(`/api/voices/${id}`);
  assert.deepEqual(await seen(), [0, 0, 0, 404, 0]);
  assert.equal(fs.existsSync(path.join(dir, 'audio', file)), false);
  setDay('2026-11-02'); await today(a);
  assert.equal(get('SELECT voice_ok FROM missions WHERE user_id=? AND settled=1', a.id).voice_ok, 1, '삭제해도 제출 사실 유지');
});

test('챌린지 공개는 참여 회원에게만, 탈퇴하면 철회', async () => {
  const a = await withPlan('모임장'), b = await member('모임원'), x = await member('외부인');
  run("UPDATE users SET role='host' WHERE id=?", a.id);
  const form = { type: 'team', title: '함께 읽기', start_date: '2026-11-01', end_date: '2026-11-30', capacity: 2, is_public: false };
  assert.equal((await b.post('/api/challenges', form)).status, 403);
  const { id } = (await a.post('/api/challenges', form)).body;
  const { invite } = (await a.get(`/api/challenges/${id}`)).body;
  assert.equal((await b.get(`/api/challenges/${id}`)).status, 404);
  for (const c of [a, b]) assert.equal((await c.post(`/api/challenges/${id}/join`, { invite, agree: true, team: '달빛' })).status, 200);
  assert.equal((await x.post(`/api/challenges/${id}/join`, { invite, agree: true, team: '달빛' })).status, 409, '정원');
  const v = (await a.post('/api/voices', wav({ visibility: 'challenge', challenge_id: id }))).body.id;
  assert.equal((await b.get(`/api/voices/${v}/audio`)).status, 200);
  assert.equal((await x.get(`/api/voices/${v}/audio`)).status, 404);
  await b.post(`/api/challenges/${id}/leave`);
  assert.equal((await b.get(`/api/voices/${v}/audio`)).status, 404);
});

test('랭킹: 동의한 회원만, 공동 순위, 결제 등급 무관', async () => {
  run('DELETE FROM missions'); run('DELETE FROM plans');
  const cs = [];
  for (const n of ['랭킹가', '랭킹나', '랭킹다', '랭킹라']) cs.push(await withPlan(n));
  run("UPDATE users SET plan='CLUB' WHERE id=?", cs[1].id);
  for (const c of cs.slice(0, 3)) await c.patch('/api/me', { settings: { rank: true } });
  for (const c of cs) { await c.post(`/api/plans/${c.plan}/page`, { page: 15 }); if (c !== cs[2]) await c.post('/api/voices', wav()); }
  setDay('2026-11-02'); tick();
  const r = (await cs[0].get('/api/ranking')).body;
  assert.deepEqual(r.items.map((x) => [x.nickname, x.rank, x.score]), [['랭킹가', 1, 30], ['랭킹나', 1, 30], ['랭킹다', 3, 0]]);
  assert.equal((await cs[0].get('/api/ranking?metric=rate')).body.items.length, 0, '7일 미만은 달성률 순위 제외');
  await cs[1].patch('/api/me', { settings: { rank: false } });
  assert.equal((await cs[0].get('/api/ranking')).body.total, 2);
});

test('관리자: 권한·2단계 인증·비공개 차단·정정 원장', async () => {
  const boss = await member('총괄', 'boss@test.kr'), u = await withPlan('회원일');
  assert.equal((await u.get('/api/admin/dashboard')).status, 403);
  assert.equal((await boss.get('/api/admin/dashboard')).body.code, 'MFA');
  const { secret } = (await boss.post('/api/admin/mfa')).body;
  assert.equal((await boss.post('/api/admin/mfa', { code: totpAt(secret, Math.floor(Date.now() / 30000)) })).status, 200);
  assert.equal((await boss.get('/api/admin/dashboard')).status, 200);
  assert.equal((await boss.post('/api/admin/mfa')).body.secret, undefined, '등록 후 비밀값 재노출 없음');
  const v = (await u.post('/api/voices', wav())).body.id;
  assert.equal((await boss.get(`/api/admin/voices/${v}/audio`)).status, 404);
  setDay('2026-11-02'); await today(u);
  const mid = val('SELECT id FROM missions WHERE user_id=? AND settled=1', u.id), before = all('SELECT * FROM ledger WHERE user_id=?', u.id);
  assert.equal((await boss.post(`/api/admin/missions/${mid}`, { read_ok: true, voice_ok: true })).status, 400, '사유 필수');
  for (let i = 0; i < 2; i++) assert.equal((await boss.post(`/api/admin/missions/${mid}`, { read_ok: true, voice_ok: true, reason: '기록 오류' })).status, 200);
  assert.deepEqual(all('SELECT * FROM ledger WHERE user_id=?', u.id).slice(0, before.length), before, '기존 거래 불변');
  assert.equal((await u.get('/api/ranking')).body.mine.score, 30);
  assert.equal(val("SELECT SUM(amount) FROM ledger WHERE user_id=? AND type<>'floor'", u.id), 30);
  // 이용 제한 → 공개 활동 차단, 공개물 숨김
  await u.patch(`/api/voices/${v}`, { visibility: 'public' });
  assert.equal((await boss.get(`/api/voices/${v}`)).status, 200);
  await boss.post(`/api/admin/members/${u.id}`, { action: 'restrict', reason: '운영 기준' });
  assert.equal((await boss.get(`/api/voices/${v}`)).status, 404);
  assert.equal((await u.get('/api/home')).status, 200);
  await boss.post(`/api/admin/members/${u.id}`, { action: 'release', reason: '해제' });
  // 부분 권한 운영자
  run("UPDATE users SET role='operator', perms='[\"notices\"]', totp=? WHERE id=?", secret, u.id);
  await u.post('/api/admin/mfa', { code: totpAt(secret, Math.floor(Date.now() / 30000)) });
  assert.equal((await u.get('/api/admin/notices')).status, 200);
  assert.equal((await u.get('/api/admin/members')).status, 403);
  assert.equal((await u.post(`/api/admin/members/${boss.id}`, { action: 'role', role: 'member', reason: 'x' })).status, 403);
  assert.ok((await boss.get('/api/admin/audit')).body.length >= 4);
});

test('AI: 주 미션은 한도와 무관하게 분석, 추가 기록은 한도 적용, 탈퇴 시 삭제', async () => {
  const c = await withPlan('한도확인');
  insert('voices', { user_id: c.id, duration: 6000, ai_month: '2026-11', kind: 'free', created_at: 'x' });
  const t = { transcript: '용기는 작은 습관에서 시작된다고 생각했습니다. 습관은 힘이 세다.' };
  const m = (await c.post('/api/voices', wav(t))).body.id, f = (await c.post('/api/voices', wav({ ...t, kind: 'free' }))).body.id;
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(get('SELECT ai_status FROM voices WHERE id=?', m).ai_status, 'done');
  assert.equal(get('SELECT ai_status FROM voices WHERE id=?', f).ai_status, 'quota');
  assert.ok(basicAnalyze(t.transcript).keywords.includes('습관'));
  assert.equal((await c.post('/api/report/ai', {})).status, 403, '유료 기능 서버 제한');
  assert.equal((await c.get('/api/me/export')).body.voices.length, 3);
  assert.equal((await c.post('/api/me/withdraw', { confirm: '한도확인' })).status, 200);
  assert.equal(val('SELECT COUNT(*) FROM voices WHERE user_id=?', c.id), 0);
  assert.equal((await c.get('/api/me')).status, 401);
});

test('정적 파일 경로 이탈 차단', async () => {
  const r = await fetch(base + '/..%2fserver%2fconfig.js'); assert.equal(r.status, 404);
});
