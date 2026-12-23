// 도서 검색 (기획안 3장): Google Books + 알라딘(선택) + 이미 등록된 도서
import { config } from './config.js';
import { get, all, insert } from './db.js';
import { asInt, asText, like, norm, nowIso, bad } from './util.js';

const workKey = (title, author) => norm(String(title).split(/[:(\[]/)[0]) + '|' + norm(String(author).split(/[,(^]/)[0]);
const https = (u) => String(u || '').replace(/^http:/, 'https:');
const getJson = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('도서 API 응답 ' + r.status);
  return r.json();
};
const digits = (q) => q.replace(/[\s-]/g, '');
const isIsbn = (q) => /^(\d{13}|\d{9}[\dXx])$/.test(digits(q));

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
  const jobs = [config.aladinKey && aladin(q), google(q)].filter(Boolean);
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
  if (b.provider === 'aladin' && config.aladinKey) {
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
  if (!row.pages && row.isbn && config.aladinKey) row.pages = await aladin(row.isbn).then((x) => x[0]?.pages || null, () => null);
  const id = insert('books', { ...row, work_key: workKey(row.title, row.author), created_at: nowIso() }, true);
  return id ? get('SELECT * FROM books WHERE id=?', id) : get('SELECT * FROM books WHERE provider=? AND provider_id=?', row.provider, row.provider_id);
}
export { workKey };
