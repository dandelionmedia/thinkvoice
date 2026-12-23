import fs from 'node:fs';
import path from 'node:path';

// .env 파일이 있으면 읽습니다(이미 설정된 환경변수가 우선).
if (fs.existsSync('.env')) process.loadEnvFile('.env');

const e = process.env;
const production = e.NODE_ENV === 'production';

export const config = {
  port: Number(e.PORT || 3000),
  dataDir: path.resolve(e.DATA_DIR || './data'),
  production,
  baseUrl: (e.BASE_URL || '').replace(/\/$/, ''),
  trustProxy: e.TRUST_PROXY === '1',
  // 화면에 인증코드를 보여주는 개발용 로그인. 운영 환경에서는 절대 켜지지 않습니다.
  devLogin: e.DEV_LOGIN === '1' && !production,
  demo: e.DEMO_MODE === '1',
  adminMfa: e.ADMIN_MFA !== 'off',
  adminEmails: (e.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  google: { id: e.GOOGLE_CLIENT_ID, secret: e.GOOGLE_CLIENT_SECRET },
  naver: { id: e.NAVER_CLIENT_ID, secret: e.NAVER_CLIENT_SECRET },
  kakao: { id: e.KAKAO_REST_API_KEY, secret: e.KAKAO_CLIENT_SECRET },
  mail: { resendKey: e.RESEND_API_KEY, from: e.MAIL_FROM },
  googleBooksKey: e.GOOGLE_BOOKS_API_KEY,
  aladinKey: e.ALADIN_TTB_KEY,
  anthropicKey: e.ANTHROPIC_API_KEY,
  aiModel: e.AI_MODEL || 'claude-opus-5-6',
  stt: {
    key: e.STT_API_KEY,
    url: e.STT_API_URL || 'https://api.openai.com/v1/audio/transcriptions',
    model: e.STT_MODEL || 'whisper-1',
  },
};

// 테스트·데모 데이터 생성 시 시간을 바꿀 수 있도록 분리합니다.
export const clock = { now: () => Date.now() };
