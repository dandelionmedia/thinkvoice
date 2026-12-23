// 구글·네이버·카카오 로그인과 국내 도서 검색 연결 검증.
// 실제 외부 서버 대신, 각 서비스 문서에 나온 형식으로 응답하는 가짜 서버를 씁니다.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-ext-'));
Object.assign(process.env, {
  DATA_DIR: dir, NODE_ENV: 'test', BASE_URL: 'http://localhost:3000',
  YES24_API_KEY: 'y-key', GOOGLE_CLIENT_ID: 'g-id', GOOGLE_CLIENT_SECRET: 'g-secret', NAVER_CLIENT_ID: 'n-id', NAVER_CLIENT_SECRET: 'n-secret', KAKAO_REST_API_KEY: 'k-key',
});
for (const k of ['ANTHROPIC_API_KEY', 'STT_API_KEY', 'DEMO_MODE', 'DEV_LOGIN', 'ALADIN_TTB_KEY', 'GOOGLE_BOOKS_API_KEY', 'KAKAO_CLIENT_SECRET']) process.env[k] = '';

const realFetch = globalThis.fetch;
const calls = [];
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
let googleNonce = '';
const yesItem = { itemId: 117357887, title: '채식주의자', author: '한강 저', publisher: '창비', isbn13: '9788936434595', publishDate: '2022-03-28', cover: 'https://image.yes24.com/goods/117357887/L', link: 'https://www.yes24.com/product/goods/117357887', pages: 248, adultYn: 'N' };
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  if (url.hostname === '127.0.0.1') return realFetch(input, init);
  const headers = new Headers(init.headers);
  calls.push({ url, headers, body: init.body ? String(init.body) : '' });
  const form = new URLSearchParams(init.body ? String(init.body) : '');
  switch (url.origin + url.pathname) {
    case 'https://oauth2.googleapis.com/token':
      assert.equal(form.get('client_secret'), 'g-secret'); assert.ok(form.get('code_verifier'));
      return json({ access_token: 'ga', id_token: `x.${b64({ iss: 'https://accounts.google.com', aud: 'g-id', sub: 'g-123', exp: Date.now() / 1000 + 600, nonce: googleNonce, email: 'g@example.com', email_verified: true })}.sig` });
    case 'https://nid.naver.com/oauth2.0/token':
      assert.equal(form.get('client_secret'), 'n-secret'); assert.ok(form.get('state'));
      return json({ access_token: 'na', token_type: 'bearer' });
    case 'https://openapi.naver.com/v1/nid/me':
      assert.equal(headers.get('authorization'), 'Bearer na');
      return json({ resultcode: '00', message: 'success', response: { id: 'n-456' } });
    case 'https://kauth.kakao.com/oauth/token':
      assert.equal(form.get('client_id'), 'k-key');
      return json({ access_token: 'ka', token_type: 'bearer' });
    case 'https://kapi.kakao.com/v2/user/me':
      assert.equal(headers.get('authorization'), 'Bearer ka');
      return json({ id: 789 });
    case 'https://dapi.kakao.com/v3/search/book':
      assert.equal(headers.get('authorization'), 'KakaoAK k-key');
      return json({ meta: { total_count: 1, pageable_count: 1, is_end: true }, documents: [{
        title: '채식주의자', authors: ['한강'], publisher: '창비', datetime: '2022-03-28T00:00:00.000+09:00', isbn: '8936434594 9788936434595',
        thumbnail: 'https://search1.kakaocdn.net/thumb/R120x174.q85/?fname=http%3A%2F%2Ft1.daumcdn.net%2Flbook%2Fimage%2F5913225%3Ftimestamp%3D20240101',
      }, { title: 'ISBN 없는 책', authors: [], isbn: '', thumbnail: '' }] });
    case 'https://openapi.naver.com/v1/search/book.json':
      assert.equal(headers.get('x-naver-client-id'), 'n-id'); assert.equal(headers.get('x-naver-client-secret'), 'n-secret');
      return json({ items: [
        { title: '채식주의자', author: '한강', publisher: '창비', pubdate: '20220328', isbn: '9788936434595', image: 'https://shopping-phinf.pstatic.net/a.jpg' },
        { title: '<b>소년이</b> 온다', author: '한강^저자2', publisher: '창비', pubdate: '20140519', isbn: '9788936434120', image: 'https://shopping-phinf.pstatic.net/b.jpg' },
      ] });
    case 'https://apis.yes24.com/v1/goods/itemList': {
      assert.equal(headers.get('x-api-key'), 'y-key');
      assert.equal(url.searchParams.get('category'), 'BOOK'); assert.equal(url.searchParams.get('detail'), 'Y');
      if (url.searchParams.get('query') === '없는책') return json({ success: false, errorCode: 'SEARCH_001', message: '검색 결과가 없습니다.', data: null }, 404);
      return json({ success: true, message: '성공', errorCode: null, data: { meta: {}, currentPage: 1, pageSize: 20, totalCount: 1, items: [yesItem] } });
    }
    case 'https://apis.yes24.com/v1/goods/itemDetail': {
      assert.equal(headers.get('x-api-key'), 'y-key');
      const t = url.searchParams.get('searchType'), q = url.searchParams.get('query');
      const hit = (t === 'ItemId' && q === '117357887') || (t === 'ISBN13' && (q === '9788936434595' || q === '9788936434120'));
      if (!hit) return json({ success: false, errorCode: 'GOODS_001', message: '상품 없음', data: null }, 404);
      return json({ success: true, message: '성공', errorCode: null, data: { items: [q === '9788936434120' ? { ...yesItem, itemId: 222, isbn13: q, title: '소년이 온다', pages: 216 } : yesItem] } });
    }
    default: throw new Error('예상하지 못한 외부 요청: ' + url);
  }
};

const { createServer } = await import('../server/app.js');
let base, server;
before(async () => { server = createServer().listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { globalThis.fetch = realFetch; server.close(); server.closeAllConnections(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows */ } });

function client() {
  const jar = {};
  const call = async (method, url, body) => {
    const r = await realFetch(base + url, { method, redirect: 'manual', headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar[k] = v; }
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, location: r.headers.get('location'), body: ct.includes('json') ? await r.json() : await r.text() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b) };
}

async function socialSignup(p, nickname) {
  const c = client();
  assert.equal((await c.get('/api/config')).body.providers[p], true, `${p} 버튼이 보여야 함`);
  const start = await c.get(`/auth/${p}`);
  assert.equal(start.status, 302);
  const go = new URL(start.location);
  assert.equal(go.searchParams.get('redirect_uri'), `http://localhost:3000/auth/${p}/callback`);
  if (p === 'google') googleNonce = go.searchParams.get('nonce');
  // 사용자가 동의한 뒤 서비스가 콜백으로 돌려보낸 상황
  const back = await c.get(`/auth/${p}/callback?code=abc&state=${go.searchParams.get('state')}`);
  assert.equal(back.status, 302); assert.equal(back.location, '/signup', JSON.stringify(back.body));
  assert.equal((await c.post('/api/auth/signup', { nickname, terms: true, privacy: true })).status, 200);
  const me = (await c.get('/api/me')).body;
  assert.equal(me.nickname, nickname);
  return c;
}

test('구글·네이버·카카오 계정으로 가입하고, 다시 로그인하면 같은 회원이다', async () => {
  for (const [p, nick] of [['google', '구글회원'], ['naver', '네이버회원'], ['kakao', '카카오회원']]) {
    const first = await socialSignup(p, nick);
    const again = client();
    const go = new URL((await again.get(`/auth/${p}`)).location);
    if (p === 'google') googleNonce = go.searchParams.get('nonce');
    const back = await again.get(`/auth/${p}/callback?code=abc&state=${go.searchParams.get('state')}`);
    assert.equal(back.location, '/');
    assert.equal((await again.get('/api/me')).body.id, (await first.get('/api/me')).body.id);
  }
});

test('state가 다르거나 사용자가 취소하면 로그인되지 않는다', async () => {
  const c = client();
  await c.get('/auth/kakao');
  const forged = await c.get('/auth/kakao/callback?code=abc&state=forged');
  assert.match(forged.location || '', /^\/login/, '로그인 화면으로 돌아가 안내');
  assert.equal((await c.get('/api/me')).status, 401);
  const d = client();
  const go = new URL((await d.get('/auth/naver')).location);
  const cancel = await d.get(`/auth/naver/callback?error=access_denied&state=${go.searchParams.get('state')}`);
  assert.match(cancel.location || '', /^\/login/);
  assert.equal((await d.get('/api/me')).status, 401);
});

test('카카오·네이버 책 검색 결과에 표지가 나오고, 고른 책은 ISBN으로 다시 확인해 저장한다', async () => {
  const c = await socialSignup('kakao', '책찾는회원').catch(async () => { const x = client(); const go = new URL((await x.get('/auth/kakao')).location); await x.get(`/auth/kakao/callback?code=abc&state=${go.searchParams.get('state')}`); return x; });
  const r = (await c.get('/api/books/search?q=' + encodeURIComponent('한강'))).body;
  assert.equal(r.error, '');
  const veg = r.items.filter((b) => b.isbn === '9788936434595');
  assert.equal(veg.length, 1, '같은 ISBN은 한 번만');
  assert.equal(veg[0].provider, 'yes24', '예스24 결과가 먼저');
  assert.equal(veg[0].cover, 'https://image.yes24.com/goods/117357887/L');
  assert.equal(veg[0].pages, 248, '예스24는 쪽수까지');
  const boy = r.items.find((b) => b.isbn === '9788936434120');
  assert.equal(boy.title, '소년이 온다'); assert.equal(boy.author, '한강, 저자2'); assert.equal(boy.pubdate, '2014-05-19');
  assert.ok(!r.items.some((b) => b.title === 'ISBN 없는 책'));
  assert.ok(!calls.some((x) => x.url.hostname === 'www.googleapis.com'), '국내 서비스가 있으면 Google Books는 부르지 않음');

  const forged = await c.post('/api/books', { ...boy, title: '조작된 제목' });
  assert.equal(forged.status, 200);
  assert.equal(forged.body.title, '소년이 온다', '서버가 다시 조회한 정보로 저장');
  assert.equal(forged.body.cover, 'https://shopping-phinf.pstatic.net/b.jpg');
  assert.equal(forged.body.pages, 216, '네이버에서 고른 책의 쪽수를 예스24에서 ISBN으로 채움');
  const y = await c.post('/api/books', { ...veg[0], pages: 9999 });
  assert.equal(y.body.provider, 'yes24'); assert.equal(y.body.pages, 248); assert.equal(y.body.provider_id, '117357887');
});

test('예스24: 결과 없음은 오류가 아니고, ISBN 검색은 상세 조회로 찾으며, 화면에 출처를 표시한다', async () => {
  const c = client();
  const go = new URL((await c.get('/auth/kakao')).location);
  await c.get(`/auth/kakao/callback?code=abc&state=${go.searchParams.get('state')}`);
  const none = (await c.get('/api/books/search?q=' + encodeURIComponent('없는책'))).body;
  assert.equal(none.error, '');
  const isbn = (await c.get('/api/books/search?q=978-89-364-3459-5')).body;
  assert.equal(isbn.items[0].provider, 'yes24');
  assert.ok(calls.some((x) => x.url.pathname.endsWith('/itemDetail') && x.url.searchParams.get('searchType') === 'ISBN13' && x.url.searchParams.get('query') === '9788936434595'));
  assert.equal((await c.get('/api/config')).body.yes24, true, '출처 표시를 켜는 값');
});
