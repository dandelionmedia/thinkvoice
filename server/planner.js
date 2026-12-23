import { addDays, diffDays } from './util.js';

/** 남은 페이지 R을 D일에 배정: 앞의 r일은 q+1쪽, 나머지는 q쪽 (기획안 4장) */
export function distribute(remaining, days) {
  if (remaining <= 0 || days <= 0) return [];
  const q = Math.floor(remaining / days), r = remaining % days;
  return Array.from({ length: days }, (_, i) => (i < r ? q + 1 : q));
}

/** 현재 진도에서 from~to 날짜의 일정표를 만듭니다. 0쪽인 날은 미션이 없으므로 제외합니다. */
export function schedule(currentPage, endPage, from, to) {
  let page = currentPage;
  return distribute(endPage - currentPage, diffDays(from, to) + 1)
    .map((n, i) => ({ date: addDays(from, i), pages: n, from: page + 1, to: (page += n) }))
    .filter((d) => d.pages > 0);
}

/** "앞 16일 15쪽, 이후 13일 14쪽" 요약 */
export function describe(list) {
  const g = [];
  for (const d of list) {
    if (g.at(-1)?.pages === d.pages) g.at(-1).days++;
    else g.push({ pages: d.pages, days: 1 });
  }
  return g;
}
