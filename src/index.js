import { handleApi } from "./handlers.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try { return await handleApi(request, env); }
      catch (error) {
        return new Response(JSON.stringify({ error: "サーバー内部でエラーが発生しました。" }), {
          status: 500, headers: { "content-type": "application/json; charset=utf-8" }
        });
      }
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("AuvexaConnect assets are not configured.", { status: 503 });
  }
};
