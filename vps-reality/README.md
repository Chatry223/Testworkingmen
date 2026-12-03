# VolveEdge Direct REALITY (VPS)

This is a separate transport from the Cloudflare Worker/WebSocket path. It runs sing-box directly on a Linux VPS and exposes VLESS + REALITY over TCP. Cloudflare Workers, D1, WebSocket, and the old relay are not in the data path.

## Why this path exists

The Worker path depends on Cloudflare WebSocket and Workers TCP egress. This option removes those dependencies. It still cannot guarantee reachability: a provider, firewall, ISP, or national network can block the VPS IP, TCP port, or protocol.

## Requirements

- A fresh Ubuntu 22.04 or 24.04 VPS with a public IPv4 or IPv6 address
- Root access
- Docker Engine and Docker Compose plugin
- Inbound TCP access on the selected port (default 443)
- A real DNS hostname for the REALITY handshake/SNI target

## Install

Copy this directory to the VPS, then run:

```bash
chmod +x install.sh
sudo ./install.sh
```

The installer:
1. Pulls the sing-box container image.
2. Generates a VLESS UUID, REALITY keypair, and short ID.
3. Writes and validates the server configuration.
4. Starts the service with Docker Compose.
5. Opens the selected port in UFW when UFW is active.
6. Prints a VLESS share link for compatible clients.

Use the generated link with a current sing-box, v2rayN/Xray, or Hiddify client that supports VLESS REALITY and Vision flow.

## Network and DNS

- If the connection address is a hostname, point its DNS record directly to the VPS.
- Do not proxy the record through Cloudflare's orange-cloud proxy; this transport is direct TCP, not Cloudflare Worker WebSocket.
- Allow the selected TCP port in both the VPS firewall and provider security group.
- Keep the VPS clock synchronized. TLS-based authentication is time-sensitive.
- If TCP/443 is blocked on the route, test another provider-approved listening port rather than assuming the service is broken.

## Operations

```bash
cd /opt/volveedge-reality
docker compose ps
docker compose logs -f --tail=100
docker compose restart
```

The private key is stored in `data/config.json`; protect that file and the client share link. Do not commit generated configuration, keys, or share links to Git.

## Limits

This is a single-user starter deployment, not a public multi-tenant panel. It does not include D1, quotas, user CRUD, Telegram, or a browser deployer. It is not a promise of invisibility or guaranteed censorship resistance. REALITY changes the handshake model but does not make an endpoint immune to blocking or traffic analysis.

For production use, pin `SINGBOX_IMAGE` to a reviewed sing-box release tag instead of relying on `latest`.
