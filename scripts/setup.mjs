import { randomBytes } from "node:crypto";
import { access, readFile, writeFile } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { provisionD1 } from "./provision-d1.mjs";

const API_ROOT = "https://api.cloudflare.com/client/v4";

function randomHex(bytes) {
  return randomBytes(bytes).toString("hex");
}

function runNodeScript(path) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path], {
      stdio: "inherit",
      env: process.env
    });
    child.once("error", reject);
    child.once("exit", code => {
      if (code === 0) resolve();
      else reject(new Error(`${path} exited with code ${code ?? "unknown"}`));
    });
  });
}

async function getWorkersSubdomain(token, accountId) {
  const response = await fetch(
    `${API_ROOT}/accounts/${accountId}/workers/subdomain`,
    { headers: { authorization: "Bearer " + token } }
  );
  if (!response.ok) return null;
  const payload = await response.json().catch(() => null);
  return payload?.success ? payload.result?.subdomain || null : null;
}

function ghIsAvailable() {
  const result = spawnSync("gh", ["auth", "status"], {
    stdio: "ignore",
    shell: process.platform === "win32"
  });
  return result.status === 0;
}

async function currentGitHubRepository() {
  const fromEnvironment = process.env.GITHUB_REPOSITORY || "";
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(fromEnvironment)) return fromEnvironment;
  const result = spawnSync("gh", ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"], {
    encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], shell: process.platform === "win32"
  });
  const repository = (result.stdout || "").trim();
  return result.status === 0 && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) ? repository : null;
}

function setGitHubSecret(name, value, repository) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "gh",
      ["secret", "set", name, "--repo", repository],
      {
        stdio: ["pipe", "ignore", "inherit"],
        shell: process.platform === "win32"
      }
    );
    child.once("error", reject);
    child.once("exit", code => {
      if (code === 0) resolve();
      else reject(new Error(`Could not set GitHub secret ${name}`));
    });
    child.stdin.end(value);
  });
}

function setGitHubVariable(name, value, repository) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "gh",
      ["variable", "set", name, "--repo", repository],
      {
        stdio: ["pipe", "ignore", "inherit"],
        shell: process.platform === "win32"
      }
    );
    child.once("error", reject);
    child.once("exit", code => {
      if (code === 0) resolve();
      else reject(new Error(`Could not set GitHub variable ${name}`));
    });
    child.stdin.end(value);
  });
}

async function configureGitHubAutoDeploy(secrets, workerUrl) {
  if (!ghIsAvailable()) {
    process.stdout.write(
      "GitHub CLI is not authenticated. Automatic GitHub deployment can be enabled later by adding the five secrets listed in README.\n"
    );
    return;
  }

  const repository = await currentGitHubRepository();
  if (!repository) {
    process.stdout.write("Could not identify the current GitHub repository; skipping GitHub Actions secret sync.\n");
    return;
  }
  try {
    await access(".github/workflows/deploy-cloudflare.yml");
  } catch {
    process.stdout.write("This repository has no Deploy Cloudflare GitHub Actions workflow; skipping GitHub Actions secret sync.\n");
    return;
  }

  const values = {
    CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
    ADMIN_ROUTE_KEY: secrets.ADMIN_ROUTE_KEY,
    ADMIN_TOKEN: secrets.ADMIN_TOKEN,
    WS_PATH: secrets.WS_PATH
  };

  try {
    for (const [name, value] of Object.entries(values)) {
      if (!value) throw new Error(`Missing value for ${name}`);
      await setGitHubSecret(name, value, repository);
    }

    await setGitHubVariable(
      "CLOUDFLARE_D1_NAME",
      process.env.CLOUDFLARE_D1_NAME || "volveedge",
      repository
    );
    if (workerUrl.startsWith("https://")) {
      await setGitHubVariable("WORKER_URL", workerUrl, repository);
    }

    process.stdout.write("GitHub Actions secrets configured. Triggering the automatic deployment workflow…\n");
    const trigger = spawnSync(
      "gh",
      ["workflow", "run", "deploy-cloudflare.yml", "--repo", repository, "--ref", "main"],
      { stdio: "inherit", shell: process.platform === "win32" }
    );
    if (trigger.status !== 0) {
      process.stdout.write("Secrets were saved; start deploy-cloudflare.yml once from the GitHub Actions page.\n");
    }
  } catch (error) {
    process.stdout.write(
      `GitHub secret synchronization was not completed: ${error.message}\nAdd the five required repository secrets manually; see README.\n`
    );
  }
}

async function main() {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;

  if (!token) {
    throw new Error(
      "Set CLOUDFLARE_API_TOKEN in PowerShell first. It needs D1 Read/Edit and Workers Scripts Edit permissions."
    );
  }
  if (!/^[a-f0-9]{32}$/i.test(accountId || "")) {
    throw new Error("Set CLOUDFLARE_ACCOUNT_ID to the 32-character Cloudflare account ID.");
  }

  process.stdout.write("Checking Cloudflare access and preparing D1…\n");
  const database = await provisionD1({ token, accountId });
  process.stdout.write(
    `D1 database ready (${database.created ? "created" : "reused"}).\n`
  );

  let secrets;
  let existingSecrets = null;
  try {
    existingSecrets = await readFile(".deployment-secrets.json", "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  if (existingSecrets === null) {
    secrets = {};
  } else {
    try {
      secrets = JSON.parse(existingSecrets);
    } catch {
      throw new Error(".deployment-secrets.json exists but is invalid JSON; refusing to rotate deployment keys automatically.");
    }
  }

  if (!/^[a-f0-9]{64}$/i.test(secrets.ADMIN_ROUTE_KEY || "")) {
    secrets.ADMIN_ROUTE_KEY = randomHex(32);
  }
  if (typeof secrets.ADMIN_TOKEN !== "string" || secrets.ADMIN_TOKEN.length < 48) {
    secrets.ADMIN_TOKEN = randomHex(48);
  }
  if (!/^[a-f0-9]{64}$/i.test(secrets.WS_PATH || "")) {
    secrets.WS_PATH = randomHex(32);
  }

  await writeFile(
    ".deployment-secrets.json",
    JSON.stringify(secrets, null, 2) + "\n",
    { encoding: "utf8", mode: 0o600 }
  );

  process.stdout.write("D1 migration and Worker deployment starting…\n");
  await runNodeScript("scripts/deploy.mjs");

  const workerName =
    (await readFile("wrangler.toml", "utf8")).match(/^name\s*=\s*"([^"]+)"/m)?.[1] ||
    "volveedge";
  const subdomain = await getWorkersSubdomain(token, accountId);
  const workerUrl = subdomain
    ? `https://${workerName}.${subdomain}.workers.dev`
    : "Set a workers.dev subdomain or custom domain in Cloudflare Dashboard";

  const result = [
    "VolveEdge deployment information",
    `WORKER_URL=${workerUrl}`,
    `ADMIN_URL=${subdomain ? workerUrl + "/workspace/" + secrets.ADMIN_ROUTE_KEY + "/" : "Build this from WORKER_URL and ADMIN_ROUTE_KEY"}`,
    `ADMIN_TOKEN=${secrets.ADMIN_TOKEN}`,
    `VLESS_WEBSOCKET_PATH=/connect/${secrets.WS_PATH}`,
    "",
    "Keep this file private. Do not upload it to GitHub or share it publicly."
  ].join("\n");

  await writeFile(".deployment-info.txt", result + "\n", {
    encoding: "utf8",
    mode: 0o600
  });

  process.stdout.write(
    "Deployment command completed. Private access details were saved to .deployment-info.txt.\n"
  );

  if (workerUrl.startsWith("https://") && process.env.SKIP_SMOKE_TEST !== "1") {
    process.stdout.write("Running the live VLESS/TLS smoke test…\n");
    await runNodeScript("scripts/live-check.mjs");
  } else if (process.env.SKIP_SMOKE_TEST === "1") {
    process.stdout.write("Live smoke test skipped because SKIP_SMOKE_TEST=1.\n");
  } else {
    process.stdout.write("Live smoke test skipped: configure a workers.dev subdomain or WORKER_URL first.\n");
  }

  await configureGitHubAutoDeploy(secrets, workerUrl);
}

main().catch(error => {
  process.stderr.write(`Setup failed: ${error.message}\n`);
  process.exitCode = 1;
});
