# VolveEdge — Cloudflare Worker edition

VolveEdge is a personal, Cloudflare-only VLESS over WebSocket/TLS project. It uses a Cloudflare Worker for the client-facing WebSocket endpoint, Workers TCP sockets for outbound TCP, D1 for user records, and a small private admin workspace.

This setup assumes you have the written Cloudflare authorization required for this exact use. Keep that authorization active and applicable to the Worker, account, and traffic you deploy.

## What is included

- VLESS TCP inbound over a Worker WebSocket endpoint
- A per-deployment, random 256-bit WebSocket path key (`WS_PATH`)
- D1 user records with create, disable, enable, delete, and subscription generation
- sing-box client configuration download
- A private admin route derived from `ADMIN_ROUTE_KEY`, with a separate `ADMIN_TOKEN`
- Private, no-store admin responses and a restrictive Content Security Policy
- Destination validation: private/reserved IPs, local names, malformed numeric addresses, and sensitive ports are rejected
- DNS A and AAAA lookups are checked before opening the TCP socket
- Bounded handshake, frame size, queued input, WebSocket output buffering, and TCP connection timeout
- A one-command Windows setup that provisions D1, creates secrets, migrates the database, deploys the Worker, and runs an end-to-end smoke test
- Optional GitHub Actions deployment after successful CI

The Cloudflare Worker deployment has **no VPS dependency**. The historical `relay/` files are not imported by the Worker and are not part of this deployment path.

## Important boundaries

The random WebSocket path makes the endpoint non-obvious and removes the old public `/ws` route. The Worker also uses generic responses for unknown paths and does not expose a product banner on `/health`.

This is ordinary endpoint privacy and hardening; it does **not** make TLS/VLESS traffic invisible, change the standard TLS fingerprint, guarantee that a network will not classify or block the traffic, or bypass a network's access policy.

The Worker protocol is TCP-only:

- UDP, QUIC, WireGuard, and REALITY are not implemented.
- Outbound TCP to Cloudflare IP ranges, private addresses, loopback, and the Worker's own endpoint is restricted by Cloudflare's runtime.
- Cloudflare blocks outbound TCP port 25.
- TCP egress is sourced from a prefix outside Cloudflare's published public IP ranges; do not assume the destination sees a normal Cloudflare anycast address.
- Some destinations may be unreachable because of their IP range, firewall, or port policy.
- Cloudflare runtime updates can drain existing WebSocket connections for up to 20 minutes; crashes or resource pressure can interrupt them earlier. Clients should reconnect automatically.
- Workers Free currently has a 100,000-request daily limit. Each new WebSocket session starts a Worker request. Check the current plan limits before using it regularly.
- The sing-box profile creates a local mixed proxy at `127.0.0.1:2080` and requests automatic OS system-proxy configuration. This works on supported desktop systems; Android/iOS clients may require their own TUN or HTTP-proxy mode. This profile does not create a TUN interface.
- The smoke test proves one live TCP/TLS/HTTP route to a public test domain. It does not prove that every internet destination or application will work.

## Requirements

- Windows 10/11 or Windows Server with PowerShell 5.1+ or PowerShell 7
- Node.js 22.12 or later
- npm
- A Cloudflare account with Workers and D1 enabled
- A Cloudflare API token with access to list/create D1 databases and deploy Workers
- Written Cloudflare authorization covering this exact use, as applicable to your account

## One-click GitHub deployment

Use the official [Deploy to Cloudflare button](https://deploy.workers.cloudflare.com/?url=https://github.com/Chatry223/Testworkingmen). Cloudflare copies the public source repository into your GitHub account and builds the copy through **Workers Builds**.

During the setup flow, provide the three Worker secrets described in the Cloudflare bindings form:

- `ADMIN_ROUTE_KEY`: a private random 64-character hexadecimal value. It is part of the private admin URL.
- `ADMIN_TOKEN`: a separate cryptographically random value of at least 48 characters. It protects the admin API.
- `WS_PATH`: a separate random 64-character hexadecimal value. It is part of the VLESS WebSocket endpoint.

Save all three values in a password manager before completing deployment. Cloudflare does not reveal secret values after they have been saved. Do not reuse the same value for different secrets.

The Deploy to Cloudflare flow automatically provisions resources declared in `wrangler.toml`, including D1, and updates the D1 database ID in the copied repository. The deploy command then applies migrations using the `DB` binding and deploys the Worker. The updated deploy script no longer requires a local `.deployment-secrets.json` file in this Cloudflare-managed build environment. For local Windows setup, the existing secure setup script still creates and uses that file.

**Important:** this button's automatic D1 provisioning does not explicitly request the EU jurisdiction lock. If you require D1 to be restricted to the EU jurisdiction, use the Windows setup script below, which creates D1 with `jurisdiction: eu`. Do not assume that a database created by the button is EU-jurisdiction restricted.

The Deploy to Cloudflare build does not create the local `.deployment-info.txt` file or run the full live VLESS/TLS smoke test. Keep the three secret values you entered, then verify the deployed Worker and use the live smoke test from a local setup with `WORKER_URL` configured. A successful build alone is not proof that the connection works.

Keep the new GitHub repository private when possible. The copied repository is the source for future deployments; pushes to its connected branch can trigger Cloudflare Workers Builds again.

## One-command Windows installation

Clone or download this repository, open PowerShell in its root folder, and run:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-cloudflare.ps1
```

The script asks for the Cloudflare API token as a hidden secure-string input, then asks for the 32-character Account ID. It installs npm dependencies and runs `npm run setup`.

The API token needs, at minimum:

- Account / D1 / Read
- Account / D1 / Write
- Account / Workers Scripts / Edit

If the account's Workers subdomain lookup requires an additional read permission, add the relevant Workers Scripts read permission. Use a scoped API token rather than the Global API Key.

The setup process then:

1. Finds the existing D1 database named `volveedge`, or creates it in the EU jurisdiction.
2. Writes the returned database UUID into `wrangler.toml`.
3. Generates independent random secrets for the admin URL, admin token, and WebSocket endpoint.
4. Stores them locally in `.deployment-secrets.json` (ignored by Git).
5. Applies D1 migrations remotely before deploying the Worker.
6. Deploys the Worker and static assets with Wrangler's encrypted secret-file option.
7. Runs the live smoke test: Worker health, old-route rejection, admin API, D1 CRUD, subscription output, VLESS WebSocket, outbound TCP, TLS, and an HTTP response.
8. If GitHub CLI is installed and authenticated with write access to this repository, adds the deployment secrets to GitHub Actions and enables automatic deployment.

The setup script does not put API tokens or generated keys into source-controlled files. Do not copy `.deployment-secrets.json` or `.deployment-info.txt` into Git, cloud drives, screenshots, or public messages.

### Output files

- `.deployment-info.txt`: Worker URL, private admin URL, admin token, and endpoint path. Keep private.
- `.deployment-secrets.json`: the Worker secrets needed for redeployment. Keep private.
- `wrangler.toml`: receives the real D1 database ID during setup; the repository contains only a placeholder until then.

The D1 jurisdiction is selected at database creation. Cloudflare does not allow changing that jurisdiction after the database has been created; choose EU deliberately for this deployment.

## Admin and client usage

Open the `ADMIN_URL` shown in `.deployment-info.txt`. Expand “تنظیمات پیشرفته” and enter the separate `ADMIN_TOKEN`.

The admin workspace can:

- Create a user
- List users and copy a subscription link
- Enable or disable a user
- Delete a user

The public page has no admin link. The old `/admin.html`, `/admin.js`, `/api/admin/*`, and `/ws` entry points return 404. The VLESS endpoint is `/connect/<64-hex-secret>`; its random component is not published in the landing page.

Create a user from the admin workspace, copy its subscription URL, and import that URL or the downloaded JSON in a compatible sing-box client. The generated profile listens locally on `127.0.0.1:2080` and asks sing-box to enable the operating system's system proxy automatically on supported desktop platforms.

## Live verification and redeployment

To repeat the end-to-end test after deployment:

```powershell
npm run smoke-test
```

To redeploy locally after changing code:

```powershell
npm run deploy
```

`npm run deploy` requires a real D1 ID in `wrangler.toml` and Cloudflare Wrangler authentication. If `.deployment-secrets.json` exists, the script validates and uploads that local secret file; if it is absent, the script deploys without replacing the secrets already configured for the Cloudflare Worker. The deploy script applies D1 migrations before publishing the Worker.

To intentionally skip the live smoke test during initial setup, set `SKIP_SMOKE_TEST=1` before running setup. This is not recommended: a successful build or CI run alone does not establish that the real tunnel works.

## Automatic GitHub deployment

If `gh auth status` succeeds and the authenticated GitHub account can write repository secrets, setup will create these repository Actions secrets:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `ADMIN_ROUTE_KEY`
- `ADMIN_TOKEN`
- `WS_PATH`

It also writes `WORKER_URL` as a repository Actions variable when a workers.dev URL is available.

If GitHub CLI is not installed or authenticated, add the five secrets manually under:

**GitHub repository → Settings → Secrets and variables → Actions → New repository secret**

Optionally add the repository variable `WORKER_URL` if you use a custom domain or want to pin the smoke test to a specific Worker URL.

The `Deploy Cloudflare` workflow deploys a tested `main` push after CI succeeds. It provisions or reuses D1, applies migrations, uploads Worker secrets, deploys the Worker and assets, and runs the live smoke test. Until all five secrets are configured, the workflow safely skips deployment.

## Development and tests

```powershell
npm install
npm test
npx wrangler deploy --dry-run
```

GitHub Actions runs:

- Unit tests for VLESS parsing, destination policy, endpoint routing, and the proxy data path
- Dependency audit that fails on High or Critical vulnerabilities
- Syntax checks for Worker, admin, setup, deploy, and smoke-test code
- Wrangler dry-run bundle validation

A green CI means the source, tests, and Worker bundle pass automated validation. It does not replace the live smoke test against your own deployed Cloudflare account.

## Project layout

- `src/index.js`: Worker request routing
- `src/proxy.js`: Cloudflare TCP socket adapter
- `src/proxy-core.js`: VLESS authentication, DNS validation, TCP relay, flow control, timeout, and cleanup
- `src/protocol/vless.js`: VLESS request header parser
- `src/vless-path.js`: secret-derived WebSocket endpoint
- `src/ip-policy.js`: public destination policy
- `src/subscriptions.js`: D1 user and subscription functions
- `src/admin.js`, `src/workspace.js`, `public/admin.*`: private admin workspace
- `src/singbox.js`: Cloudflare-only sing-box profile
- `migrations/`: D1 schema
- `scripts/setup-cloudflare.ps1`, `scripts/setup.mjs`: automatic setup
- `scripts/provision-d1.mjs`: idempotent D1 creation and config update
- `scripts/deploy.mjs`: migration-first local deployment
- `scripts/live-check.mjs`: live end-to-end tunnel test
- `.github/workflows/`: CI and optional automatic Cloudflare deployment
