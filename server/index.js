import { config } from './config.js';
import { createServer } from './app.js';
import { tick } from './community.js';
import { resumeQueue } from './ai.js';

if (config.demo) await (await import('./seed.js')).seedDemo();
resumeQueue();
const run = () => { try { tick(); } catch (e) { console.error('[정기 작업]', e); } };
run();
setInterval(run, 60_000);
const server = createServer();
server.listen(config.port, () => {
  console.log(`생각소리 실행 중 → http://localhost:${config.port}${config.demo ? '  (체험용 가상 데이터)' : ''}`);
  if (config.devLogin) console.log('개발 모드: 이메일 인증 코드가 화면에 표시됩니다.');
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { server.close(); setTimeout(() => process.exit(0), 300).unref(); });
