import test from "node:test";
import assert from "node:assert/strict";
import { isBlockedIp, isBlockedDestination } from "../src/ip-policy.js";

test("blocks private and reserved IPv4 ranges", () => {
  for (const ip of [
    "0.0.0.0", "10.1.2.3", "127.0.0.1", "169.254.1.1",
    "172.16.0.1", "192.168.1.1", "100.64.0.1", "198.51.100.2",
    "203.0.113.4", "224.0.0.1", "255.255.255.255", "192.0.0.8"
  ]) assert.equal(isBlockedIp(ip), true, ip);
});

test("allows ordinary public IPv4", () => {
  for (const ip of ["1.1.1.1", "8.8.8.8", "93.184.216.34"]) {
    assert.equal(isBlockedIp(ip), false, ip);
  }
});

test("blocks private, local, multicast and special IPv6 ranges", () => {
  for (const ip of [
    "::", "::1", "fc00::1", "fd12:3456::1", "fe80::1",
    "ff02::1", "2001:db8::1", "2001:10::1", "2001:20::1",
    "2001:0::1", "2001:2::1", "2002:c000:0201::1",
    "64:ff9b::0808:0808", "::ffff:8.8.8.8", "4000::1"
  ]) assert.equal(isBlockedIp(ip), true, ip);
});

test("allows ordinary public IPv6 global-unicast addresses", () => {
  assert.equal(isBlockedIp("2606:4700:4700::1111"), false);
  assert.equal(isBlockedIp("2001:4860:4860::8888"), false);
});

test("rejects IPv4-mapped and malformed IPv6", () => {
  for (const ip of ["::ffff:127.0.0.1", "0:0:0:0:0:ffff:7f00:1", "2001:::1"]) {
    assert.equal(isBlockedIp(ip), true, ip);
  }
});

test("checks local names, invalid numeric hosts and sensitive ports", () => {
  assert.equal(isBlockedDestination("router.local", 443), true);
  assert.equal(isBlockedDestination("localhost", 443), true);
  assert.equal(isBlockedDestination("example.com", 445), true);
  assert.equal(isBlockedDestination("example.com", 443), false);
  assert.equal(isBlockedDestination("999.1.1.1", 443), true);
  assert.equal(isBlockedDestination("example.com", 0), true);
});

test("allows valid public IPv6 literals while rejecting local IPv6 literals", () => {
  assert.equal(isBlockedDestination("2606:4700:4700::1111", 443), false);
  assert.equal(isBlockedDestination("2001:4860:4860::8888", 443), false);
  assert.equal(isBlockedDestination("::1", 443), true);
  assert.equal(isBlockedDestination("fe80::1", 443), true);
});

test("rejects non-IP strings as malformed address values", () => {
  assert.equal(isBlockedIp("example.com"), true);
  assert.equal(isBlockedIp("999.1.1.1"), true);
  assert.equal(isBlockedIp("2001:::1"), true);
});
