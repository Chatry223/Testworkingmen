import { json, cors, adminBasePath, privateResponse } from "./security.js";
import { adminApi } from "./admin.js";
import { handleVless } from "./proxy.js";
import { subscription } from "./subscriptions.js";
import { verifyRelay } from "./relay-auth.js";
import { singBoxConfig } from "./singbox.js";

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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return cors(request, new Response(null, { status: 204 }));
    }

    let response;
    let isPrivateRoute = false;
    const basePath = adminBasePath(env);

    // Old, guessable admin entry points are deliberately disabled.
    const legacyAdminPath =
      url.pathname === "/admin.html" ||
      url.pathname === "/admin.js" ||
      url.pathname === "/api/admin" ||
      url.pathname.startsWith("/api/admin/");

    if (legacyAdminPath) {
      isPrivateRoute = true;
      response = notFound();
    } else if (basePath && url.pathname === basePath) {
      isPrivateRoute = true;
      const redirect = new URL(request.url);
      redirect.pathname = basePath + "/";
      redirect.search = "";
      response = Response.redirect(redirect.toString(), 308);
    } else if (basePath && url.pathname === basePath + "/") {
      isPrivateRoute = true;
      if (request.method !== "GET" && request.method !== "HEAD") {
        response = new Response("Method not allowed", { status: 405 });
      } else {
        response = await privateAsset(request, env, "/admin.html");
      }
    } else if (basePath && url.pathname.startsWith(basePath + "/")) {
      isPrivateRoute = true;
      const relativePath = url.pathname.slice(basePath.length + 1);
      if (relativePath === "api" || relativePath.startsWith("api/")) {
        response = await adminApi(request, env, url, basePath);
      } else if (relativePath === "admin.js" || relativePath === "styles.css") {
        if (request.method !== "GET" && request.method !== "HEAD") {
          response = new Response("Method not allowed", { status: 405 });
        } else {
          response = await privateAsset(
            request,
            env,
            relativePath === "admin.js" ? "/admin.js" : "/styles.css"
          );
        }
      } else {
        response = notFound();
      }
    } else if (url.pathname === "/workspace" || url.pathname.startsWith("/workspace/")) {
      // Do not reveal whether a configured route key exists.
      isPrivateRoute = true;
      response = notFound();
    } else if (url.pathname === "/api/relay/verify") {
      response = await verifyRelay(request, env);
    } else if (url.pathname.startsWith("/sub/")) {
      let id;
      try {
        id = decodeURIComponent(url.pathname.slice(5));
      } catch {
        response = new Response("Invalid subscription identifier", { status: 400 });
      }
      if (id) {
        const user = await subscription(env, id);
        if (!user) {
          response = new Response("Subscription not found", { status: 404 });
        } else {
          try {
            if (env.RELAY_URL && !env.RELAY_SHARED_SECRET) {
              throw new Error("RELAY_SHARED_SECRET is required when RELAY_URL is configured");
            }
            response = new Response(
              JSON.stringify(singBoxConfig(url.hostname, user, env.RELAY_URL), null, 2),
              {
                headers: {
                  "content-type": "application/json; charset=utf-8",
                  "cache-control": "no-store",
                  "content-disposition": 'attachment; filename="volveedge-sing-box.json"'
                }
              }
            );
          } catch (error) {
            response = json({ error: error.message }, 503);
          }
        }
      }
    } else if (url.pathname === "/ws") {
      response = await handleVless(request, env);
    } else if (url.pathname === "/health") {
      response = json({
        ok: true,
        service: "VolveEdge",
        transport: "vless-ws-tls",
        databaseConfigured: !!env.DB,
        relayConfigured: !!env.RELAY_URL && !!env.RELAY_SHARED_SECRET
      });
    } else if (env.ASSETS) {
      response = await env.ASSETS.fetch(request);
    } else {
      response = new Response("VolveEdge assets are not configured", { status: 503 });
    }

    if (isPrivateRoute) response = privateResponse(response);
    return cors(request, response);
  }
};
