import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

fs.mkdirSync(path.join(config.dataDir, 'audio'), { recursive: true });
export const audioDir = path.join(config.dataDir, 'audio');
export const db = new DatabaseSync(path.join(config.dataDir, 'thinkvoice.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, nickname TEXT NOT NULL UNIQUE, email TEXT, avatar TEXT DEFAULT '#1D5C4D', bio TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'member', perms TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'active',
  plan TEXT NOT NULL DEFAULT 'FREE', plan_until TEXT, settings TEXT NOT NULL DEFAULT '{}', totp TEXT,
  terms_at TEXT, created_at TEXT NOT NULL, last_login TEXT);
CREATE TABLE IF NOT EXISTS auth_accounts(
  provider TEXT NOT NULL, provider_user_id TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  linked_at TEXT NOT NULL, PRIMARY KEY(provider, provider_user_id));
CREATE TABLE IF NOT EXISTS email_codes(email TEXT PRIMARY KEY, code_hash TEXT, expires INTEGER, attempts INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS pending(token TEXT PRIMARY KEY, kind TEXT, data TEXT, expires INTEGER);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER, mfa_at INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS books(
  id INTEGER PRIMARY KEY, provider TEXT, provider_id TEXT, isbn TEXT, title TEXT NOT NULL, author TEXT DEFAULT '',
  publisher TEXT DEFAULT '', pubdate TEXT DEFAULT '', cover TEXT DEFAULT '', pages INTEGER, work_key TEXT, owner_id INTEGER,
  created_at TEXT, UNIQUE(provider, provider_id));
CREATE TABLE IF NOT EXISTS wishes(user_id INTEGER, book_id INTEGER, created_at TEXT, PRIMARY KEY(user_id, book_id));
CREATE TABLE IF NOT EXISTS plans(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, book_id INTEGER NOT NULL REFERENCES books(id),
  start_date TEXT, end_date TEXT, start_page INTEGER, end_page INTEGER, current_page INTEGER,
  next_date TEXT, status TEXT DEFAULT 'active', version INTEGER DEFAULT 1, created_at TEXT, finished_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_plan ON plans(user_id) WHERE status IN ('active','overdue');
CREATE TABLE IF NOT EXISTS plan_history(id INTEGER PRIMARY KEY, plan_id INTEGER, at TEXT, date TEXT, reason TEXT, detail TEXT);
CREATE INDEX IF NOT EXISTS ph_plan ON plan_history(plan_id);
CREATE TABLE IF NOT EXISTS missions(
  id INTEGER PRIMARY KEY, plan_id INTEGER NOT NULL, user_id INTEGER NOT NULL, date TEXT NOT NULL,
  goal_from INTEGER, goal_to INTEGER, actual_to INTEGER, read_pages INTEGER DEFAULT 0,
  voice_id INTEGER, voice_at TEXT, settled INTEGER DEFAULT 0, exempt INTEGER DEFAULT 0,
  read_ok INTEGER DEFAULT 0, voice_ok INTEGER DEFAULT 0, read_pts INTEGER DEFAULT 0, voice_pts INTEGER DEFAULT 0,
  policy_id INTEGER, UNIQUE(user_id, date));
CREATE INDEX IF NOT EXISTS mission_date ON missions(date, settled);
CREATE TABLE IF NOT EXISTS voices(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, plan_id INTEGER, book_id INTEGER REFERENCES books(id), mission_id INTEGER,
  kind TEXT, file TEXT, mime TEXT, size INTEGER, duration INTEGER, sha TEXT, title TEXT, page_from INTEGER, page_to INTEGER,
  transcript TEXT DEFAULT '', transcript_source TEXT DEFAULT '', summary TEXT DEFAULT '', keywords TEXT DEFAULT '[]', idea TEXT DEFAULT '',
  ai_status TEXT DEFAULT 'pending', ai_source TEXT DEFAULT '', ai_edited INTEGER DEFAULT 0, ai_month TEXT,
  visibility TEXT DEFAULT 'private', challenge_id INTEGER, spoiler INTEGER DEFAULT 0, share_transcript INTEGER DEFAULT 0,
  hidden INTEGER DEFAULT 0, hidden_reason TEXT, plays INTEGER DEFAULT 0, idx_all TEXT DEFAULT '', idx_pub TEXT DEFAULT '',
  record_date TEXT, created_at TEXT, shared_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS voice_user ON voices(user_id, created_at);
CREATE INDEX IF NOT EXISTS voice_book ON voices(book_id);
CREATE TABLE IF NOT EXISTS ledger(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, mission_id INTEGER, mission_date TEXT, type TEXT, amount INTEGER,
  balance INTEGER, reason TEXT, key TEXT UNIQUE, created_at TEXT);
CREATE INDEX IF NOT EXISTS ledger_user ON ledger(user_id, id);
CREATE TABLE IF NOT EXISTS badges(user_id INTEGER, code TEXT, at TEXT, PRIMARY KEY(user_id, code));
CREATE TABLE IF NOT EXISTS follows(follower INTEGER, followee INTEGER, muted INTEGER DEFAULT 0, created_at TEXT, PRIMARY KEY(follower, followee), CHECK(follower<>followee));
CREATE TABLE IF NOT EXISTS blocks(user_id INTEGER, target INTEGER, created_at TEXT, PRIMARY KEY(user_id, target));
CREATE TABLE IF NOT EXISTS activities(
  id INTEGER PRIMARY KEY, user_id INTEGER, type TEXT, ref INTEGER, voice_id INTEGER, book_id INTEGER, text TEXT,
  updated INTEGER DEFAULT 0, created_at TEXT, sort_at TEXT, UNIQUE(user_id, type, ref));
CREATE INDEX IF NOT EXISTS act_sort ON activities(sort_at);
CREATE TABLE IF NOT EXISTS likes(user_id INTEGER, voice_id INTEGER, created_at TEXT, PRIMARY KEY(user_id, voice_id));
CREATE TABLE IF NOT EXISTS saves(user_id INTEGER, voice_id INTEGER, collection TEXT DEFAULT '나중에 듣기', memo TEXT DEFAULT '', created_at TEXT, PRIMARY KEY(user_id, voice_id));
CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY, voice_id INTEGER, user_id INTEGER, body TEXT, hidden INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS notifications(
  id INTEGER PRIMARY KEY, user_id INTEGER, key TEXT, type TEXT, actor INTEGER, voice_id INTEGER, activity_id INTEGER, text TEXT, link TEXT,
  read INTEGER DEFAULT 0, created_at TEXT, UNIQUE(user_id, key));
CREATE TABLE IF NOT EXISTS challenges(
  id INTEGER PRIMARY KEY, type TEXT, title TEXT, intro TEXT, book_id INTEGER, topic TEXT, start_date TEXT, end_date TEXT,
  capacity INTEGER, is_public INTEGER DEFAULT 1, club_only INTEGER DEFAULT 0, invite TEXT UNIQUE, status TEXT DEFAULT 'open', created_by INTEGER, created_at TEXT, notice TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS challenge_members(challenge_id INTEGER, user_id INTEGER, team TEXT DEFAULT '', joined_at TEXT, left_at TEXT, removed INTEGER DEFAULT 0, PRIMARY KEY(challenge_id, user_id));
CREATE TABLE IF NOT EXISTS reports(
  id INTEGER PRIMARY KEY, reporter INTEGER, target_type TEXT, target_id INTEGER, target_user INTEGER, reason TEXT, detail TEXT,
  status TEXT DEFAULT 'open', result TEXT DEFAULT '', created_at TEXT, handled_at TEXT, UNIQUE(reporter, target_type, target_id));
CREATE TABLE IF NOT EXISTS inquiries(
  id INTEGER PRIMARY KEY, user_id INTEGER, type TEXT, mission_id INTEGER, voice_id INTEGER, body TEXT, status TEXT DEFAULT 'open', reply TEXT DEFAULT '', created_at TEXT, handled_at TEXT);
CREATE TABLE IF NOT EXISTS notices(id INTEGER PRIMARY KEY, title TEXT, body TEXT, challenge_id INTEGER, publish_at TEXT, created_by INTEGER, created_at TEXT, deleted INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS policies(id INTEGER PRIMARY KEY, data TEXT, reason TEXT, created_by INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, actor INTEGER, action TEXT, target TEXT, reason TEXT, detail TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS ai_reports(user_id INTEGER, month TEXT, data TEXT, source TEXT, created_at TEXT, PRIMARY KEY(user_id, month));
CREATE TABLE IF NOT EXISTS logins(user_id INTEGER, date TEXT, PRIMARY KEY(user_id, date));
`);

const cache = new Map();
const stmt = (sql) => {
  let s = cache.get(sql);
  if (!s) cache.set(sql, (s = db.prepare(sql)));
  return s;
};
const fix = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v);
const args = (a) => a.map((v) => (v && typeof v === 'object' && !Buffer.isBuffer(v)
  ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x)])) : fix(v)));

export const get = (sql, ...a) => stmt(sql).get(...args(a));
export const all = (sql, ...a) => stmt(sql).all(...args(a));
export const run = (sql, ...a) => stmt(sql).run(...args(a));
export const val = (sql, ...a) => { const r = get(sql, ...a); return r ? Object.values(r)[0] : undefined; };
export function insert(table, row, orIgnore = false) {
  const k = Object.keys(row);
  const r = run(`INSERT ${orIgnore ? 'OR IGNORE ' : ''}INTO ${table}(${k}) VALUES(${k.map(() => '?')})`, ...Object.values(row));
  return r.changes ? Number(r.lastInsertRowid) : 0;
}
export function update(table, id, row) {
  const k = Object.keys(row);
  if (k.length) run(`UPDATE ${table} SET ${k.map((x) => x + '=?')} WHERE id=?`, ...Object.values(row), id);
}
let depth = 0;
export function tx(fn) {
  if (depth) return fn();
  depth = 1;
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally { depth = 0; }
}
