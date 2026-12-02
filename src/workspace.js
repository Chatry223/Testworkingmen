import { adminApi } from "./admin.js";
import { adminBasePath, privateResponse } from "./security.js";

function notFound() {
  return new Response("Not found", {
    status: 404,
    headers: { "cache-control": "no-store" }
  });
}

async function privateAsset(request, env, assetPath) {
  if (!env.ASSETS) {
    return new Response("Static assets are not configured", { status: 503 });
  }

  const target = new URL(request.url);
  target.pathname = assetPath;
  target.search = "";
  const headers = new Headers(request.headers);
  headers.delete("authorization");
  headers.delete("cookie");

  return env.ASSETS.fetch(new Request(target.toString(), {
    method: request.method,
    headers
  }));
}

/**
 * Handles all private workspace routes and old public admin entry points.
 * Returns null for requests owned by the normal application router.
 */
export async function handleWorkspace(request, env, url) {
  const basePath = adminBasePath(env);
  const legacyAdminPath =
    url.pathname === "/admin.html" ||
    url.pathname === "/admin.js" ||
    url.pathname === "/api/admin" ||
    url.pathname.startsWith("/api/admin/");

  if (legacyAdminPath) return privateResponse(notFound());

  if (basePath && url.pathname === basePath) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return privateResponse(new Response("Method not allowed", { status: 405 }));
    }
    const redirect = new URL(request.url);
    redirect.pathname = basePath + "/";
    redirect.search = "";
    return privateResponse(Response.redirect(redirect.toString(), 308));
  }

  if (basePath && url.pathname === basePath + "/") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return privateResponse(new Response("Method not allowed", { status: 405 }));
    }
    return privateResponse(await privateAsset(request, env, "/admin.html"));
  }

  if (basePath && url.pathname.startsWith(basePath + "/")) {
    const relativePath = url.pathname.slice(basePath.length + 1);

    if (relativePath === "api" || relativePath.startsWith("api/")) {
      return privateResponse(await adminApi(request, env, url, basePath));
    }

    if (relativePath === "admin.js" || relativePath === "styles.css") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return privateResponse(new Response("Method not allowed", { status: 405 }));
      }
      const assetPath = relativePath === "admin.js" ? "/admin.js" : "/styles.css";
      return privateResponse(await privateAsset(request, env, assetPath));
    }

    return privateResponse(notFound());
  }

  if (url.pathname === "/workspace" || url.pathname.startsWith("/workspace/")) {
    // Do not reveal whether a configured route key exists.
    return privateResponse(notFound());
  }

  return null;
}
