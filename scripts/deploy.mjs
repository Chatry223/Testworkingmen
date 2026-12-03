import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";

function runWrangler(args) {
  return new Promise((resolve, reject) => {
    const windows = process.platform === "win32";
    const command = windows ? "npx.cmd" : "npx";
    const child = spawn(command, ["wrangler", ...args], {
      stdio: "inherit",
      shell: windows,
      env: process.env
    });
    child.once("error", reject);
    child.once("exit", code => {
      if (code === 0) resolve();
      else reject(new Error("Wrangler exited with code " + (code ?? "unknown")));
    });
  });
}

async function hasLocalSecretsFile(path) {
  let raw;
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }

  let secrets;
  try {
    secrets = JSON.parse(raw);
  } catch {
    throw new Error(path + " exists but is not valid JSON. Re-run npm run setup.");
  }

  if (
    !/^[a-f0-9]{64}$/i.test(secrets.ADMIN_ROUTE_KEY || "") ||
    !/^[a-f0-9]{64}$/i.test(secrets.WS_PATH || "") ||
    typeof secrets.ADMIN_TOKEN !== "string" ||
    secrets.ADMIN_TOKEN.length < 48
  ) {
    throw new Error("Local deployment secrets are incomplete or invalid. Re-run npm run setup.");
  }
  return true;
}

async function main() {
  const secretsPath = ".deployment-secrets.json";
  const isWorkersBuild = process.env.WORKERS_CI === "1";
  const useLocalSecretsFile = await hasLocalSecretsFile(secretsPath);

  if (!isWorkersBuild && !useLocalSecretsFile) {
    throw new Error(
      "Missing .deployment-secrets.json. Run npm run setup first, or deploy through Cloudflare Workers Builds with the required runtime secrets configured."
    );
  }

  const wrangler = await readFile("wrangler.toml", "utf8");
  const databaseId = wrangler.match(/^database_id\s*=\s*"([^"]+)"/m)?.[1];
  if (!databaseId || databaseId === "00000000-0000-0000-0000-000000000000") {
    throw new Error(
      "D1 is not provisioned. The Cloudflare Deploy flow should create the D1 binding automatically; for a local deployment run npm run setup first."
    );
  }

  process.stdout.write("Applying D1 migrations before Worker deployment...\n");
  await runWrangler(["d1", "migrations", "apply", "DB", "--remote"]);

  const deployArgs = ["deploy"];
  if (useLocalSecretsFile) {
    deployArgs.push("--secrets-file", secretsPath);
    process.stdout.write("Deploying Worker with the validated local secrets file...\n");
  } else if (isWorkersBuild) {
    process.stdout.write(
      "Workers Builds detected. Using runtime secrets configured in the Cloudflare deployment setup; no local secrets file is required.\n"
    );
  }

  await runWrangler(deployArgs);
  process.stdout.write("Worker deployment command completed.\n");
}

main().catch(error => {
  process.stderr.write("Deployment failed: " + error.message + "\n");
  process.exitCode = 1;
});
