// 구글·네이버·카카오·이메일 로그인 (기획안 2.1장)
import crypto from 'node:crypto';
import { config } from './config.js';
import { get, run, insert, update, tx, val, all } from './db.js';
import { AppError, bad, nowIso, kstDate, token, sha256, safeEqual, rateLimit, json, asText } from './util.js';

const SESSION = 30 * 86400000;
const TEN_MIN = 600000;

export const PROVIDERS = {
  google: { name: '구글', auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'openid email' },
  naver: { name: '네이버', auth: 'https://nid.naver.com/oauth2.0/authorize', token: 'https://nid.naver.com/oauth2.0/token' },
  kakao: { name: '카카오', auth: 'https://kauth.kakao.com/oauth/authorize', token: 'https://kauth.kakao.com/oauth/token' },
};
// 공개 서버에서 체험 모드를 켜면 누구나 운영자로 들어올 수 있으므로, 실제 회원 가입은 막습니다.
// (실제 회원의 정보가 체험용 운영자 계정에 노출되지 않도록)
const realLoginBlocked = () => config.demo && config.production;
export const enabled = (p) => !realLoginBlocked() && !!(config[p]?.id && (config[p].secret || p === 'kakao'));
export const emailEnabled = () => !realLoginBlocked() && !!(config.devLogin || (config.mail.resendKey && config.mail.from));

const putPending = (kind, data) => {
  run('DELETE FROM pending WHERE expires<?', Date.now());
  const t = token();
  insert('pending', { token: sha256(t), kind, data: JSON.stringify(data), expires: Date.now() + TEN_MIN * 3 });
  return t;
};
const readPending = (t, kind) => {
  const r = t && get('SELECT * FROM pending WHERE token=? AND kind=? AND expires>?', sha256(t), kind, Date.now());
  return r && json(r.data);
};
export const dropPending = (t) => run('DELETE FROM pending WHERE token=?', sha256(t));

export function startOAuth(p, base, linkUser) {
  const c = PROVIDERS[p];
  if (!c || !enabled(p)) throw bad('아직 연결되지 않은 로그인 방식이에요.');
  const verifier = token(48), nonce = token(16), state = token(24);
  const cookie = putPending('oauth', { p, state, verifier, nonce, linkUser });
  const q = new URLSearchParams({ response_type: 'code', client_id: config[p].id, redirect_uri: `${base}/auth/${p}/callback`, state });
  if (c.scope) q.set('scope', c.scope);
  if (p === 'google') {
    q.set('nonce', nonce);
    q.set('code_challenge', crypto.createHash('sha256').update(verifier).digest('base64url'));
    q.set('code_challenge_method', 'S256');
    q.set('prompt', 'select_account');
  }
  return { url: `${c.auth}?${q}`, cookie };
}

export async function finishOAuth(p, base, query, cookie) {
  const st = readPending(cookie, 'oauth');
  if (cookie) dropPending(cookie);
  if (!st || st.p !== p || !safeEqual(st.state, query.get('state') || '')) throw bad('로그인 요청이 만료되었어요. 다시 시도해 주세요.');
  if (query.get('error') || !query.get('code')) throw bad('로그인이 취소되었어요. 다른 방법으로도 시작할 수 있어요.');
  const body = new URLSearchParams({ grant_type: 'authorization_code', client_id: config[p].id, code: query.get('code'), redirect_uri: `${base}/auth/${p}/callback`, state: st.state });
  if (config[p].secret) body.set('client_secret', config[p].secret);
  if (p === 'google') body.set('code_verifier', st.verifier);
  const opt = { signal: AbortSignal.timeout(10000) };
  const r = await fetch(PROVIDERS[p].token, { method: 'POST', body, ...opt });
  const t = await r.json();
  if (!r.ok || !t.access_token) throw bad('로그인 정보를 확인하지 못했어요. 다시 시도해 주세요.');
  let id, email = '';
  if (p === 'google') {
    // ID 토큰은 구글 토큰 엔드포인트에서 TLS로 직접 받은 것이므로 클레임을 검증합니다(OIDC Core 3.1.3.7).
    const c = json(Buffer.from(String(t.id_token).split('.')[1] || '', 'base64url').toString(), {});
    const ok = ['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) && c.aud === config.google.id && c.exp * 1000 > Date.now() && safeEqual(c.nonce || '', st.nonce);
    if (!ok) throw bad('로그인 정보를 확인하지 못했어요. 다시 시도해 주세요.');
    id = c.sub;
    if (c.email_verified) email = c.email;
  } else {
    const url = p === 'naver' ? 'https://openapi.naver.com/v1/nid/me' : 'https://kapi.kakao.com/v2/user/me';
    const me = await (await fetch(url, { headers: { Authorization: `Bearer ${t.access_token}` }, ...opt })).json();
    id = p === 'naver' ? me.response?.id : me.id;
    // 연락 정보는 이 단계에서 확인된 값이 아니므로 저장하지 않습니다.
  }
  if (!id) throw bad('로그인 정보를 확인하지 못했어요. 다시 시도해 주세요.');
  return { ident: { provider: p, id: String(id), email }, linkUser: st.linkUser };
}

export async function sendCode(email, ip) {
  if (!emailEnabled()) throw bad('이메일 로그인을 준비하고 있어요. 다른 방법을 이용해 주세요.');
  email = asText(email, '이메일', 200, true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('이메일 주소를 확인해 주세요.');
  rateLimit('code:' + email, 5, TEN_MIN);
  rateLimit('codeip:' + ip, 100, TEN_MIN);
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  run('INSERT OR REPLACE INTO email_codes VALUES(?,?,?,0)', email, sha256(email + code), Date.now() + TEN_MIN);
  if (config.mail.resendKey) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${config.mail.resendKey}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ from: config.mail.from, to: [email], subject: `생각소리 인증 코드 ${code}`, text: `생각소리 인증 코드는 ${code} 입니다.\n10분 안에 입력해 주세요. 요청하지 않았다면 이 메일을 무시해 주세요.` }),
    });
    if (!r.ok) { console.error('[메일]', r.status, await r.text()); throw new AppError(502, '메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.'); }
    return {};
  }
  return { dev_code: code };
}
export function verifyCode(email, code) {
  email = String(email || '').trim().toLowerCase();
  const r = get('SELECT * FROM email_codes WHERE email=?', email);
  if (!r || r.expires < Date.now() || r.attempts >= 5) throw bad('코드가 만료되었어요. 새 코드를 받아 주세요.');
  run('UPDATE email_codes SET attempts=attempts+1 WHERE email=?', email);
  if (!safeEqual(r.code_hash, sha256(email + String(code || '').trim()))) throw bad('코드가 맞지 않아요. 다시 확인해 주세요.');
  run('DELETE FROM email_codes WHERE email=?', email);
  return { provider: 'email', id: email, email };
}

export function createSession(uid) {
  const t = token();
  run('DELETE FROM sessions WHERE expires<?', Date.now());
  insert('sessions', { token: sha256(t), user_id: uid, expires: Date.now() + SESSION });
  update('users', uid, { last_login: nowIso() });
  return t;
}
/** 기존 회원이면 세션, 처음이면 약관·닉네임 입력용 임시 토큰을 돌려줍니다. */
export function signIn(ident) {
  const a = get('SELECT user_id FROM auth_accounts WHERE provider=? AND provider_user_id=?', ident.provider, ident.id);
  if (a) { bootstrapAdmin(a.user_id, ident); return { session: createSession(a.user_id) }; }
  return { signup: putPending('signup', ident) };
}
function bootstrapAdmin(uid, ident) {
  if (ident.email && config.adminEmails.includes(ident.email.toLowerCase())) update('users', uid, { role: 'superadmin' });
}
export function checkNickname(v, self) {
  const n = asText(v, '닉네임', 12, true);
  if (n.length < 2 || !/^[가-힣A-Za-z0-9_]+$/.test(n)) throw bad('닉네임은 한글, 영문, 숫자로 2~12자까지 쓸 수 있어요.');
  if (/^(운영자|관리자|admin|생각소리|탈퇴회원)/i.test(n)) throw bad('사용할 수 없는 닉네임이에요.');
  if (val('SELECT 1 FROM users WHERE lower(nickname)=lower(?) AND id<>?', n, self || 0)) throw new AppError(409, '이미 사용 중인 닉네임이에요.');
  return n;
}
export function completeSignup(cookie, b) {
  const ident = readPending(cookie, 'signup');
  if (!ident) throw bad('가입 시간이 지났어요. 처음부터 다시 시작해 주세요.');
  if (!b.terms || !b.privacy) throw bad('필수 약관에 동의해 주세요.');
  const nickname = checkNickname(b.nickname);
  return tx(() => {
    const at = nowIso();
    const uid = insert('users', { nickname, email: ident.email || null, terms_at: at, created_at: at, settings: JSON.stringify({ remind_on: b.remind !== false }) });
    insert('auth_accounts', { provider: ident.provider, provider_user_id: ident.id, user_id: uid, linked_at: at });
    bootstrapAdmin(uid, ident);
    dropPending(cookie);
    return createSession(uid);
  });
}
export function linkAccount(uid, ident) {
  const a = get('SELECT user_id FROM auth_accounts WHERE provider=? AND provider_user_id=?', ident.provider, ident.id);
  if (a?.user_id === uid) throw bad('이미 연결된 계정이에요.');
  if (a) throw new AppError(409, '다른 회원에게 연결된 계정이에요. 그 계정으로 로그인해 연결을 해제한 뒤 다시 시도해 주세요.');
  if (val('SELECT 1 FROM auth_accounts WHERE provider=? AND user_id=?', ident.provider, uid)) throw bad('같은 방식의 계정이 이미 연결되어 있어요.');
  insert('auth_accounts', { provider: ident.provider, provider_user_id: ident.id, user_id: uid, linked_at: nowIso() });
}
export function unlinkAccount(uid, provider) {
  if (all('SELECT 1 FROM auth_accounts WHERE user_id=?', uid).length < 2) throw bad('마지막 로그인 수단은 해제할 수 없어요.');
  run('DELETE FROM auth_accounts WHERE user_id=? AND provider=?', uid, provider);
}
export function sessionUser(t) {
  const s = t && get('SELECT * FROM sessions WHERE token=? AND expires>?', sha256(t), Date.now());
  if (!s) return null;
  const u = get("SELECT * FROM users WHERE id=? AND status<>'withdrawn'", s.user_id);
  if (u) run('INSERT OR IGNORE INTO logins VALUES(?,?)', u.id, kstDate());
  return u && { user: u, session: s };
}

// 관리자 2단계 인증 (TOTP, RFC 6238)
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newTotp = () => Array.from(crypto.randomBytes(32), (x) => B32[x & 31]).join('');
export function totpAt(secret, step) {
  let bits = '';
  for (const c of secret) bits += B32.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', key).update(msg).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
}
export const checkTotp = (secret, code) => [-1, 0, 1].some((d) => safeEqual(totpAt(secret, Math.floor(Date.now() / 30000) + d), String(code || '').trim()));
