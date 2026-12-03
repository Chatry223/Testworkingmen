import { connect } from "cloudflare:sockets";
import { attachVlessProxy } from "./proxy-core.js";

export async function handleVless(request, env) {
  if (
    request.method !== "GET" ||
    request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
  ) {
    return new Response("Not found", { status: 404 });
  }

  if (!env.DB) {
    return new Response("Service unavailable", { status: 503 });
  }

  const [client, server] = Object.values(new WebSocketPair());
  try {
    attachVlessProxy(server, env, connect);
  } catch {
    try {
      server.close(1011, "");
    } catch {}
    return new Response("Service unavailable", { status: 503 });
  }

  return new Response(null, {
    status: 101,
    webSocket: client
  });
}
