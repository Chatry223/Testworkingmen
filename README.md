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
- There is no per-user bandwidth quota, usage metering, concurrent-session limit, or per-user rate limiter. Treat each subscription UUID as a bearer credential: anyone who obtains it can use that user's access until the user is disabled or deleted. Keep this deployment private and issue subscriptions only to trusted users; it is not hardened for public multi-tenant use.

## Requirements

- Windows 10/11 or Windows Server with PowerShell 5.1+ or PowerShell 7
- Node.js 22.12 or later
- npm
- A Cloudflare account with Workers and D1 enabled
- A Cloudflare API token with access to list/create D1 databases and deploy Workers
- Written Cloudflare authorization covering this exact use, as applicable to your account

## One-click Cloudflare deployment

Use the official Cloudflare Deploy flow. It creates a copy of this public repository in your GitHub account, connects it to Cloudflare Workers Builds, provisions the D1 binding, and deploys the Worker:

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Chatry223/Testworkingmen)

Sign in to GitHub and Cloudflare and approve the requested access. You do not need to create or paste a Cloudflare API token. Cloudflare manages the build credentials and automatically provisions resources declared in `wrangler.toml`, including the D1 database. The deployment updates the copied `wrangler.toml` with the provisioned D1 ID. Cloudflare's Deploy flow uses D1's default automatic data placement; it does **not** request the EU jurisdiction lock. D1's jurisdiction can only be selected at database creation and cannot be changed later. For a database that must be restricted to the EU, use the Windows setup script below, which explicitly creates D1 with `jurisdiction: eu`, or create an EU-jurisdiction D1 database in the dashboard before configuring a deployment that reuses it.

### Required runtime secrets

The Worker needs three private runtime secrets. The Deploy flow can use the declarations in `package.json` and `.dev.vars.example` to guide their configuration. Generate independent random values before deployment:

```bash
node -e "const c=require('node:crypto'); console.log('ADMIN_ROUTE_KEY='+c.randomBytes(32).toString('hex')); console.log('ADMIN_TOKEN='+c.randomBytes(48).toString('hex')); console.log('WS_PATH='+c.randomBytes(32).toString('hex'))"
```

Paste the three generated values into the Deploy flow's Worker secret prompts when asked. The `.dev.vars.example` file and `package.json` binding descriptions are included to guide the Deploy form. Configure all three as **Worker Secrets**, not plaintext variables, and keep a private copy of the generated values. If the Deploy flow does not prompt for them, add them in **Cloudflare Dashboard → Workers & Pages → volveedge → Settings → Variables and Secrets → Worker secrets**, then deploy again:

- `ADMIN_ROUTE_KEY`: 64 hexadecimal characters; forms the private workspace URL.
- `ADMIN_TOKEN`: at least 48 characters; use it to authenticate to the workspace.
- `WS_PATH`: 64 hexadecimal characters; forms the private VLESS WebSocket endpoint.

**D1 migration permission:** the documented default Workers Builds API token permissions do not list D1. This project runs `wrangler d1 migrations apply DB --remote`, which needs D1 write access. If the deployment fails at the migration step with an authorization/permission error, open **Cloudflare Dashboard → My Profile → API Tokens**, edit the token attached to Workers Builds, and grant the required Account D1 Read and Write permissions. Keep the token scoped to the intended account. 

Cloudflare Workers Builds sets `WORKERS_CI=1`. The `npm run deploy` script detects this mode, applies D1 migrations, and runs `wrangler deploy` without expecting the local `.deployment-secrets.json` file. Existing runtime secrets are managed by Cloudflare and are not printed in build logs. Local deployments continue to use the protected `.deployment-secrets.json` created by `npm run setup`.

After deployment, copy the Worker URL from the Cloudflare dashboard. Your private workspace URL is:

```text
https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/workspace/ADMIN_ROUTE_KEY/
```

Open it, expand “تنظیمات پیشرفته”, and enter `ADMIN_TOKEN`. The VLESS endpoint path is `/connect/WS_PATH`. Keep the three values private; Cloudflare does not reveal saved Worker Secret values later.

A successful build/deploy log confirms publication, not end-to-end tunnel connectivity. Check `https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/health` and then run the live smoke test with the private values available locally. The `/health` endpoint is only a basic Worker liveness check; it does not prove D1 access, secret configuration, or VLESS connectivity.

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

## Alternate GitHub Actions deployment

The source template also contains an optional GitHub Actions workflow under `.github/workflows/`. This is an alternative to Cloudflare Workers Builds, not a second deployment system that needs to be enabled at the same time.

The official Deploy to Cloudflare flow creates the `Chatry223/volveedge` copy and connects it to Workers Builds. That flow uses Cloudflare's connected build settings and does not depend on the optional GitHub Actions workflow. Future pushes to the connected branch are built by Workers Builds automatically.

To use GitHub Actions instead, keep the workflow files in your repository and add these repository Actions secrets:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `ADMIN_ROUTE_KEY`
- `ADMIN_TOKEN`
- `WS_PATH`

The Cloudflare token needs D1 Read/Write and Workers Scripts Edit permissions. The workflow provisions/reuses an EU D1 database, applies migrations, deploys the Worker and runs the live smoke test. Do not configure these GitHub secrets merely for the Workers Builds path.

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


## Alternative: direct VPS transport (VLESS + REALITY)

If the Cloudflare Worker/WebSocket route is unreachable on a network, this repository now includes a separate direct-VPS option. It runs sing-box with VLESS + REALITY over TCP; Cloudflare Workers and D1 are not in the traffic path.

See [vps-reality/README.md](vps-reality/README.md). This option requires a Linux VPS with a public IP and an allowed inbound TCP port. It is not a guaranteed bypass: VPS IPs and protocols can also be blocked. Do not deploy it behind Cloudflare's orange-cloud proxy.
