import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Duplex } from "node:stream";
import tls from "node:tls";

const API_ROOT = "https://api.cloudflare.com/client/v4";

function parseInfo(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const index = line.indexOf("=");
    if (index > 0) values[line.slice(0, index)] = line.slice(index + 1);
  }
  return values;
}

async function readJson(path, fallback = null) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return fallback;
  }
}

async function resolveWorkerUrl(info) {
  if (process.env.WORKER_URL) return process.env.WORKER_URL.replace(/\/$/, "");
  if (info.WORKER_URL?.startsWith("https://")) return info.WORKER_URL.replace(/\/$/, "");

  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !token) {
    throw new Error("WORKER_URL is missing; set WORKER_URL or provide Cloudflare API credentials.");
  }

  const response = await fetch(
    `${API_ROOT}/accounts/${accountId}/workers/subdomain`,
    { headers: { authorization: "Bearer " + token } }
  );
  const payload = await response.json().catch(() => null);
  const subdomain = payload?.success ? payload.result?.subdomain : null;
  if (!subdomain) {
    throw new Error("No workers.dev subdomain found. Set WORKER_URL to your deployed custom domain.");
  }

  const wrangler = await readFile("wrangler.toml", "utf8");
  const name = wrangler.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
  if (!name) throw new Error("Could not read Worker name from wrangler.toml.");
  return `https://${name}.${subdomain}.workers.dev`;
}

async function waitForWorker(workerUrl, attempts = 10) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(workerUrl + "/health", {
        cache: "no-store",
        signal: AbortSignal.timeout(5000)
      });
      const body = await response.text();
      if (response.ok && body.trim() === "ok") return;
      lastError = new Error(`health endpoint returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < attempts) {
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
  throw new Error(`Worker did not become healthy after ${attempts} checks: ${lastError?.message || "unknown error"}`);
}

function makeVlessHeader(uuid, host, port) {
  const id = Buffer.from(uuid.replace(/-/g, ""), "hex");
  if (id.length !== 16) throw new Error("Invalid test UUID.");

  const domain = Buffer.from(host, "utf8");
  if (domain.length < 1 || domain.length > 255) throw new Error("Invalid smoke-test hostname.");

  const header = Buffer.alloc(23 + domain.length);
  header[0] = 0;
  id.copy(header, 1);
  header[17] = 0;
  header[18] = 1;
  header.writeUInt16BE(port, 19);
  header[21] = 2;
  header[22] = domain.length;
  domain.copy(header, 23);
  return header;
}

function waitForTlsHttpOverVless({ wsUrl, uuid, host, port, timeoutMs = 25000 }) {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket !== "function") {
      reject(new Error("Node.js WebSocket API is unavailable. Use Node.js 22.12 or later."));
      return;
    }

    const ws = new WebSocket(wsUrl);
    ws.binaryType = "arraybuffer";

    let done = false;
    let ackPending = true;
    let ackBuffer = Buffer.alloc(0);
    let response = Buffer.alloc(0);
    let timer;
    let secureSocket = null;

    const tunnel = new Duplex({
      read() {},
      write(chunk, encoding, callback) {
        try {
          if (ws.readyState !== WebSocket.OPEN) {
            callback(new Error("VLESS WebSocket is not open"));
            return;
          }
          ws.send(Buffer.from(chunk));
          callback();
        } catch (error) {
          callback(error);
        }
      },
      final(callback) {
        try {
          if (ws.readyState === WebSocket.OPEN) ws.close(1000, "Smoke test complete");
        } catch {}
        callback();
      },
      destroy(error, callback) {
        try {
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close(1000, "Smoke test finished");
          }
        } catch {}
        callback(error);
      }
    });

    function cleanup() {
      clearTimeout(timer);
      try { secureSocket?.destroy(); } catch {}
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close(1000, "Smoke test complete");
        }
      } catch {}
    }

    function fail(error) {
      if (done) return;
      done = true;
      cleanup();
      reject(error instanceof Error ? error : new Error(String(error)));
    }

    function pass(status) {
      if (done) return;
      done = true;
      cleanup();
      resolve({ status });
    }

    function startTls() {
      if (secureSocket || done) return;

      secureSocket = tls.connect({
        socket: tunnel,
        servername: host,
        ALPNProtocols: ["http/1.1"],
        minVersion: "TLSv1.2"
      });

      secureSocket.once("secureConnect", () => {
        secureSocket.write(
          `GET / HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\nUser-Agent: VolveEdge-SmokeTest/1.0\r\n\r\n`
        );
      });

      secureSocket.on("data", chunk => {
        response = Buffer.concat([response, chunk]);
        if (response.length > 16384) {
          fail(new Error("Smoke-test HTTP response headers exceeded 16 KiB."));
          return;
        }

        const text = response.toString("latin1");
        const headerEnd = text.indexOf("\r\n\r\n");
        if (headerEnd < 0) return;

        const match = text.slice(0, headerEnd).match(/^HTTP\/1\.[01] ([0-9]{3})/);
        if (!match) {
          fail(new Error("TLS connection succeeded but the remote HTTP response was invalid."));
          return;
        }
        pass(Number(match[1]));
      });

      secureSocket.once("error", error => fail(error));
    }

    timer = setTimeout(
      () => fail(new Error("VLESS-to-TLS smoke test timed out.")),
      timeoutMs
    );

    ws.addEventListener("open", () => {
      try {
        // Establish VLESS first; begin TLS only after its two-byte response arrives.
        ws.send(makeVlessHeader(uuid, host, port));
      } catch (error) {
        fail(error);
      }
    });

    ws.addEventListener("message", event => {
      let chunk;
      try {
        chunk = Buffer.from(event.data);
      } catch (error) {
        fail(error);
        return;
      }

      if (ackPending) {
        ackBuffer = Buffer.concat([ackBuffer, chunk]);
        if (ackBuffer.length < 2) return;

        if (ackBuffer[0] !== 0 || ackBuffer[1] !== 0) {
          fail(new Error("VLESS server returned an invalid response header."));
          return;
        }

        ackPending = false;
        const remaining = ackBuffer.subarray(2);
        ackBuffer = Buffer.alloc(0);
        startTls();
        if (remaining.length) tunnel.push(remaining);
        return;
      }

      tunnel.push(chunk);
    });

    ws.addEventListener("error", () => {
      fail(new Error("VLESS WebSocket connection failed."));
    });

    ws.addEventListener("close", event => {
      tunnel.push(null);
      if (!done) {
        fail(new Error(`VLESS WebSocket closed before HTTP response (code ${event.code}).`));
      }
    });
  });
}

async function main() {
  const info = await readJson(".deployment-secrets.json", {});
  const localInfo = await readFile(".deployment-info.txt", "utf8").catch(() => "");
  const infoValues = parseInfo(localInfo);

  const secrets = {
    ADMIN_ROUTE_KEY: process.env.ADMIN_ROUTE_KEY || info.ADMIN_ROUTE_KEY || "",
    ADMIN_TOKEN: process.env.ADMIN_TOKEN || info.ADMIN_TOKEN || "",
    WS_PATH: process.env.WS_PATH || info.WS_PATH || ""
  };

  if (
    !/^[a-f0-9]{64}$/i.test(secrets.ADMIN_ROUTE_KEY) ||
    !/^[a-f0-9]{64}$/i.test(secrets.WS_PATH) ||
    secrets.ADMIN_TOKEN.length < 48
  ) {
    throw new Error("Admin/endpoint secrets are missing. Run npm run setup or provide the three Worker secrets.");
  }

  const workerUrl = await resolveWorkerUrl(infoValues);
  const parsedWorker = new URL(workerUrl);
  if (parsedWorker.protocol !== "https:") throw new Error("WORKER_URL must use HTTPS.");

  const basePath = "/workspace/" + secrets.ADMIN_ROUTE_KEY;
  const authorization = "Bearer " + secrets.ADMIN_TOKEN;

  const api = async (path, method = "GET", body) => {
    const response = await fetch(workerUrl + basePath + "/api" + path, {
      method,
      headers: {
        authorization,
        "content-type": "application/json"
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(`Admin API ${method} ${path} failed with HTTP ${response.status}.`);
    }
    return data;
  };

  await waitForWorker(workerUrl);

  const legacy = await fetch(workerUrl + "/ws", {
    cache: "no-store",
    signal: AbortSignal.timeout(5000)
  });
  if (legacy.status !== 404) throw new Error("Legacy WebSocket route is unexpectedly enabled.");

  let testUser = null;
  try {
    const created = await api("/users", "POST", {
      name: "smoke-" + randomUUID().slice(0, 8)
    });
    testUser = created.user;
    if (!testUser?.id || !testUser?.uuid) {
      throw new Error("Admin API did not return the created test user.");
    }

    const subscription = await fetch(
      workerUrl + "/sub/" + encodeURIComponent(testUser.uuid),
      { cache: "no-store" }
    );
    if (!subscription.ok) throw new Error("Subscription download failed.");

    const config = await subscription.json();
    const outbound = config.outbounds?.find(item => item.tag === "cloudflare");
    const expectedPath = "/connect/" + secrets.WS_PATH.toLowerCase();
    if (
      outbound?.server !== parsedWorker.hostname ||
      outbound?.server_port !== 443 ||
      outbound?.transport?.type !== "ws" ||
      outbound?.transport?.path !== expectedPath
    ) {
      throw new Error("Generated sing-box subscription does not match the deployed endpoint.");
    }

    const wsUrl = new URL(expectedPath, workerUrl);
    wsUrl.protocol = "wss:";
    const host = process.env.VLESS_SMOKE_HOST || "example.com";
    const port = Number(process.env.VLESS_SMOKE_PORT || 443);

    const probe = await waitForTlsHttpOverVless({
      wsUrl: wsUrl.toString(),
      uuid: testUser.uuid,
      host,
      port
    });

    process.stdout.write(
      `PASS: Worker health, private admin API, D1 user CRUD, subscription, VLESS WebSocket, TCP ${host}:${port}, TLS and HTTP response (status ${probe.status}).\n`
    );
  } finally {
    if (testUser?.id) {
      try {
        await api("/users/" + encodeURIComponent(testUser.id), "DELETE");
        process.stdout.write("Temporary smoke-test user removed.\n");
      } catch {
        process.stderr.write("WARNING: Could not remove the temporary smoke-test user; delete it from the admin panel.\n");
      }
    }
  }
}

main().catch(error => {
  process.stderr.write(`Smoke test failed: ${error.message}\n`);
  process.exitCode = 1;
});
