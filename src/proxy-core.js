import { parseVlessHeader } from "./protocol/vless.js";
import { isBlockedIp, isBlockedDestination } from "./ip-policy.js";

const MAX_HANDSHAKE_BYTES = 8192;
const MAX_FRAME_BYTES = 1024 * 1024;
const MAX_PENDING_INPUT_BYTES = 4 * 1024 * 1024;
const MAX_SOCKET_BUFFERED_BYTES = 1024 * 1024;
const SOCKET_BACKPRESSURE_TIMEOUT_MS = 15000;
const DNS_TIMEOUT_MS = 4000;
const HANDSHAKE_TIMEOUT_MS = 10000;
const TCP_CONNECT_TIMEOUT_MS = 10000;

function delay(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function withTimeout(promise, milliseconds, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function isIpLiteral(host) {
  return host.includes(":") || /^[0-9.]+$/.test(host);
}

function validHostname(host) {
  if (typeof host !== "string" || host.length < 1 || host.length > 253) return false;
  const value = host.endsWith(".") ? host.slice(0, -1) : host;
  if (!value || value.length > 253) return false;
  return value.split(".").every(label =>
    label.length >= 1 &&
    label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)
  );
}

export async function resolvePublic(host, fetchFn = fetch) {
  if (isIpLiteral(host)) {
    if (isBlockedIp(host)) throw new Error("Destination is not publicly routable");
    return host;
  }

  if (!validHostname(host)) throw new Error("Invalid destination hostname");
  if (isBlockedDestination(host, 443)) {
    throw new Error("Destination is not allowed");
  }

  const normalizedHost = host.toLowerCase().replace(/\.$/, "");
  const queries = ["A", "AAAA"].map(async type => {
    try {
      const endpoint = new URL("https://cloudflare-dns.com/dns-query");
      endpoint.searchParams.set("name", normalizedHost);
      endpoint.searchParams.set("type", type);

      const response = await fetchFn(endpoint, {
        headers: { accept: "application/dns-json" },
        signal: AbortSignal.timeout(DNS_TIMEOUT_MS)
      });

      if (!response.ok) return [];
      const data = await response.json();
      if (data.Status !== 0) return [];

      const expectedType = type === "A" ? 1 : 28;
      return (data.Answer || [])
        .filter(record => record.type === expectedType && typeof record.data === "string")
        .map(record => record.data);
    } catch {
      // A failure in one address family must not discard a valid result from the other.
      return [];
    }
  });

  const groups = await Promise.all(queries);
  const answers = [...new Set(groups.flat())];
  if (!answers.length || answers.length > 32) {
    throw new Error("Destination DNS answer is invalid");
  }

  // Reject the whole hostname if even one address is private, reserved or malformed.
  if (answers.some(isBlockedIp)) {
    throw new Error("Destination DNS answer is not publicly routable");
  }

  return answers[0];
}

function toBytes(data) {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof Blob !== "undefined" && data instanceof Blob) return null;
  return null;
}

export function attachVlessProxy(server, env, connectFn, fetchFn = fetch) {
  if (!env?.DB) throw new Error("Database binding is unavailable");
  if (typeof connectFn !== "function") throw new TypeError("TCP connector is unavailable");

  server.binaryType = "arraybuffer";
  server.accept({ allowHalfOpen: true });

  let upstream = null;
  let upstreamWriter = null;
  let authenticated = false;
  let pending = new Uint8Array(0);
  let closed = false;
  let handshakeTimer;
  let queuedInputBytes = 0;
  let writeQueue = Promise.resolve();

  const close = (code = 1000, reason = "") => {
    if (closed) return;
    closed = true;
    clearTimeout(handshakeTimer);

    try {
      if (server.readyState === WebSocket.OPEN || server.readyState === WebSocket.CONNECTING) {
        server.close(code, reason.slice(0, 80));
      }
    } catch {
      // The peer may already have completed the close handshake.
    }

    try {
      upstreamWriter?.releaseLock();
    } catch {
      // A pending write may still own the stream lock.
    }

    const socket = upstream;
    upstream = null;
    if (socket) {
      try {
        Promise.resolve(socket.close()).catch(() => {});
      } catch {
        // The socket may already be closed.
      }
    }
  };

  const send = async bytes => {
    const startedAt = Date.now();
    while (!closed && server.bufferedAmount > MAX_SOCKET_BUFFERED_BYTES) {
      if (Date.now() - startedAt >= SOCKET_BACKPRESSURE_TIMEOUT_MS) {
        close(1013, "");
        return;
      }
      await delay(20);
    }
    if (closed || server.readyState !== WebSocket.OPEN) return;

    try {
      const copy = bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(bytes);
      server.send(copy.buffer);
    } catch {
      close(1011, "");
    }
  };

  const pumpUpstream = async socket => {
    const reader = socket.readable.getReader();
    try {
      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value?.byteLength) await send(value);
      }
    } catch {
      if (!closed) close(1011, "");
    } finally {
      try {
        reader.releaseLock();
      } catch {}
      if (!closed) close(1000, "");
    }
  };

  handshakeTimer = setTimeout(() => close(1008, ""), HANDSHAKE_TIMEOUT_MS);

  server.addEventListener("message", event => {
    const frameBytes =
      event.data instanceof ArrayBuffer ? event.data.byteLength :
      ArrayBuffer.isView(event.data) ? event.data.byteLength :
      typeof Blob !== "undefined" && event.data instanceof Blob ? event.data.size :
      0;

    if (
      frameBytes < 1 ||
      frameBytes > MAX_FRAME_BYTES ||
      queuedInputBytes + frameBytes > MAX_PENDING_INPUT_BYTES
    ) {
      close(1009, "");
      return;
    }

    queuedInputBytes += frameBytes;
    writeQueue = writeQueue.then(async () => {
      if (closed) return;

      let chunk = toBytes(event.data);
      if (!chunk && typeof Blob !== "undefined" && event.data instanceof Blob) {
        chunk = new Uint8Array(await event.data.arrayBuffer());
      }
      if (!chunk || chunk.byteLength === 0 || chunk.byteLength > MAX_FRAME_BYTES) {
        throw new Error("Unsupported WebSocket frame");
      }

      if (!authenticated) {
        if (pending.byteLength + chunk.byteLength > MAX_HANDSHAKE_BYTES) {
          throw new Error("Handshake limit exceeded");
        }

        const combined = new Uint8Array(pending.byteLength + chunk.byteLength);
        combined.set(pending);
        combined.set(chunk, pending.byteLength);
        pending = combined;

        const header = parseVlessHeader(pending);
        if (!header) return;
        if (header.version !== 0) throw new Error("Unsupported protocol version");
        if (isBlockedDestination(header.host, header.port)) {
          throw new Error("Destination is not allowed");
        }

        const user = await env.DB
          .prepare("SELECT uuid, enabled FROM users WHERE uuid = ?")
          .bind(header.id)
          .first();

        if (!user || Number(user.enabled) !== 1) {
          throw new Error("Authentication failed");
        }

        const target = await resolvePublic(header.host, fetchFn);
        const socket = connectFn(
          { hostname: target, port: header.port },
          { allowHalfOpen: true }
        );
        upstream = socket;
        await withTimeout(
          socket.opened,
          TCP_CONNECT_TIMEOUT_MS,
          "TCP connection timed out"
        );

        upstreamWriter = socket.writable.getWriter();
        const initialPayload = pending.subarray(header.offset);
        pending = new Uint8Array(0);
        if (initialPayload.byteLength) await upstreamWriter.write(initialPayload);

        authenticated = true;
        clearTimeout(handshakeTimer);
        await send(new Uint8Array([header.version, 0]));
        void pumpUpstream(socket);
        if (socket.closed && typeof socket.closed.then === "function") {
          Promise.resolve(socket.closed).catch(() => {
            if (!closed) close(1011, "");
          });
        }
        return;
      }

      if (!upstreamWriter) throw new Error("TCP connection is unavailable");
      await upstreamWriter.write(chunk);
    }).catch(() => close(1008, "")).finally(() => {
      queuedInputBytes = Math.max(0, queuedInputBytes - frameBytes);
    });
  });

  server.addEventListener("close", () => close());
  server.addEventListener("error", () => close(1011, ""));

  return { close };
}
