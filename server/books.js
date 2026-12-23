// 도서 검색 (기획안 3장): 카카오(다음) 책 · 네이버 책 · 알라딘 · Google Books + 이미 등록된 도서
// 국내 서비스(카카오·네이버·알라딘)를 먼저 묻고, 표지와 국내 판본 정보를 우선합니다.
import { config } from './config.js';
import { get, all, insert } from './db.js';
import { asInt, asText, like, norm, nowIso, bad } from './util.js';

const workKey = (title, author) => norm(String(title).split(/[:(\[]/)[0]) + '|' + norm(String(author).split(/[,(^]/)[0]);
const https = (u) => String(u || '').replace(/^http:/, 'https:');
const getJson = async (url, headers = {}) => {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`도서 API 응답 ${r.status} (${new URL(url).host})`);
  return r.json();
};
const digits = (q) => q.replace(/[\s-]/g, '');
const isIsbn = (q) => /^(\d{13}|\d{9}[\dXx])$/.test(digits(q));
const stripTags = (s) => String(s || '').replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
// "8937460777 9788937460777"처럼 둘 다 오면 13자리를 씁니다.
const isbn13 = (s) => { const l = String(s || '').split(/\s+/).map(digits).filter(Boolean); return l.find((x) => x.length === 13) || l[0] || ''; };

// 예스24 Open API (developers.yes24.com): 표지와 쪽수까지 주는 1순위 검색처.
// 약관상 화면에 '도서 정보 제공: 예스24'와 상품 페이지 링크를 보여 줘야 합니다(화면 쪽에서 처리).
export const yes24On = () => !!config.yes24Key;
export const yes24Link = (itemId) => `https://www.yes24.com/product/goods/${encodeURIComponent(itemId)}`;
const isbn10to13 = (s) => {
  const b = '978' + s.slice(0, 9);
  const sum = [...b].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0);
  return b + ((10 - (sum % 10)) % 10);
};
const fromYes24 = (b) => ({
  provider: 'yes24', provider_id: String(b.itemId), isbn: digits(String(b.isbn13 || '')), title: [b.title, b.subTitle].filter(Boolean).join(': '), author: b.author || '', publisher: b.publisher || '',
  pubdate: String(b.publishDate || '').slice(0, 10), cover: https(b.cover), pages: Number(b.pages) > 0 ? Number(b.pages) : null,
});
async function yes24Call(path, params) {
  const u = new URL('https://apis.yes24.com/v1/goods/' + path);
  u.search = new URLSearchParams(params);
  const r = await fetch(u, { headers: { 'X-Api-Key': config.yes24Key }, signal: AbortSignal.timeout(8000) });
  const d = await r.json().catch(() => null);
  // 결과 없음은 404 + SEARCH_001 / GOODS_00x 로 옵니다. 실패가 아니라 빈 결과로 처리합니다.
  if (d && !d.success && /^(SEARCH_001|GOODS_001|GOODS_002)$/.test(d.errorCode || '')) return [];
  if (!r.ok || !d?.success) throw new Error(`예스24 응답 ${r.status} ${d?.errorCode || ''} ${d?.message || ''}`.trim());
  return (d.data?.items || []).map(fromYes24);
}
async function yes24(q) {
  if (isIsbn(q)) {
    const n = digits(q);
    return yes24Call('itemDetail', { searchType: 'ISBN13', query: n.length === 13 ? n : isbn10to13(n), detail: 'Y' });
  }
  return yes24Call('itemList', { query: q, category: 'BOOK', sort: 'RELATION', pageSize: '20', detail: 'Y' });
}

// 카카오(다음) 책 검색: 로그인에 쓰는 REST API 키를 그대로 씁니다.
export const kakaoBooksOn = () => !!config.kakao.id;
// 카카오 썸네일(120px)은 원본 주소를 fname에 담고 있어, 원본을 쓰면 표지가 선명합니다.
const kakaoCover = (t) => {
  try { const f = new URL(t).searchParams.get('fname'); if (f && /^https?:\/\/[\w.-]+\.daumcdn\.net\//.test(f)) return https(f); } catch { /* 썸네일 그대로 */ }
  return https(t);
};
const fromKakao = (b) => ({
  provider: 'kakao', provider_id: isbn13(b.isbn), isbn: isbn13(b.isbn), title: stripTags(b.title), author: (b.authors || []).join(', '), publisher: b.publisher || '',
  pubdate: String(b.datetime || '').slice(0, 10), cover: b.thumbnail ? kakaoCover(b.thumbnail) : '', pages: null,
});
async function kakao(q, target) {
  const u = new URL('https://dapi.kakao.com/v3/search/book');
  u.search = new URLSearchParams({ query: q, size: '20', ...(target ? { target } : {}) });
  const d = await getJson(u, { Authorization: `KakaoAK ${config.kakao.id}` });
  return (d.documents || []).map(fromKakao).filter((b) => b.isbn);
}

// 네이버 책 검색: 네이버 로그인과 같은 애플리케이션에 '검색' API를 추가하면 같은 키로 쓸 수 있습니다.
export const naverBooksOn = () => !!(config.naver.id && config.naver.secret);
const fromNaver = (b) => ({
  provider: 'naver', provider_id: isbn13(b.isbn), isbn: isbn13(b.isbn), title: stripTags(b.title), author: stripTags(b.author).split('^').join(', '), publisher: stripTags(b.publisher),
  pubdate: /^\d{8}$/.test(b.pubdate || '') ? `${b.pubdate.slice(0, 4)}-${b.pubdate.slice(4, 6)}-${b.pubdate.slice(6)}` : String(b.pubdate || ''), cover: https(b.image), pages: null,
});
async function naver(q) {
  const u = new URL('https://openapi.naver.com/v1/search/book.json');
  u.search = new URLSearchParams({ query: q, display: '20' });
  const d = await getJson(u, { 'X-Naver-Client-Id': config.naver.id, 'X-Naver-Client-Secret': config.naver.secret });
  return (d.items || []).map(fromNaver).filter((b) => b.isbn);
}

async function google(q) {
  const u = new URL('https://www.googleapis.com/books/v1/volumes');
  u.search = new URLSearchParams({ q: isIsbn(q) ? 'isbn:' + digits(q) : q, maxResults: '20', country: 'KR', printType: 'books', ...(config.googleBooksKey ? { key: config.googleBooksKey } : {}) });
  return ((await getJson(u)).items || []).map(({ id, volumeInfo: v }) => ({
    provider: 'google', provider_id: id, isbn: (v.industryIdentifiers || []).sort((a, b) => b.identifier.length - a.identifier.length).find((i) => /ISBN/.test(i.type))?.identifier || '',
    title: [v.title, v.subtitle].filter(Boolean).join(': '), author: (v.authors || []).join(', '), publisher: v.publisher || '', pubdate: v.publishedDate || '',
    cover: https(v.imageLinks?.thumbnail), pages: v.pageCount || null,
  }));
}
const aladinUrl = (op, p) => `https://www.aladin.co.kr/ttb/api/${op}.aspx?` + new URLSearchParams({ ttbkey: config.aladinKey, output: 'js', Version: '20131101', Cover: 'Big', ...p });
const fromAladin = (b) => ({
  provider: 'aladin', provider_id: String(b.itemId), isbn: b.isbn13 || b.isbn || '', title: b.title, author: b.author || '', publisher: b.publisher || '',
  pubdate: b.pubDate || '', cover: https(b.cover), pages: b.subInfo?.itemPage || null,
});
async function aladin(q) {
  const d = isIsbn(q) ? await getJson(aladinUrl('ItemLookUp', { ItemId: digits(q), ItemIdType: digits(q).length === 13 ? 'ISBN13' : 'ISBN' }))
    : await getJson(aladinUrl('ItemSearch', { Query: q, QueryType: 'Keyword', MaxResults: '20', SearchTarget: 'Book' }));
  return (d.item || []).map(fromAladin);
}

export async function searchBooks(uid, q) {
  q = asText(q, '검색어', 100, true);
  const n = norm(q);
  const local = n ? all('SELECT * FROM books WHERE owner_id IS NULL OR owner_id=? ORDER BY id DESC LIMIT 3000', uid)
    .filter((b) => norm(b.title + b.author + b.isbn).includes(n)).slice(0, 20) : [];
  const isbn = isIsbn(q);
  const domestic = yes24On() || kakaoBooksOn() || naverBooksOn() || !!config.aladinKey;
  // 앞에 있는 곳의 결과가 먼저 보입니다. Google Books는 키가 있거나 국내 서비스가 하나도 없을 때만 씁니다.
  const jobs = [
    yes24On() && yes24(q),
    kakaoBooksOn() && kakao(isbn ? digits(q) : q, isbn ? 'isbn' : ''),
    naverBooksOn() && naver(isbn ? digits(q) : q),
    config.aladinKey && aladin(q),
    (config.googleBooksKey || !domestic) && google(q),
  ].filter(Boolean);
  const res = await Promise.allSettled(jobs);
  const failed = res.filter((r) => r.status === 'rejected');
  failed.forEach((f) => console.error('[도서 검색]', f.reason.message));
  const seen = new Set(local.map((b) => b.isbn || b.provider + b.provider_id));
  const items = [...local];
  for (const b of res.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))) {
    const k = b.isbn || b.provider + b.provider_id;
    if (!b.title || seen.has(k)) continue;
    seen.add(k);
    items.push(b);
  }
  return { items: items.slice(0, 40), error: failed.length === jobs.length ? '외부 도서 검색에 연결하지 못했어요. 다시 시도하거나 직접 등록해 주세요.' : '' };
}

/** 선택한 판본을 서버에서 다시 조회해 저장합니다(클라이언트가 보낸 정보로 공용 도서를 만들지 않음). */
export async function pickBook(uid, b) {
  if (b.id) return get('SELECT * FROM books WHERE id=? AND (owner_id IS NULL OR owner_id=?)', asInt(b.id, '도서', 1, 1e12), uid);
  if (b.provider === 'manual') {
    const title = asText(b.title, '책 제목', 200, true), author = asText(b.author, '저자', 100);
    const row = { provider: 'manual', title, author, publisher: asText(b.publisher, '출판사', 100), pages: asInt(b.pages, '전체 쪽수', 1, 20000), isbn: digits(asText(b.isbn, 'ISBN', 20)), work_key: workKey(title, author), owner_id: uid, created_at: nowIso() };
    return get('SELECT * FROM books WHERE id=?', insert('books', row));
  }
  const pid = asText(b.provider_id, '도서', 60, true);
  const exists = get('SELECT * FROM books WHERE provider=? AND provider_id=?', b.provider, pid);
  if (exists) return exists;
  let row;
  if (b.provider === 'yes24' && yes24On() && /^\d{1,12}$/.test(pid)) {
    row = (await yes24Call('itemDetail', { searchType: 'ItemId', query: pid, detail: 'Y' }))[0];
    if (!row) throw bad('도서 정보를 다시 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
  } else if ((b.provider === 'kakao' || b.provider === 'naver') && /^\d{10,13}$/.test(pid)) {
    // ISBN으로 다시 조회해 같은 책인지 확인합니다.
    const list = b.provider === 'kakao' ? (kakaoBooksOn() ? await kakao(pid, 'isbn') : []) : (naverBooksOn() ? await naver(pid) : []);
    row = list.find((x) => x.isbn === pid);
    if (!row) throw bad('도서 정보를 다시 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
  } else if (b.provider === 'aladin' && config.aladinKey) {
    row = fromAladin((await getJson(aladinUrl('ItemLookUp', { ItemId: pid, ItemIdType: 'ItemId' }))).item[0]);
  } else if (b.provider === 'google' && /^[\w-]+$/.test(pid)) {
    const key = config.googleBooksKey ? '?key=' + encodeURIComponent(config.googleBooksKey) : '';
    const { volumeInfo: v } = await getJson(`https://www.googleapis.com/books/v1/volumes/${pid}${key}`);
    row = {
      provider: 'google', provider_id: pid, isbn: (v.industryIdentifiers || []).find((i) => i.type === 'ISBN_13')?.identifier || '', title: [v.title, v.subtitle].filter(Boolean).join(': '),
      author: (v.authors || []).join(', '), publisher: v.publisher || '', pubdate: v.publishedDate || '', cover: https(v.imageLinks?.thumbnail), pages: v.pageCount || v.printedPageCount || null,
    };
  } else throw bad('도서 정보를 확인해 주세요.');
  // 쪽수가 없으면 같은 ISBN으로만 보완합니다(다른 판본의 쪽수를 섞지 않음).
  if (!row.pages && /^\d{13}$/.test(row.isbn || '') && yes24On()) row.pages = await yes24Call('itemDetail', { searchType: 'ISBN13', query: row.isbn, detail: 'Y' }).then((x) => x[0]?.pages || null, () => null);
  if (!row.pages && row.isbn && config.aladinKey) row.pages = await aladin(row.isbn).then((x) => x[0]?.pages || null, () => null);
  const id = insert('books', { ...row, work_key: workKey(row.title, row.author), created_at: nowIso() }, true);
  return id ? get('SELECT * FROM books WHERE id=?', id) : get('SELECT * FROM books WHERE provider=? AND provider_id=?', row.provider, row.provider_id);
}
export { workKey };
