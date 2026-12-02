import test from "node:test";
import assert from "node:assert/strict";
import {
  secureEqual,
  requireAdmin,
  adminBasePath,
  privateResponse
} from "../src/security.js";

test("constant-time comparison accepts identical tokens", () => {
  assert.equal(secureEqual("secret", "secret"), true);
});

test("comparison rejects different lengths and values", () => {
  assert.equal(secureEqual("secret", "secret2"), false);
  assert.equal(secureEqual("secret", "secrex"), false);
});

test("admin route requires an exact 64-character hexadecimal secret", () => {
  assert.equal(adminBasePath({ ADMIN_ROUTE_KEY: "a".repeat(64) }), "/workspace/" + "a".repeat(64));
  assert.equal(adminBasePath({ ADMIN_ROUTE_KEY: "a".repeat(63) }), null);
  assert.equal(adminBasePath({ ADMIN_ROUTE_KEY: "z".repeat(64) }), null);
  assert.equal(adminBasePath({}), null);
});

test("admin API requires a separate bearer secret of at least 32 characters", () => {
  const token = "T".repeat(48);
  const request = new Request("https://example.test/private", {
    headers: { authorization: "Bearer " + token }
  });
  assert.equal(requireAdmin(request, { ADMIN_TOKEN: token }), true);
  assert.equal(requireAdmin(request, { ADMIN_TOKEN: "short" }), false);
  assert.equal(requireAdmin(new Request("https://example.test/private"), { ADMIN_TOKEN: token }), false);
});

test("private responses receive no-store, no-referrer and no-index headers", async () => {
  const response = privateResponse(new Response("private"));
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.match(response.headers.get("x-robots-tag"), /noindex/);
  assert.match(response.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal(await response.text(), "private");
});
