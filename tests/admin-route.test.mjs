import test from "node:test";
import assert from "node:assert/strict";
import { handleWorkspace } from "../src/workspace.js";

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
  const request = new Request("https://volveedge.example" + basePath + "/");
  const response = await handleWorkspace(
    request,
    { ADMIN_ROUTE_KEY: routeKey, ASSETS: assets },
    new URL(request.url)
  );

  assert.equal(response.status, 200);
  assert.equal(await response.text(), "asset:/admin.html");
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.match(response.headers.get("x-robots-tag"), /noindex/);
  assert.match(response.headers.get("content-security-policy"), /default-src 'self'/);
});

test("legacy public admin entry points return 404", async () => {
  for (const path of ["/admin.html", "/admin.js", "/api/admin", "/api/admin/users"]) {
    const request = new Request("https://volveedge.example" + path);
    const response = await handleWorkspace(
      request,
      { ADMIN_ROUTE_KEY: routeKey, ASSETS: assets },
      new URL(request.url)
    );
    assert.equal(response.status, 404, path);
  }
});

test("unknown or unconfigured workspace paths return 404", async () => {
  const unknownRequest = new Request(
    "https://volveedge.example/workspace/" + "b".repeat(64) + "/"
  );
  const unknown = await handleWorkspace(
    unknownRequest,
    { ADMIN_ROUTE_KEY: routeKey, ASSETS: assets },
    new URL(unknownRequest.url)
  );

  const unconfiguredRequest = new Request("https://volveedge.example" + basePath + "/");
  const unconfigured = await handleWorkspace(
    unconfiguredRequest,
    { ASSETS: assets },
    new URL(unconfiguredRequest.url)
  );

  assert.equal(unknown.status, 404);
  assert.equal(unconfigured.status, 404);
});

test("knowing the route key does not bypass the admin bearer token", async () => {
  const request = new Request(
    "https://volveedge.example" + basePath + "/api/users"
  );
  const response = await handleWorkspace(
    request,
    { ADMIN_ROUTE_KEY: routeKey, ASSETS: assets },
    new URL(request.url)
  );

  assert.equal(response.status, 401);
  assert.equal(await response.text(), JSON.stringify({ error: "Unauthorized" }));
});

test("unrelated application paths are left to the main router", async () => {
  const request = new Request("https://volveedge.example/health");
  const response = await handleWorkspace(request, {}, new URL(request.url));
  assert.equal(response, null);
});


import { readFileSync } from "node:fs";

test("Wrangler sends all private admin resources through the Worker first", () => {
  const config = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  const block = config.match(/run_worker_first\s*=\s*\[([^\]]*)\]/s);
  assert.ok(block, "run_worker_first must be configured");
  for (const route of ["/workspace/*", "/admin.html", "/admin.js", "/api/*"]) {
    assert.ok(block[1].includes('"' + route + '"'), "missing Worker-first route: " + route);
  }
});
