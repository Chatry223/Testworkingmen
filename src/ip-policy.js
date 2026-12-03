const IPV4_BLOCKED = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4]
];

function parseIPv4(value) {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const numbers = parts.map(part =>
    /^(0|[1-9][0-9]{0,2})$/.test(part) ? Number(part) : -1
  );
  return numbers.every(number => number >= 0 && number <= 255)
    ? numbers
    : null;
}

function ipv4Number(parts) {
  return (((parts[0] * 256 + parts[1]) * 256 + parts[2]) * 256 + parts[3]);
}

function ipv4RangeContains(ip, rangeAddress, prefix) {
  const address = parseIPv4(rangeAddress);
  if (!address) return true;
  const value = ipv4Number(ip);
  const network = ipv4Number(address);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return ((value & mask) >>> 0) === ((network & mask) >>> 0);
}

function parseIPv6(value) {
  let input = value.toLowerCase().replace(/^\[|\]$/g, "");
  if (input.includes("%") || !input.includes(":")) return null;

  const dotted = input.match(/(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted) {
    const v4 = parseIPv4(dotted[1]);
    if (!v4) return null;
    const tail = [
      ((v4[0] << 8) | v4[1]).toString(16),
      ((v4[2] << 8) | v4[3]).toString(16)
    ];
    input = input.slice(0, input.length - dotted[1].length) + tail.join(":");
  }

  if ((input.match(/::/g) || []).length > 1) return null;
  const halves = input.split("::");
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];

  if ([...left, ...right].some(word => !/^[0-9a-f]{1,4}$/.test(word))) return null;

  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) ||
      (halves.length === 2 && missing < 1)) return null;

  const words = [
    ...left,
    ...Array(missing).fill("0"),
    ...right
  ].map(word => parseInt(word, 16));

  return words.length === 8 ? words : null;
}

function ipv6Prefix(words, prefix, expected) {
  const fullWords = Math.floor(prefix / 16);
  const remaining = prefix % 16;
  for (let index = 0; index < fullWords; index++) {
    if (words[index] !== expected[index]) return false;
  }
  if (remaining === 0) return true;
  const mask = (0xffff << (16 - remaining)) & 0xffff;
  return (words[fullWords] & mask) === (expected[fullWords] & mask);
}

function ipv6ToIPv4(words) {
  return [
    words[6] >> 8,
    words[6] & 255,
    words[7] >> 8,
    words[7] & 255
  ];
}

export function isBlockedIp(ip) {
  if (typeof ip !== "string" || !ip) return true;

  const v4 = parseIPv4(ip);
  if (v4) {
    return IPV4_BLOCKED.some(([address, prefix]) =>
      ipv4RangeContains(v4, address, prefix)
    );
  }

  // Reject malformed numeric IPv4 variants and malformed IPv6 literals.
  if (/^[0-9.]+$/.test(ip) || ip.includes(":")) {
    const v6 = parseIPv6(ip);
    if (!v6) return true;

    // Only the IPv6 global-unicast allocation 2000::/3 is accepted.
    if (!ipv6Prefix(v6, 3, [0x2000, 0, 0, 0, 0, 0, 0, 0])) return true;

    // Documentation, ORCHID, protocol-assignment and transition ranges.
    if (ipv6Prefix(v6, 32, [0x2001, 0x0db8, 0, 0, 0, 0, 0, 0])) return true;
    if (ipv6Prefix(v6, 28, [0x2001, 0x0010, 0, 0, 0, 0, 0, 0])) return true;
    if (ipv6Prefix(v6, 28, [0x2001, 0x0020, 0, 0, 0, 0, 0, 0])) return true;
    if (ipv6Prefix(v6, 16, [0x2002, 0, 0, 0, 0, 0, 0, 0])) return true;

    // NAT64 well-known and local-use prefixes are not accepted as destinations.
    if (ipv6Prefix(v6, 96, [0x0064, 0xff9b, 0, 0, 0, 0, 0, 0])) return true;
    if (ipv6Prefix(v6, 48, [0x0064, 0xff9b, 0x0001, 0, 0, 0, 0, 0])) return true;

    // Explicitly block IPv4-mapped and IPv4-compatible addresses.
    const allZeroPrefix = v6.slice(0, 6).every(word => word === 0);
    if (allZeroPrefix) return true;

    // Reject malformed or non-global IPv4-embedded transition addresses.
    if (ipv6Prefix(v6, 96, [0, 0, 0, 0, 0, 0xffff, 0, 0])) {
      return true;
    }

    return false;
  }

  return false;
}

export function isBlockedDestination(host, port) {
  if (typeof host !== "string" || !Number.isInteger(port) || port < 1 || port > 65535) {
    return true;
  }

  const value = host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!value || value.length > 253) return true;

  if (
    ["localhost", "localhost.localdomain"].includes(value) ||
    value.endsWith(".localhost") ||
    value.endsWith(".local") ||
    value.endsWith(".internal") ||
    value.endsWith(".test") ||
    value.endsWith(".invalid") ||
    value.endsWith(".example") ||
    value.endsWith(".home.arpa")
  ) return true;

  if (value.includes(":") || /^[0-9.]+$/.test(value)) {
    if (isBlockedIp(value)) return true;
    // A numeric address that did not parse as IPv4 is not a valid hostname.
    if (!parseIPv4(value)) return true;
  }

  if ([25, 135, 137, 138, 139, 445].includes(port)) return true;
  return false;
}
