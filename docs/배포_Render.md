# 생각소리를 인터넷에 공개하기 (Render)

GitHub Pages는 파일을 보여 주기만 해서 생각소리 서버를 실행하지 못합니다. Render는 GitHub 저장소를 가져가 서버를 실행해 주는 서비스입니다. 이 저장소에는 Render 설정 파일(`render.yaml`)이 들어 있어서, 아래 순서대로 누르기만 하면 됩니다.

- 지역: 싱가포르(한국에서 가장 가까운 곳)
- 비용: 약 월 8.25달러(Starter 7달러 + 5GB 디스크 1.25달러). 사용한 시간만큼 초 단위로 청구됩니다.
- 무료 요금제는 디스크가 없어 다시 배포할 때마다 데이터가 지워지므로 쓰지 않습니다.

## 1단계: 공개 체험판 띄우기 (약 10분)

1. https://render.com 에서 **Get Started**를 누르고 **GitHub**으로 가입합니다(dandelionmedia 계정).
2. 대시보드 오른쪽 위 **New +** > **Blueprint**를 누릅니다.
3. 저장소 목록에서 `dandelionmedia/thinkvoice`를 고릅니다. 목록에 없으면 **Configure GitHub**에서 이 저장소에 접근을 허용합니다.
4. Render가 `render.yaml`을 읽어 `thinkvoice` 웹 서비스와 디스크를 보여 줍니다. Blueprint 이름을 `thinkvoice`로 적고 **Apply**를 누릅니다.
5. 결제 카드를 등록하라는 화면이 나오면 등록합니다(Starter 요금제).
6. 배포는 3~5분 걸립니다. **Logs**에 `생각소리 실행 중`이 보이면 완료입니다.
7. 화면 위쪽의 주소(예: `https://thinkvoice.onrender.com`)를 열면 생각소리가 뜹니다. **회원으로 둘러보기**, **운영자로 둘러보기**로 들어가 보세요.

### 예스24 책 검색 켜기

1. Render에서 **thinkvoice** 서비스 > **Environment**를 엽니다.
2. **Add Environment Variable**을 누르고 Key에 `YES24_API_KEY`, Value에 예스24 키를 넣습니다.
3. **Save, rebuild, and deploy**를 누릅니다. 1~2분 뒤 도서 검색에 표지가 나옵니다.

키는 반드시 이 Environment 화면에만 넣으세요. 저장소는 공개라 `render.yaml`이나 코드에 적으면 누구나 볼 수 있습니다.

### 체험판일 때 알아 둘 점

- 방문자 모두가 같은 체험 계정을 같이 씁니다. 누군가 남긴 기록이나 댓글이 다른 방문자에게도 보입니다.
- 누구나 운영자 화면에 들어올 수 있습니다. 그래서 체험판에서는 **실제 회원 가입(구글·네이버·카카오·이메일)이 자동으로 꺼집니다**. 키를 넣어도 로그인 버튼이 나오지 않는 것이 정상입니다.
- 체험 데이터를 처음 상태로 돌리려면 **Shell** 탭에서 `rm -rf /var/data/demo`를 실행한 뒤 **Manual Deploy > Restart service**를 누릅니다.

## 2단계: 실제 서비스로 바꾸기

회원을 실제로 받을 준비(로그인 키, 약관 검토)가 되면 진행합니다.

1. **Environment**에서 `DEMO_MODE`와 `ADMIN_MFA` 두 줄을 **삭제**합니다.
2. 다음 값을 추가합니다.

   | Key | Value |
   |---|---|
   | `BASE_URL` | Render 주소 또는 연결한 도메인 (예: `https://thinkvoice.onrender.com`, 끝에 `/` 없이) |
   | `ADMIN_EMAILS` | 최고관리자가 될 이메일 |
   | `YES24_API_KEY` | (이미 넣었다면 그대로) |
   | `KAKAO_REST_API_KEY`, `KAKAO_CLIENT_SECRET` | 카카오 로그인 |
   | `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET` | 네이버 로그인 |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | 구글 로그인 |

3. 카카오·네이버·구글 개발자 화면에 콜백 주소를 추가합니다(자세한 위치는 `docs/로그인_도서검색_연결.md`).
   - `https://(내 주소)/auth/kakao/callback`
   - `https://(내 주소)/auth/naver/callback`
   - `https://(내 주소)/auth/google/callback`
4. **Save, rebuild, and deploy**를 누릅니다.

실제 서비스는 체험판과 다른 폴더의 빈 데이터로 시작하므로, 가상 회원이나 기록이 섞이지 않습니다. 관리자로 지정한 이메일로 가입한 뒤 관리자 센터에 처음 들어가면 인증 앱(2단계 인증)을 등록합니다.

## 내 도메인 연결 (선택)

`thinkvoice.kr` 같은 주소를 쓰려면 **Settings > Custom Domains**에서 도메인을 추가합니다. 그다음 도메인을 산 곳(가비아, 카페24 등)의 DNS 설정에 Render가 알려 주는 값을 넣습니다. HTTPS 인증서는 Render가 자동으로 발급합니다. 도메인을 바꾸면 `BASE_URL`과 로그인 콜백 주소도 새 주소로 바꿔 주세요.

## 코드를 고치면

`main` 브랜치에 새 코드가 합쳐질 때마다 Render가 자동으로 다시 배포합니다. 배포하는 1분 남짓은 접속이 잠깐 끊깁니다(디스크를 쓰는 서비스의 특성입니다).

## 백업

**Disks** 탭에서 Render가 매일 만드는 스냅샷을 확인할 수 있습니다. 직접 받아 두려면 **Shell**에서 `tar czf /tmp/backup.tgz -C /var/data .`로 묶은 뒤 내려받습니다.
