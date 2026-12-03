import test from "node:test";
import assert from "node:assert/strict";
import { getVlessWebSocketPath, isValidVlessWebSocketPath } from "../src/vless-path.js";

test("derives a private endpoint only from a 256-bit hexadecimal secret", () => {
  const key = "aB".repeat(32);
  assert.equal(getVlessWebSocketPath({ WS_PATH: key }), "/connect/" + key.toLowerCase());
  assert.equal(getVlessWebSocketPath({ WS_PATH: "short" }), null);
  assert.equal(getVlessWebSocketPath({}), null);
  assert.equal(getVlessWebSocketPath({ WS_PATH: "g".repeat(64) }), null);
});

test("validates only the expected endpoint structure", () => {
  assert.equal(isValidVlessWebSocketPath("/connect/" + "f".repeat(64)), true);
  assert.equal(isValidVlessWebSocketPath("/ws"), false);
  assert.equal(isValidVlessWebSocketPath("/connect/" + "f".repeat(63)), false);
  assert.equal(isValidVlessWebSocketPath("/connect/" + "z".repeat(64)), false);
});
