import { json, requireAdmin } from "./security.js";
import { listUsers, createUser, setUserEnabled, deleteUser } from "./subscriptions.js";

async function readJson(request) {
  try {
    const value = await request.json();
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export async function adminApi(request, env, url, basePath) {
  if (!requireAdmin(request, env)) return json({ error: "Unauthorized" }, 401);

  const usersPath = basePath + "/api/users";
  if (request.method === "GET" && url.pathname === usersPath) {
    return json({ users: await listUsers(env) });
  }

  if (request.method === "POST" && url.pathname === usersPath) {
    const body = await readJson(request);
    if (!body) return json({ error: "A valid JSON object is required" }, 400);
    const name = String(body.name || "").trim().slice(0, 80);
    if (!name) return json({ error: "Name is required" }, 400);
    return json({ user: await createUser(env, name) }, 201);
  }

  const userIdPrefix = usersPath + "/";
  const candidate = url.pathname.startsWith(userIdPrefix)
    ? url.pathname.slice(userIdPrefix.length)
    : "";
  const userId = /^[0-9a-f-]{36}$/i.test(candidate) ? candidate : null;

  if (userId && request.method === "POST") {
    const body = await readJson(request);
    if (!body || typeof body.enabled !== "boolean") {
      return json({ error: "The enabled field must be a boolean" }, 400);
    }
    return json({ updated: await setUserEnabled(env, userId, body.enabled) });
  }

  if (userId && request.method === "DELETE") {
    return json({ deleted: await deleteUser(env, userId) });
  }

  return json({ error: "Not found" }, 404);
}
