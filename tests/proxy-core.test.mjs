import test from "node:test";
import assert from "node:assert/strict";
import { attachVlessProxy, resolvePublic } from "../src/proxy-core.js";

globalThis.WebSocket = { OPEN: 1, CONNECTING: 0 };

const wait = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));
const uuidBytes = Uint8Array.from({ length: 16 }, (_, index) => index + 1);
const userUuid = "01020304-0506-0708-090a-0b0c0d0e0f10";

class FakeWebSocket {
  constructor() {
    this.readyState = 1;
    this.bufferedAmount = 0;
    this.sent = [];
    this.listeners = new Map();
    this.acceptOptions = null;
    this.closeInfo = null;
  }

  accept(options) {
    this.acceptOptions = options;
  }

  addEventListener(type, callback) {
    const current = this.listeners.get(type) || [];
    current.push(callback);
    this.listeners.set(type, current);
  }

  dispatch(type, data) {
    for (const callback of this.listeners.get(type) || []) {
      callback({ data });
    }
  }

  send(data) {
    if (this.readyState !== 1) throw new Error("Socket is closed");
    this.sent.push(new Uint8Array(data));
  }

  close(code = 1000, reason = "") {
    this.closeInfo = { code, reason };
    this.readyState = 3;
    for (const callback of this.listeners.get("close") || []) callback({});
  }
}

function makeHeader({ host = [1, 1, 1, 1], port = 443, payload = [] } = {}) {
  const header = new Uint8Array(26 + payload.length);
  header[0] = 0;
  header.set(uuidBytes, 1);
  header[17] = 0;
  header[18] = 1;
  header[19] = (port >> 8) & 255;
  header[20] = port & 255;
  header[21] = 1;
  header.set(host, 22);
  header.set(payload, 26);
  return header;
}

function makeEnv(user = { uuid: userUuid, enabled: 1 }) {
  return {
    DB: {
      prepare(query) {
        assert.match(query, /SELECT uuid, enabled FROM users/);
        return {
          bind(uuid) {
            return {
              async first() {
                return user && uuid === user.uuid ? user : null;
              }
            };
          }
        };
      }
    }
  };
}

function dnsMock({ a = ["1.1.1.1"], aaaa = [] } = {}) {
  return async input => {
    const url = new URL(input);
    const type = url.searchParams.get("type");
    const records = type === "A"
      ? a.map(data => ({ type: 1, data }))
      : aaaa.map(data => ({ type: 28, data }));
    return new Response(JSON.stringify({ Status: 0, Answer: records }), {
      status: 200,
      headers: { "content-type": "application/dns-json" }
    });
  };
}

function makeSocket() {
  const writes = [];
  let controller;
  let resolveClosed;
  const closed = new Promise(resolve => { resolveClosed = resolve; });
  const readable = new ReadableStream({
    start(value) {
      controller = value;
      value.enqueue(new Uint8Array([0x5a]));
    }
  });
  const writable = new WritableStream({
    write(chunk) {
      writes.push(new Uint8Array(chunk));
    }
  });

  return {
    writes,
    readable,
    writable,
    opened: Promise.resolve({ remoteAddress: "1.1.1.1:443" }),
    closed,
    async close() {
      try { controller?.close(); } catch {}
      resolveClosed();
    }
  };
}

test("VLESS authenticates, resolves a public destination and forwards both directions", async () => {
  const server = new FakeWebSocket();
  const socket = makeSocket();
  const calls = [];
  const connector = (address, options) => {
    calls.push({ address, options });
    return socket;
  };

  attachVlessProxy(server, makeEnv(), connector, dnsMock());
  const payload = new TextEncoder().encode("hello");
  const frame = makeHeader({ payload });
  server.dispatch("message", frame.buffer);
  await wait(60);

  assert.deepEqual(calls, [{
    address: { hostname: "1.1.1.1", port: 443 },
    options: { allowHalfOpen: true }
  }]);
  assert.equal(new TextDecoder().decode(socket.writes[0]), "hello");
  assert.deepEqual([...server.sent[0]], [0, 0]);
  assert.deepEqual([...server.sent[1]], [0x5a]);
  assert.equal(server.acceptOptions.allowHalfOpen, true);
});

test("fragmented VLESS headers are buffered until complete", async () => {
  const server = new FakeWebSocket();
  const socket = makeSocket();
  let connections = 0;
  attachVlessProxy(server, makeEnv(), () => {
    connections++;
    return socket;
  }, dnsMock());

  const frame = makeHeader();
  const split = 12;
  server.dispatch("message", frame.slice(0, split).buffer);
  await wait();
  assert.equal(connections, 0);

  server.dispatch("message", frame.slice(split).buffer);
  await wait(60);
  assert.equal(connections, 1);
  assert.deepEqual([...server.sent[0]], [0, 0]);
});

test("unauthorized UUID is rejected before any outbound connection", async () => {
  const server = new FakeWebSocket();
  let connections = 0;
  attachVlessProxy(server, makeEnv(null), () => {
    connections++;
    return makeSocket();
  }, dnsMock());

  server.dispatch("message", makeHeader().buffer);
  await wait(40);

  assert.equal(connections, 0);
  assert.equal(server.closeInfo.code, 1008);
});

test("private destinations are rejected before DNS and TCP", async () => {
  const server = new FakeWebSocket();
  let dnsCalls = 0;
  let connections = 0;
  attachVlessProxy(server, makeEnv(), () => {
    connections++;
    return makeSocket();
  }, async () => {
    dnsCalls++;
    throw new Error("DNS should not be called");
  });

  server.dispatch("message", makeHeader({ host: [127, 0, 0, 1] }).buffer);
  await wait(40);

  assert.equal(dnsCalls, 0);
  assert.equal(connections, 0);
  assert.equal(server.closeInfo.code, 1008);
});

test("DNS answer set is rejected if any address is private or malformed", async () => {
  await assert.rejects(
    resolvePublic("example.org", dnsMock({ a: ["1.1.1.1", "10.0.0.5"] })),
    /not publicly routable/
  );
  await assert.rejects(
    resolvePublic("example.org", dnsMock({ a: ["1.1.1.1", "999.1.1.1"] })),
    /not publicly routable/
  );
});

test("a failed AAAA lookup does not discard a valid public A answer", async () => {
  const result = await resolvePublic("example.org", async input => {
    const url = new URL(input);
    if (url.searchParams.get("type") === "AAAA") throw new Error("temporary AAAA failure");
    return new Response(JSON.stringify({
      Status: 0,
      Answer: [{ type: 1, data: "1.1.1.1" }]
    }), { status: 200, headers: { "content-type": "application/dns-json" } });
  });
  assert.equal(result, "1.1.1.1");
});

test("a failed A lookup does not discard a valid public AAAA answer", async () => {
  const result = await resolvePublic("example.org", async input => {
    const url = new URL(input);
    if (url.searchParams.get("type") === "A") throw new Error("temporary A failure");
    return new Response(JSON.stringify({
      Status: 0,
      Answer: [{ type: 28, data: "2606:4700:4700::1111" }]
    }), { status: 200, headers: { "content-type": "application/dns-json" } });
  });
  assert.equal(result, "2606:4700:4700::1111");
});

test("public IPv6 literals are accepted without a DNS lookup", async () => {
  const address = "2606:4700:4700::1111";
  assert.equal(await resolvePublic(address, async () => {
    throw new Error("DNS should not be called for an IP literal");
  }), address);
});

test("rejects non-IP values returned as DNS address records", async () => {
  await assert.rejects(
    resolvePublic("example.org", async () => new Response(JSON.stringify({
      Status: 0,
      Answer: [{ type: 1, data: "attacker-controlled.example" }]
    }), { status: 200, headers: { "content-type": "application/dns-json" } })),
    /not publicly routable/
  );
});
