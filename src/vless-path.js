const PATH_PREFIX = "/connect/";

export function getVlessWebSocketPath(env) {
  const key = typeof env?.WS_PATH === "string" ? env.WS_PATH.toLowerCase() : "";
  if (!/^[a-f0-9]{64}$/.test(key)) return null;
  return PATH_PREFIX + key;
}

export function isValidVlessWebSocketPath(path) {
  return typeof path === "string" &&
    /^\/connect\/[a-f0-9]{64}$/i.test(path);
}
