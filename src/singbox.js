import { isValidVlessWebSocketPath } from "./vless-path.js";

export function singBoxConfig(host, user, wsPath) {
  if (!isValidVlessWebSocketPath(wsPath)) {
    throw new Error("WS_PATH is not configured with a valid private endpoint key");
  }

  return {
    log: { level: "warn" },
    inbounds: [{
      type: "mixed",
      tag: "local-proxy",
      listen: "127.0.0.1",
      listen_port: 2080,
      set_system_proxy: true
    }],
    outbounds: [{
      type: "vless",
      tag: "cloudflare",
      server: host,
      server_port: 443,
      uuid: user.uuid,
      network: "tcp",
      tls: {
        enabled: true,
        server_name: host,
        alpn: ["http/1.1"]
      },
      transport: {
        type: "ws",
        path: wsPath,
        headers: { Host: host }
      }
    }, {
      type: "direct",
      tag: "direct"
    }, {
      type: "block",
      tag: "block"
    }],
    route: {
      auto_detect_interface: true,
      final: "cloudflare"
    }
  };
}
