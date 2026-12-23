// 공개 서버(Render)에 체험판으로 올렸을 때의 동작 검증
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-deploy-'));
Object.assign(process.env, { DATA_DIR: dir, NODE_ENV: 'production', DEMO_MODE: '1', ADMIN_MFA: 'off', TRUST_PROXY: '1', KAKAO_REST_API_KEY: 'k-key', NAVER_CLIENT_ID: 'n', NAVER_CLIENT_SECRET: 's' });
for (const k of ['ANTHROPIC_API_KEY', 'STT_API_KEY', 'BASE_URL', 'DEV_LOGIN', 'RESEND_API_KEY', 'YES24_API_KEY', 'GOOGLE_CLIENT_ID']) process.env[k] = '';

const { seedDemo } = await import('../server/seed.js');
const { createServer } = await import('../server/app.js');
let base, server;
before(async () => { await seedDemo(); server = createServer().listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); server.closeAllConnections(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows */ } });

test('공개 체험판: 실제 회원 가입은 꺼지고, 체험 계정으로는 들어갈 수 있다', async () => {
  assert.equal((await fetch(base + '/healthz')).status, 200);
  assert.ok(fs.existsSync(path.join(dir, 'demo', 'thinkvoice.db')), '체험판 데이터는 demo 폴더에 따로');
  const c = await (await fetch(base + '/api/config')).json();
  assert.equal(c.demo, true);
  assert.deepEqual(c.providers, { google: false, naver: false, kakao: false }, '키가 있어도 체험판에서는 실제 로그인 버튼을 숨김');
  assert.equal(c.email, false);
  assert.equal((await fetch(base + '/auth/kakao', { redirect: 'manual' })).headers.get('location')?.startsWith('https://kauth.kakao.com'), false, '카카오 로그인 시작도 막힘');
  const r = await fetch(base + '/api/auth/demo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' }, body: JSON.stringify({ id: c.demo_users[0].id }) });
  assert.equal(r.status, 200);
  const cookie = r.headers.getSetCookie().find((x) => x.startsWith('tv_session='));
  assert.match(cookie, /; Secure/, 'HTTPS 뒤에서는 보안 쿠키');
  const me = await (await fetch(base + '/api/me', { headers: { cookie: cookie.split(';')[0] } })).json();
  assert.equal(me.nickname, c.demo_users[0].nickname);
});
