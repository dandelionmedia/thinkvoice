// 체험용 가상 데이터. DEMO_MODE=1 이고 DB가 비어 있을 때만 만듭니다.
import { clock } from './config.js';
import { insert, get, run, val, update, tx } from './db.js';
import { addDays, kstDate, kstStart, nowIso } from './util.js';
import { createPlan, savePage, syncUser, openPlan, todayMission } from './missions.js';
import { saveVoice, editVoice } from './voices.js';
import { workKey } from './books.js';
import { saveChallenge, joinChallenge, tick } from './community.js';
import { follow } from './social.js';

const BOOKS = [
  ['1984', '조지 오웰', 427], ['데미안', '헤르만 헤세', 240], ['코스모스', '칼 세이건', 719], ['어린 왕자', '생텍쥐페리', 144], ['월든', '헨리 데이비드 소로', 503],
];
const USERS = [
  ['책읽는별', '#1D5C4D', '밤마다 한 챕터씩 읽어요', 0, 0.96], ['운영하는유쌤', '#2F4A8A', '실행독서챌린지를 함께 운영합니다', 4, 0.9], ['생각정원', '#8A5A00', '읽고 말하면 오래 남아요', 0, 0.92],
  ['달빛독서', '#7A3E8E', '고전 읽는 중', 1, 0.85], ['우주여행자', '#0E6E8C', '과학책을 좋아해요', 2, 0.8], ['느린페이지', '#A03C2B', '천천히, 매일', 4, 0.7],
];
const THOUGHTS = {
  0: [
    ['편리함과 자유', ['자유', '감시', '선택'], '편리함을 위해 무엇을 포기할 수 있는지 다시 생각했다. 자유는 저절로 주어지지 않고 매번 선택해야 지킬 수 있다고 느꼈다.'],
    ['말이 사라지면 생각도 사라질까', ['언어', '생각', '자유'], '쓸 수 있는 낱말이 줄어들면 생각의 폭도 좁아진다는 대목이 오래 남았다. 내 언어를 넓히는 일이 곧 생각을 넓히는 일이라고 여겼다.'],
    ['기술 발전과 주체성', ['기술', '인공지능', '주체성'], '기술 발전이 인간의 자유를 저절로 보장하지는 않는다. 인공지능을 쓰더라도 마지막 판단은 내가 해야 한다고 생각했다.'],
    ['기록이 바뀐다면', ['기록', '기억', '진실'], '과거의 기록을 고칠 수 있다면 기억은 무엇에 기대야 할까. 매일 남기는 작은 기록이 나를 지켜 준다고 느꼈다.'],
  ],
  1: [['나에게 이르는 길', ['성장', '용기', '자아'], '남이 정한 길이 아니라 내 안에서 나오는 길을 가는 데에는 용기가 필요하다. 성장은 편안함을 깨는 순간에 시작된다고 생각했다.'], ['두 세계 사이', ['성장', '선택'], '밝은 세계와 어두운 세계가 따로 있지 않다는 말이 인상 깊었다. 둘을 함께 보는 것이 어른이 되는 일 같다.']],
  2: [['작은 점 위에서', ['겸손', '우주', '인류'], '지구가 아주 작은 점이라는 사실이 오히려 위로가 되었다. 서로에게 조금 더 다정해야겠다고 생각했다.'], ['질문하는 습관', ['과학', '호기심', '인공지능'], '과학은 정답보다 질문을 붙드는 태도에 가깝다. 인공지능에게 묻기 전에 내 질문부터 다듬어 보려 한다.']],
  4: [['덜어 내는 삶', ['단순함', '습관', '자유'], '필요한 것을 줄이면 시간이 남는다. 이번 주에는 아침 10분을 비워 두고 산책을 해 보기로 했다.'], ['천천히 걷기', ['자연', '습관'], '자연을 관찰하는 문장을 따라가다 보니 읽는 속도도 느려졌다. 천천히 읽는 것도 하나의 실천이라고 느꼈다.']],
};

/** 부드러운 멜로디의 체험용 음원(실제 목소리가 아님) */
function tone(sec, seed) {
  const rate = 8000, n = sec * rate, b = Buffer.alloc(44 + n * 2), notes = [261.6, 293.7, 329.6, 392, 440, 523.3];
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const beat = Math.floor(i / (rate * 0.6)), t = (i % (rate * 0.6)) / rate;
    b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * notes[(seed * 7 + beat * beat * 3 + beat) % 6] * i) / rate) * Math.exp(-t * 5) * 7000), 44 + i * 2);
  }
  b.writeInt16LE(seed, 44 + (n - 1) * 2); // 파일마다 내용이 다르도록
  return b;
}

export async function seedDemo() {
  if (val('SELECT COUNT(*) FROM users')) return;
  console.log('체험용 가상 데이터를 만드는 중…');
  const real = clock.now, today = kstDate(), start = addDays(today, -19), end = addDays(start, 29);
  const at = (d, h) => { const ms = Date.parse(kstStart(d)) + h * 3600000; clock.now = () => Math.min(ms, real()); };
  let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  try { tx(() => {
    at(start, 8);
    const books = BOOKS.map(([title, author, pages], i) => insert('books', { provider: 'demo', provider_id: String(i), title, author, pages, publisher: '체험용 도서 정보', work_key: workKey(title, author), created_at: nowIso() }));
    const share = { rank: true, share_progress: true, share_finish: true, share_badges: true, share_rate: true, share_follows: true };
    const ids = USERS.map(([nickname, avatar, bio], i) => {
      const id = insert('users', { nickname, avatar, bio, plan: i < 2 ? 'CLUB' : 'FREE', role: i === 1 ? 'superadmin' : 'member', settings: JSON.stringify(share), terms_at: nowIso(), created_at: nowIso() });
      insert('auth_accounts', { provider: 'demo', provider_user_id: String(id), user_id: id, linked_at: nowIso() });
      return id;
    });
    const user = (i) => get('SELECT * FROM users WHERE id=?', ids[i]);
    USERS.forEach(([, , , b], i) => createPlan(ids[i], { book_id: books[b], start_date: start, end_date: end, start_page: 1, end_page: BOOKS[b][2] }));
    const ch = saveChallenge(user(1), { type: 'monthly', title: '유쌤클래스 실행독서챌린지', intro: '한 달에 한 권, 매일 읽고 목소리로 남깁니다. 어떤 책이든 좋아요.', start_date: start, end_date: end, capacity: 30, is_public: true });
    saveChallenge(user(1), { type: 'fixed_book', title: '함께 읽는 1984', intro: '같은 책을 읽고 서로의 관점을 들어 봅니다.', book_id: books[0], start_date: start, end_date: end, capacity: 20, is_public: true });
    saveChallenge(user(1), { type: 'team', title: '팀 대항 독서 릴레이', intro: '팀원 달성률 평균으로 함께 달려요.', start_date: addDays(today, 3), end_date: addDays(today, 33), capacity: 40, is_public: true });
    [0, 1, 2, 3, 5].forEach((i) => joinChallenge(user(i), ch, { agree: true }));
    follow(user(0), ids[2], true); follow(user(0), ids[3], true); follow(user(2), ids[0], true); follow(user(4), ids[0], true);
    let n = 0;
    for (let d = start; d <= today; d = addDays(d, 1)) {
      for (let i = 0; i < ids.length; i++) {
        if (d === today && i < 2) continue; // 체험 계정의 오늘 미션은 비워 둡니다
        at(d, 19 + i / 2);
        syncUser(ids[i]);
        const p = openPlan(ids[i]), m = todayMission(ids[i]);
        if (!p || !m) continue;
        const good = USERS[i][4], x = rnd();
        if (x < good + 0.04) savePage(ids[i], p.id, { page: Math.min(p.end_page, m.goal_from - 1 + Math.max(1, x < good ? m.goal_to - m.goal_from + 1 + Math.floor(rnd() * 4) : 3)) });
        else continue;
        if (rnd() > good) continue;
        const pool = THOUGHTS[USERS[i][3]], t = pool[n % pool.length], open = n % 3 !== 1;
        const v = saveVoice(user(i), tone(12 + (n % 9), n++), { duration: 12 + ((n - 1) % 9), kind: 'mission', title: t[0], transcript: t[2] });
        editVoice(user(i), v.id, { keywords: t[1], summary: t[2], ...(open ? { visibility: n % 5 === 0 && i !== 4 ? 'challenge' : 'public', challenge_id: ch } : {}) });
        update('voices', v.id, { ai_status: 'done', ai_source: 'basic', ai_month: d.slice(0, 7), ai_edited: 0 });
        if (open && n % 2) {
          const other = ids[(i + 2) % ids.length];
          run('INSERT OR IGNORE INTO likes VALUES(?,?,?)', other, v.id, nowIso());
          if (n % 5 === 1) insert('comments', { voice_id: v.id, user_id: other, body: '저도 같은 대목에서 멈췄어요. 잘 들었습니다.', created_at: nowIso() });
        }
      }
    }
    insert('notices', { title: '체험판에 오신 것을 환영합니다', body: '화면에 보이는 회원, 독서 기록, 생각소리는 모두 가상 데이터입니다. 음성은 목소리 대신 짧은 멜로디로 채웠어요.', publish_at: nowIso(), created_by: ids[1], created_at: nowIso() });
  }); } finally { clock.now = real; }
  tick();
}
