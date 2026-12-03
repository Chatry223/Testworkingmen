import { readFile, writeFile, rm, appendFile } from "node:fs/promises";
import { spawn } from "node:child_process";

const API_ROOT = "https://api.cloudflare.com/client/v4";

function runGh(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("gh", args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", code => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr.trim() || `gh ${args[0]} failed with exit code ${code}`));
    });
  });
}

async function resolveWorkerUrl() {
  const configured = process.env.WORKER_URL?.replace(/\/$/, "");
  if (configured) return configured;

  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !/^[a-f0-9]{32}$/i.test(accountId || "")) {
    throw new Error("Cloudflare credentials are unavailable for resolving the Worker URL.");
  }

  const response = await fetch(
    `${API_ROOT}/accounts/${accountId}/workers/subdomain`,
    { headers: { authorization: "Bearer " + token } }
  );
  const payload = await response.json().catch(() => null);
  const subdomain = payload?.success ? payload.result?.subdomain : null;
  if (!response.ok || !subdomain) {
    throw new Error("Could not resolve the workers.dev subdomain. Set the WORKER_URL repository variable.");
  }

  const config = await readFile("wrangler.toml", "utf8");
  const workerName = config.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
  if (!workerName) throw new Error("Could not read the Worker name from wrangler.toml.");
  return `https://${workerName}.${subdomain}.workers.dev`;
}

async function main() {
  const repository = process.env.GITHUB_REPOSITORY;
  const githubEnv = process.env.GITHUB_OUTPUT;
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!repository || !process.env.GH_TOKEN || !githubEnv || !summaryPath) {
    throw new Error("This script must run inside an authenticated GitHub Actions job.");
  }

  const isPrivate = await runGh(["repo", "view", repository, "--json", "isPrivate", "--jq", ".isPrivate"]);
  if (isPrivate !== "true") {
    await rm(".deployment-info.txt", { force: true });
    await appendFile(githubEnv, "private_repo=false\n", "utf8");
    await appendFile(
      summaryPath,
      "## VolveEdge deployment credentials\n\n" +
      "The repository is public, so private admin credentials were **not** exported. " +
      "Change the copied repository to **Private**, then run **Actions → Deploy Cloudflare → Run workflow** again. " +
      "The existing deployment keys are retained in GitHub Actions Secrets.\n",
      "utf8"
    );
    process.stdout.write("Repository is public; deployment credentials were not exported.\n");
    return;
  }

  const adminRouteKey = process.env.ADMIN_ROUTE_KEY || "";
  const adminToken = process.env.ADMIN_TOKEN || "";
  const wsPath = process.env.WS_PATH || "";
  if (!/^[a-f0-9]{64}$/i.test(adminRouteKey) ||
      !/^[a-f0-9]{64}$/i.test(wsPath) ||
      adminToken.length < 48) {
    throw new Error("Stable deployment secrets are missing or invalid.");
  }

  const workerUrl = await resolveWorkerUrl();
  const adminUrl = workerUrl + "/workspace/" + adminRouteKey.toLowerCase() + "/";
  const info = [
    "VolveEdge private deployment information",
    `WORKER_URL=${workerUrl}`,
    `ADMIN_URL=${adminUrl}`,
    `ADMIN_TOKEN=${adminToken}`,
    `VLESS_WEBSOCKET_PATH=/connect/${wsPath.toLowerCase()}`,
    "",
    "Keep this file private. Do not commit it or share it publicly."
  ].join("\n") + "\n";

  await writeFile(".deployment-info.txt", info, {
    encoding: "utf8",
    mode: 0o600
  });
  await appendFile(githubEnv, "private_repo=true\n", "utf8");
  await appendFile(
    summaryPath,
    "## VolveEdge deployment completed\n\n" +
    `Worker: ${workerUrl}\n\n` +
    "The private admin URL, admin token, and WebSocket endpoint are in the **volveedge-deployment-info** artifact for this workflow run. " +
    "Download it from the run's **Artifacts** section and keep it private.\n",
    "utf8"
  );
  process.stdout.write("Private deployment information prepared for artifact upload; secret values were not printed.\n");
}

main().catch(error => {
  process.stderr.write(`Deployment information step failed: ${error.message}\n`);
  process.exitCode = 1;
});
