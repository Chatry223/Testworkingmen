import { json, cors } from "./security.js";
import { handleWorkspace } from "./workspace.js";
import { handleVless } from "./proxy.js";
import { subscription } from "./subscriptions.js";
import { verifyRelay } from "./relay-auth.js";
import { singBoxConfig } from "./singbox.js";
import { getVlessWebSocketPath } from "./vless-path.js";

function notFound() {
  return new Response("Not found", {
    status: 404,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return cors(request, new Response(null, { status: 204 }));
    }

    const workspaceResponse = await handleWorkspace(request, env, url);
    if (workspaceResponse) return cors(request, workspaceResponse);

    const vlessPath = getVlessWebSocketPath(env);
    let response;

    if (url.pathname === "/api/relay/verify") {
      response = await verifyRelay(request, env);
    } else if (url.pathname.startsWith("/sub/")) {
      let id = null;
      try {
        id = decodeURIComponent(url.pathname.slice(5));
      } catch {
        // Keep the response generic for malformed identifiers.
      }

      if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
        response = new Response("Subscription not found", {
          status: 404,
          headers: { "cache-control": "no-store" }
        });
      } else {
        const user = await subscription(env, id);
        if (!user || !vlessPath) {
          response = new Response("Subscription not available", {
            status: 404,
            headers: { "cache-control": "no-store" }
          });
        } else {
          try {
            if (env.RELAY_URL && !env.RELAY_SHARED_SECRET) {
              throw new Error("Relay configuration is incomplete");
            }
            response = new Response(
              JSON.stringify(
                singBoxConfig(url.hostname, user, env.RELAY_URL, vlessPath),
                null,
                2
              ),
              {
                headers: {
                  "content-type": "application/json; charset=utf-8",
                  "cache-control": "no-store",
                  "content-disposition": 'attachment; filename="volveedge-sing-box.json"'
                }
              }
            );
          } catch {
            response = new Response("Subscription configuration unavailable", {
              status: 503,
              headers: { "cache-control": "no-store" }
            });
          }
        }
      }
    } else if (vlessPath && url.pathname === vlessPath) {
      response = await handleVless(request, env);
    } else if (url.pathname === "/ws" || url.pathname.startsWith("/connect/")) {
      response = notFound();
    } else if (url.pathname === "/health") {
      // Intentionally generic: detailed service information is not public.
      response = new Response("ok", {
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store"
        }
      });
    } else if (env.ASSETS) {
      response = await env.ASSETS.fetch(request);
    } else {
      response = new Response("Not found", { status: 404 });
    }

    return cors(request, response);
  }
};
