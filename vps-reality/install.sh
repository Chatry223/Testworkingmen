#!/usr/bin/env bash
set -Eeuo pipefail

# VolveEdge Direct REALITY installer.
# Run on a fresh Ubuntu 22.04/24.04 VPS as root.

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run this installer as root (sudo)." >&2
  exit 1
fi

for cmd in curl jq openssl; do
  command -v "$cmd" >/dev/null 2>&1 || {
    echo "Missing dependency: $cmd" >&2
    exit 1
  }
done

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required. Install Docker Engine and the Compose plugin, then rerun." >&2
  exit 1
fi
docker compose version >/dev/null 2>&1 || {
  echo "Docker Compose plugin is required." >&2
  exit 1
}

read -r -p "VPS public IP or DNS hostname: " SERVER_ADDRESS
[[ "$SERVER_ADDRESS" =~ ^[A-Za-z0-9.:-]+$ ]] || { echo "Enter a hostname or IP address without a scheme or path." >&2; exit 1; }

read -r -p "Inbound TCP port [443]: " PORT
PORT="${PORT:-443}"
[[ "$PORT" =~ ^[0-9]{1,5}$ ]] && (( PORT >= 1 && PORT <= 65535 )) || {
  echo "Invalid TCP port." >&2
  exit 1
}

read -r -p "REALITY handshake/SNI hostname (a real TLS site): " SNI
[[ "$SNI" =~ ^[A-Za-z0-9.-]+$ && "$SNI" == *.* ]] || {
  echo "Enter a valid DNS hostname for the TLS handshake." >&2
  exit 1
}

INSTALL_DIR="${INSTALL_DIR:-/opt/volveedge-reality}"
mkdir -p "$INSTALL_DIR/data"
chmod 700 "$INSTALL_DIR" "$INSTALL_DIR/data"

IMAGE="${SINGBOX_IMAGE:-ghcr.io/sagernet/sing-box:latest}"
echo "Pulling sing-box image: $IMAGE"
docker pull "$IMAGE"

UUID="$(docker run --rm "$IMAGE" generate uuid | tail -n 1 | tr -d '\r')"
KEY_OUTPUT="$(docker run --rm "$IMAGE" generate reality-keypair)"
PRIVATE_KEY="$(printf '%s\n' "$KEY_OUTPUT" | awk -F': ' '/PrivateKey:/ {print $2; exit}')"
PUBLIC_KEY="$(printf '%s\n' "$KEY_OUTPUT" | awk -F': ' '/PublicKey:/ {print $2; exit}')"
SHORT_ID="$(openssl rand -hex 8)"

[[ -n "$UUID" && -n "$PRIVATE_KEY" && -n "$PUBLIC_KEY" && -n "$SHORT_ID" ]] || {
  echo "Could not generate REALITY credentials. Check the sing-box image version." >&2
  exit 1
}

jq -n \
  --arg uuid "$UUID" \
  --arg sni "$SNI" \
  --arg private_key "$PRIVATE_KEY" \
  --arg short_id "$SHORT_ID" \
  --argjson port "$PORT" \
  '{
    log: {level: "info", timestamp: true},
    inbounds: [{
      type: "vless",
      tag: "vless-reality-in",
      listen: "::",
      listen_port: $port,
      users: [{uuid: $uuid, flow: "xtls-rprx-vision"}],
      tls: {
        enabled: true,
        server_name: $sni,
        reality: {
          enabled: true,
          handshake: {server: $sni, server_port: 443},
          private_key: $private_key,
          short_id: [$short_id]
        }
      }
    }],
    outbounds: [{type: "direct", tag: "direct"}]
  }' > "$INSTALL_DIR/data/config.json"

chmod 600 "$INSTALL_DIR/data/config.json"
cp "$(dirname "$0")/compose.yml" "$INSTALL_DIR/compose.yml"

echo "Validating sing-box configuration..."
docker run --rm -v "$INSTALL_DIR/data:/etc/sing-box:ro" "$IMAGE" check -c /etc/sing-box/config.json

echo "Starting service..."
cd "$INSTALL_DIR"
docker compose up -d

if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow "$PORT/tcp"
fi

CLIENT_HOST="$SERVER_ADDRESS"
if [[ "$CLIENT_HOST" == *:* && "$CLIENT_HOST" != \\[ * ]]; then
  CLIENT_HOST="[$CLIENT_HOST]"
fi
LINK="vless://$UUID@$CLIENT_HOST:$PORT?encryption=none&flow=xtls-rprx-vision&security=reality&sni=$SNI&fp=chrome&pbk=$PUBLIC_KEY&sid=$SHORT_ID&type=tcp&headerType=none#VolveEdge-REALITY"

cat <<EOF

Deployment command completed.
Server config: $INSTALL_DIR/data/config.json
Service status: cd $INSTALL_DIR && docker compose ps
Logs:           cd $INSTALL_DIR && docker compose logs -f --tail=100

IMPORTANT:
- Ensure the VPS provider firewall/security group allows inbound TCP $PORT.
- If using a hostname for SERVER_ADDRESS, its DNS A/AAAA record must point directly to this VPS.
- Do not put this endpoint behind Cloudflare's orange-cloud proxy.
- Keep the private key and generated client link secret.
- A running container is not proof that the ISP/network permits the connection.

VLESS client link:
$LINK
EOF
