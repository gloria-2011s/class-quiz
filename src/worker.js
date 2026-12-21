// Cloudflare Workers 진입 파일: /api/ 로 시작하면 서버 코드(src/api.js)가 처리하고, 나머지는 public 폴더의 화면 파일을 보여 줌
// (Pages로 올릴 때는 functions/_middleware.js 가 같은 일을 함)
import { handle } from './api.js';

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) {
      return handle({ request, env, params: { path: pathname.slice(5).split('/') }, waitUntil: ctx.waitUntil.bind(ctx) });
    }
    return env.ASSETS.fetch(request);
  },
};
