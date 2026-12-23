import { h, page, forms, actions, post, go, state, $, toast, logo } from './core.js';

const NAMES = { google: '구글', naver: '네이버', kakao: '카카오' };
const safeNext = (n) => (n && /^\/(?![/\\])/.test(n) ? n : '/');
const HERO = [18, 40, 30, 62, 84, 48, 70, 100, 76, 44, 58, 90, 64, 34, 52, 72, 38, 24, 46, 28];

page('/login', (p, q) => {
  const c = state.config, on = Object.keys(NAMES).filter((k) => c.providers[k]);
  sessionStorage.next = safeNext(q.next);
  return h`<div class="landing"><section class="pitch"><span class="brand" style="padding:0">${logo}생각소리</span>
    <div class="stack"><h1>책은 덮어도,<br><mark>나의 생각</mark>은 남는다.</h1><p>한 달에 한 권을 읽고, 매일의 생각을 목소리로 남기세요. 정리된 기록을 언제든 다시 찾아 듣고, 다른 독자의 목소리도 만날 수 있어요.</p></div>
    <div class="wave" aria-hidden="true">${HERO.map((x, i) => h`<span><i style="--h:${x}%;--n:${i}"></i></span>`)}</div></section>
    <section class="gate" id="main"><h2 style="font-size:1.5rem">시작하기</h2>${q.error && h`<p class="note bad" role="alert">${q.error}</p>`}
      ${c.demo && h`<div class="note stack s"><b>체험판이에요. 계정을 골라 바로 둘러보세요.</b>${c.demo_users.slice(0, 2).map((u) => h`<button class="btn main" data-act="demo" data-id="${u.id}">${u.role === 'superadmin' ? '운영자로 둘러보기' : '회원으로 둘러보기'} (${u.nickname})</button>`)}</div>`}
      ${on.map((k) => h`<a class="btn oauth ${k}" href="/auth/${k}">${NAMES[k]} 계정으로 시작</a>`)}
      ${on.length && c.email ? h`<div class="or">또는</div>` : ''}
      ${c.email && h`<form class="stack" data-form="emailCode"><label class="f">이메일<input type="email" name="email" autocomplete="email" required placeholder="name@example.com"></label><button class="btn ${!on.length && 'main'}">인증 코드 받기</button><p class="hint">비밀번호 없이 메일로 받은 코드로 로그인해요. 처음이면 가입으로 이어집니다.</p></form>`}
      ${!on.length && !c.email && !c.demo ? h`<p class="note">아직 로그인 방식이 연결되지 않았어요. 운영자는 README의 ‘로그인 연결’을 확인해 주세요.</p>` : ''}</section></div>`;
}, { open: true, meOptional: true });

const after = (r) => (r.signup ? go('/signup') : go(safeNext(sessionStorage.next)));
actions.demo = async (el) => after(await post('/auth/demo', { id: Number(el.dataset.id) }));
export function codeForm(email, dev, link) {
  return h`<form class="stack" data-form="emailVerify" data-email="${email}" data-link="${link ? 1 : ''}"><p><b>${email}</b> 주소로 6자리 코드를 보냈어요. 10분 안에 입력해 주세요.</p>
    ${dev && h`<p class="note">개발 모드 인증 코드: <b class="num">${dev}</b></p>`}
    <label class="f">인증 코드<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required pattern="[0-9]{6}"></label><button class="btn main">확인</button></form>`;
}
forms.emailCode = async (v, f) => {
  const r = await post('/auth/email', { email: v.email });
  const box = document.createElement('div');
  box.innerHTML = codeForm(v.email.trim(), r.dev_code, f.dataset.link);
  f.replaceWith(box);
  $('input', box).focus();
};
forms.emailVerify = async (v, f) => {
  const r = await post('/auth/email/verify', { email: f.dataset.email, code: v.code, link: !!f.dataset.link });
  if (r.linked) { toast('이메일 로그인을 연결했어요.'); return go('/me'); }
  after(r);
};

page('/signup', () => h`<div class="gate" id="main" style="min-height:100vh"><h1>반가워요!<br>어떻게 불러 드릴까요?</h1><form class="stack" data-form="signup">
  <label class="f">닉네임<input name="nickname" required minlength="2" maxlength="12" autocomplete="nickname" placeholder="예: 책읽는별"><small>한글, 영문, 숫자로 2~12자. 실명 대신 별명을 추천해요.</small></label>
  <div><label class="check"><input type="checkbox" name="terms" required><span>[필수] <a href="/terms" target="_blank">이용약관</a>에 동의해요</span></label>
  <label class="check"><input type="checkbox" name="privacy" required><span>[필수] <a href="/terms#privacy" target="_blank">개인정보 및 음성 처리 안내</a>를 확인했어요</span></label>
  <label class="check"><input type="checkbox" name="remind" checked><span>[선택] 매일 저녁 8시에 서비스 안에서 독서 알림 받기</span></label></div>
  <p class="note">독서나 음성 미션을 하지 못한 날은 포인트가 차감돼요. 모든 기록은 직접 공개하기 전까지 나만 볼 수 있어요.</p>
  <button class="btn main">생각소리 시작하기</button></form></div>`, { open: true, meOptional: true });
forms.signup = async (v) => { await post('/auth/signup', v); go(safeNext(sessionStorage.next)); };

page('/terms', () => h`<article class="stack" id="main" style="max-width:720px;margin:auto;padding:36px 20px 80px"><p class="note bad">이 문서는 기획안을 바탕으로 만든 <b>초안</b>입니다. 정식 공개 전에 운영 주체, 연락처, 보존 기간을 채우고 법률 검토를 받아 확정해야 합니다.</p>
  <h1>이용약관 (초안)</h1><p>생각소리는 회원이 읽은 분량과 음성 기록을 저장하고, 정리와 검색을 돕는 서비스입니다.</p>
  <h2>미션과 포인트</h2><p>포인트는 실천 여부만으로 계산하며 생각의 내용이나 수준은 평가하지 않습니다. 목표를 채우지 못하거나 생각소리를 제출하지 않으면 차감되고, 표시 잔액은 0P 아래로 내려가지 않습니다. 현금으로 바꿀 수 없습니다.</p>
  <h2>공개 콘텐츠</h2><p>책을 길게 낭독한 음성, 다른 사람의 개인정보나 목소리를 무단으로 담은 음성, 괴롭힘과 광고는 공개할 수 없습니다. 신고가 접수되면 운영자가 검토해 숨김, 경고, 이용 제한을 할 수 있고 회원은 이의를 신청할 수 있습니다.</p>
  <h2 id="privacy">개인정보 및 음성 처리 안내 (초안)</h2><ul><li>수집 항목: 로그인 식별자, 이메일(이메일·구글 로그인 시), 닉네임, 독서 기록, 음성과 그 텍스트</li><li>음성과 기록은 기본으로 나만 볼 수 있으며, 직접 고른 기록만 공개됩니다.</li><li>운영자가 외부 AI를 연결한 경우 말한 내용의 텍스트가 요약을 위해, 음성이 글 변환을 위해 해당 업체로 전송됩니다.</li><li>브라우저의 받아쓰기를 켜면 브라우저 제조사(구글, 애플 등)의 음성 인식 서비스로 소리가 전송될 수 있습니다.</li><li>운영자도 비공개 음성을 들을 수 없습니다.</li><li>언제든 기록을 내려받거나 삭제할 수 있고, 탈퇴하면 음성과 기록이 서버에서 지워집니다.</li></ul></article>`, { open: true });
