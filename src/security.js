const enc = new TextEncoder();

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers
    }
  });
}

export function cors(request, response) {
  if (response.status === 101) return response;
  const origin = request.headers.get("Origin");
  const requestOrigin = new URL(request.url).origin;
  const headers = new Headers(response.headers);
  if (origin && origin === requestOrigin) {
    headers.set("access-control-allow-origin", requestOrigin);
  }
  headers.set("vary", "Origin");
  headers.set("access-control-allow-methods", "GET,POST,DELETE,OPTIONS");
  headers.set("access-control-allow-headers", "content-type,authorization");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

/**
 * The route key is a Worker secret, not a value stored in source control.
 * A strict 64-character hex key prevents accidental use of weak/default paths.
 */
export function adminBasePath(env) {
  const key = typeof env?.ADMIN_ROUTE_KEY === "string" ? env.ADMIN_ROUTE_KEY : "";
  if (!/^[a-f0-9]{64}$/i.test(key)) return null;
  return "/workspace/" + key.toLowerCase();
}

/** Apply private, non-cacheable browser security headers to the hidden workspace. */
export function privateResponse(response) {
  if (response.status === 101) return response;
  const headers = new Headers(response.headers);
  headers.set("cache-control", "no-store, private");
  headers.set("x-robots-tag", "noindex, nofollow, noarchive, nosnippet");
  headers.set("referrer-policy", "no-referrer");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("cross-origin-resource-policy", "same-origin");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  headers.set(
    "content-security-policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; " +
    "img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(value));
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}

export function secureEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let result = 0;
  for (let index = 0; index < a.length; index++) {
    result |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return result === 0;
}

export function uuid() {
  return crypto.randomUUID();
}

export function requireAdmin(request, env) {
  const expected = typeof env?.ADMIN_TOKEN === "string" ? env.ADMIN_TOKEN : "";
  if (expected.length < 32) return false;
  const authorization = request.headers.get("authorization") || "";
  const match = authorization.match(/^Bearer\\s+(.+)$/i);
  const supplied = match ? match[1].trim() : "";
  return secureEqual(supplied, expected);
}
