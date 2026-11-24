
const ALLOWED_TYPES = new Set([
  "profile", "post", "comment", "reaction", "friend", "follow", "message",
  "group", "board", "theater", "classroom", "request", "notification",
  "offline_queue", "calendar", "vault", "party", "safety", "phone",
  "class_material", "homework", "attendance", "quiz", "event", "admin_log"
]);

export async function saveData(db, userId, type, data, id = crypto.randomUUID()) {
  if (!ALLOWED_TYPES.has(type)) throw new Error("Unsupported data type");
  const json = JSON.stringify(data ?? {});
  await db.prepare(`
    INSERT INTO app_data (id, user_id, data_type, data_json, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET
      data_json = excluded.data_json,
      updated_at = CURRENT_TIMESTAMP
    WHERE app_data.user_id = excluded.user_id
  `).bind(id, userId, type, json).run();
  return { id, type };
}

export async function listData(db, userId, type, limit = 100, scope = "mine") {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 100, 200));
  const query = scope === "public"
    ? `SELECT id, user_id, data_type, data_json, created_at, updated_at
       FROM app_data WHERE data_type = ?
       ORDER BY updated_at DESC LIMIT ?`
    : `SELECT id, user_id, data_type, data_json, created_at, updated_at
       FROM app_data WHERE (user_id = ? OR user_id IS NULL) AND data_type = ?
       ORDER BY updated_at DESC LIMIT ?`;
  const statement = scope === "public"
    ? db.prepare(query).bind(type, safeLimit)
    : db.prepare(query).bind(userId, type, safeLimit);
  const result = await statement.all();
  return (result.results || []).map(row => ({
    id: row.id, ownerId: row.user_id, type: row.data_type,
    data: safeJson(row.data_json), createdAt: row.created_at, updatedAt: row.updated_at
  }));
}

export function safeJson(value) {
  try { return JSON.parse(value || "{}"); } catch { return {}; }
}
