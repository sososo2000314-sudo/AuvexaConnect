
import { hashPassword, verifyPassword, createSession, readSession } from "./security.js";
import { saveData, listData } from "./data.js";

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", ...headers }
});
const cookie = (value, maxAge = 604800) =>
  `auvexa_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (path === "/api/health") return json({ ok: true, app: "AuvexaConnect", version: "2.0.0" });

  if (path === "/api/register" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    const displayName = String(body.displayName || username).trim();
    if (!/^[\p{L}\p{N}_.-]{3,24}$/u.test(username)) return json({ error: "ユーザー名は3〜24文字で入力してください。" }, 400);
    if (password.length < 10 || password.length > 128) return json({ error: "パスワードは10〜128文字で入力してください。" }, 400);
    if (!displayName || displayName.length > 40) return json({ error: "表示名を確認してください。" }, 400);
    const id = crypto.randomUUID();
    try {
      const passwordHash = await hashPassword(password);
      await env.DB.prepare(`INSERT INTO users (id, username, password_hash, display_name, language) VALUES (?, ?, ?, ?, ?)`)
        .bind(id, username, passwordHash, displayName, body.language === "en" ? "en" : "ja").run();
      const session = await createSession({ id, username }, env.SESSION_SECRET);
      return json({ ok: true, user: { id, username, displayName } }, 201, { "set-cookie": cookie(session) });
    } catch (error) {
      if (String(error).includes("UNIQUE")) return json({ error: "このユーザー名はすでに使われています。" }, 409);
      return json({ error: "登録に失敗しました。" }, 500);
    }
  }

  if (path === "/api/login" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    const user = await env.DB.prepare(`SELECT id, username, password_hash, display_name, language, account_status FROM users WHERE username = ? COLLATE NOCASE`).bind(username).first();
    if (!user || !(await verifyPassword(password, user.password_hash))) return json({ error: "ユーザー名またはパスワードが違います。" }, 401);
    if (user.account_status !== "active") return json({ error: "このアカウントは現在利用できません。" }, 403);
    const session = await createSession(user, env.SESSION_SECRET);
    return json({ ok: true, user: publicUser(user) }, 200, { "set-cookie": cookie(session) });
  }

  if (path === "/api/logout" && request.method === "POST") return json({ ok: true }, 200, { "set-cookie": cookie("", 0) });

  const session = await getSession(request, env);
  if (path === "/api/me" && request.method === "GET") {
    if (!session) return json({ user: null });
    const user = await env.DB.prepare(`SELECT id, username, display_name, avatar_url, language, account_status FROM users WHERE id = ?`).bind(session.sub).first();
    return json({ user: user ? publicUser(user) : null });
  }
  if (!session) return json({ error: "ログインしてください。" }, 401);

  if (path === "/api/data" && request.method === "GET") {
    const type = url.searchParams.get("type") || "post";
    const scope = url.searchParams.get("scope") === "public" ? "public" : "mine";
    return json({ items: await listData(env.DB, session.sub, type, url.searchParams.get("limit"), scope) });
  }

  if (path === "/api/data" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    try {
      const saved = await saveData(env.DB, session.sub, String(body.type || ""), body.data, body.id);
      return json({ ok: true, ...saved }, 201);
    } catch (error) { return json({ error: error.message || "保存できませんでした。" }, 400); }
  }

  if (path.startsWith("/api/data/") && request.method === "DELETE") {
    const id = decodeURIComponent(path.slice("/api/data/".length));
    const result = await env.DB.prepare(`DELETE FROM app_data WHERE id = ? AND user_id = ?`).bind(id, session.sub).run();
    return json({ ok: true, changes: result.meta?.changes || 0 });
  }

  if (path === "/api/directory" && request.method === "GET") {
    const q = (url.searchParams.get("q") || "").trim().slice(0, 40);
    if (q.length < 2) return json({ users: [] });
    const rows = await env.DB.prepare(`
      SELECT id, username, display_name, avatar_url
      FROM users WHERE account_status = 'active'
      AND (username LIKE ? OR display_name LIKE ?)
      ORDER BY display_name LIMIT 30
    `).bind(`%${q}%`, `%${q}%`).all();
    return json({ users: (rows.results || []).map(publicUser) });
  }

  if (path === "/api/profile" && request.method === "PATCH") {
    const body = await request.json().catch(() => ({}));
    const displayName = String(body.displayName || "").trim();
    const avatarUrl = body.avatarUrl ? String(body.avatarUrl).slice(0, 1000) : null;
    const language = body.language === "en" ? "en" : "ja";
    if (!displayName || displayName.length > 40) return json({ error: "表示名を確認してください。" }, 400);
    await env.DB.prepare(`UPDATE users SET display_name = ?, avatar_url = ?, language = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .bind(displayName, avatarUrl, language, session.sub).run();
    return json({ ok: true });
  }

  if (path === "/api/admin/verify" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const allowed = (env.ADMIN_USER_IDS || "").split(",").map(x => x.trim()).filter(Boolean);
    if (!allowed.includes(session.sub) || !env.ADMIN_PANEL_PASSWORD || String(body.password || "") !== env.ADMIN_PANEL_PASSWORD) {
      return json({ error: "管理者認証に失敗しました。" }, 403);
    }
    return json({ ok: true, admin: true });
  }

  if (path === "/api/admin/maintenance" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const allowed = (env.ADMIN_USER_IDS || "").split(",").map(x => x.trim()).filter(Boolean);
    if (!allowed.includes(session.sub) || !env.ADMIN_PANEL_PASSWORD || String(body.password || "") !== env.ADMIN_PANEL_PASSWORD) return json({ error: "管理者認証が必要です。" }, 403);
    await env.DB.prepare(`
      INSERT INTO app_settings (setting_key, setting_json, updated_at)
      VALUES ('maintenance', ?, CURRENT_TIMESTAMP)
      ON CONFLICT(setting_key) DO UPDATE SET setting_json = excluded.setting_json, updated_at = CURRENT_TIMESTAMP
    `).bind(JSON.stringify({ enabled: !!body.enabled, message: String(body.message || "ただいまメンテナンス中です").slice(0, 200), updatedAt: new Date().toISOString() })).run();
    return json({ ok: true });
  }

  if (path === "/api/settings/maintenance" && request.method === "GET") {
    const row = await env.DB.prepare(`SELECT setting_json FROM app_settings WHERE setting_key = 'maintenance'`).first();
    let settings = {};
    try { settings = JSON.parse(row?.setting_json || "{}"); } catch {}
    return json({ enabled: !!settings.enabled, message: settings.message || "ただいまメンテナンス中です" });
  }

  return json({ error: "Not found" }, 404);
}

async function getSession(request, env) {
  const token = request.headers.get("Cookie")?.split(";").map(x => x.trim()).find(x => x.startsWith("auvexa_session="))?.slice("auvexa_session=".length);
  return readSession(token, env.SESSION_SECRET);
}
function publicUser(user) {
  return { id: user.id, username: user.username, displayName: user.display_name, avatarUrl: user.avatar_url || null, language: user.language || "ja" };
}
