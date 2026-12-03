import test from "node:test";
import assert from "node:assert/strict";
import { singBoxConfig } from "../src/singbox.js";

const endpoint = "/connect/" + "c".repeat(64);

test("builds a Cloudflare-only sing-box config with the deployment endpoint", () => {
  const config = singBoxConfig(
    "edge.example.workers.dev",
    { uuid: "12345678-1234-4234-8234-123456789abc" },
    endpoint
  );

  assert.equal(config.inbounds[0].type, "mixed");
  assert.equal(config.inbounds[0].listen, "127.0.0.1");
  assert.equal(config.inbounds[0].listen_port, 2080);
  assert.equal(config.inbounds[0].set_system_proxy, true);
  assert.equal(config.outbounds[0].type, "vless");
  assert.equal(config.outbounds[0].server, "edge.example.workers.dev");
  assert.equal(config.outbounds[0].server_port, 443);
  assert.deepEqual(config.outbounds[0].tls.alpn, ["http/1.1"]);
  assert.equal(config.outbounds[0].transport.type, "ws");
  assert.equal(config.outbounds[0].transport.path, endpoint);
  assert.equal(config.route.final, "cloudflare");
  assert.equal(config.outbounds.length, 3);
  assert.ok(config.outbounds.some(outbound => outbound.tag === "direct"));
  assert.ok(config.outbounds.some(outbound => outbound.tag === "block"));
});

test("rejects a missing or invalid private endpoint key", () => {
  assert.throws(
    () => singBoxConfig("edge.example.workers.dev", { uuid: "u" }, "/ws"),
    /WS_PATH/
  );
});
