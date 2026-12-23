import crypto from 'node:crypto';
import { clock } from './config.js';

export class AppError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
export const bad = (msg, extra) => new AppError(400, msg, extra);
export const notFound = (msg = '찾을 수 없는 항목입니다.') => new AppError(404, msg);
export const forbidden = (msg = '접근 권한이 없습니다.') => new AppError(403, msg);

const DAY = 86400000;
const KST = 9 * 3600000;
export const nowIso = () => new Date(clock.now()).toISOString();
export const kstDate = (ms = clock.now()) => new Date(ms + KST).toISOString().slice(0, 10);
export const kstTime = (ms = clock.now()) => new Date(ms + KST).toISOString().slice(11, 16);
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
export const mondayOf = (d) => addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
export const monthRange = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return [`${m}-01`, new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10)];
};
export const prevMonth = (m) => addDays(`${m}-01`, -1).slice(0, 7);
// KST 날짜의 시작 시각을 UTC ISO 문자열로
export const kstStart = (d) => new Date(Date.parse(d + 'T00:00:00Z') - KST).toISOString();

export function isDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
    && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && addDays(s, 0) === s;
}
export function asDate(s, label = '날짜') {
  if (!isDate(s)) throw bad(`${label} 형식을 확인해 주세요.`);
  return s;
}
export function asInt(v, label, min, max) {
  const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() ? Number(v) : NaN);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${label}은(는) ${min}~${max} 사이의 숫자로 입력해 주세요.`);
  return n;
}
export function asText(v, label, max, required = false) {
  const s = v == null ? '' : String(v).trim();
  if (required && !s) throw bad(`${label}을(를) 입력해 주세요.`);
  if (s.length > max) throw bad(`${label}은(는) ${max}자까지 입력할 수 있어요.`);
  return s;
}
export function oneOf(v, list, label) {
  if (!list.includes(v)) throw bad(`${label} 값을 확인해 주세요.`);
  return v;
}

export const norm = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
export const like = (s) => '%' + s.replace(/[\\%_]/g, '\\$&') + '%';
export const token = (n = 32) => crypto.randomBytes(n).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
export const json = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };

const buckets = new Map();
export function rateLimit(key, max, windowMs) {
  const t = Date.now();
  if (buckets.size > 20000) for (const [k, b] of buckets) if (b.until < t) buckets.delete(k);
  let b = buckets.get(key);
  if (!b || b.until < t) buckets.set(key, (b = { n: 0, until: t + windowMs }));
  if (++b.n > max) throw new AppError(429, '요청이 너무 잦아요. 잠시 후 다시 시도해 주세요.');
}
