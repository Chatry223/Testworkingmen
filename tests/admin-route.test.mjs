import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const routeKey = "a".repeat(64);
const basePath = "/workspace/" + routeKey;
const assets = {
  async fetch(request) {
    return new Response("asset:" + new URL(request.url).pathname, {
      headers: { "content-type": "text/plain" }
    });
  }
};

test("workspace is served only at the configured route and gets private headers", async () => {
  const response = await worker.fetch(
    new Request("https://volveedge.example" + basePath + "/"),
    { ADMIN_ROUTE_KEY: routeKey, ASSETS: assets }
  );

  assert.equal(response.status, 200);
  assert.equal(await response.text(), "asset:/admin.html");
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.match(response.headers.get("x-robots-tag"), /noindex/);
  assert.match(response.headers.get("content-security-policy"), /default-src 'self'/);
});

test("legacy public admin entry points return 404", async () => {
  for (const path of ["/admin.html", "/admin.js", "/api/admin", "/api/admin/users"]) {
    const response = await worker.fetch(
      new Request("https://volveedge.example" + path),
      { ADMIN_ROUTE_KEY: routeKey, ASSETS: assets }
    );
    assert.equal(response.status, 404, path);
  }
});

test("unknown or unconfigured workspace paths return 404", async () => {
  const unknown = await worker.fetch(
    new Request("https://volveedge.example/workspace/" + "b".repeat(64) + "/"),
    { ADMIN_ROUTE_KEY: routeKey, ASSETS: assets }
  );
  const unconfigured = await worker.fetch(
    new Request("https://volveedge.example" + basePath + "/"),
    { ASSETS: assets }
  );
  assert.equal(unknown.status, 404);
  assert.equal(unconfigured.status, 404);
});

test("knowing the route key does not bypass the admin bearer token", async () => {
  const response = await worker.fetch(
    new Request("https://volveedge.example" + basePath + "/api/users"),
    { ADMIN_ROUTE_KEY: routeKey, ASSETS: assets }
  );
  assert.equal(response.status, 401);
  assert.equal(await response.text(), JSON.stringify({ error: "Unauthorized" }));
});
