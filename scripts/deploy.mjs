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
      else reject(new Error(`Wrangler exited with code ${code ?? "unknown"}`));
    });
  });
}

async function main() {
  const secretsPath = ".deployment-secrets.json";
  let secrets;
  try {
    secrets = JSON.parse(await readFile(secretsPath, "utf8"));
  } catch {
    throw new Error("Missing .deployment-secrets.json. Run npm run setup first.");
  }

  if (
    !/^[a-f0-9]{64}$/i.test(secrets.ADMIN_ROUTE_KEY || "") ||
    !/^[a-f0-9]{64}$/i.test(secrets.WS_PATH || "") ||
    typeof secrets.ADMIN_TOKEN !== "string" ||
    secrets.ADMIN_TOKEN.length < 48
  ) {
    throw new Error("Deployment secrets are incomplete or invalid. Run npm run setup.");
  }

  const wrangler = await readFile("wrangler.toml", "utf8");
  const databaseId = wrangler.match(/^database_id\s*=\s*"([^"]+)"/m)?.[1];
  if (!databaseId || databaseId === "00000000-0000-0000-0000-000000000000") {
    throw new Error("D1 is not provisioned. Run npm run setup first.");
  }

  process.stdout.write("Applying D1 migrations before Worker deployment…\n");
  await runWrangler(["d1", "migrations", "apply", "DB", "--remote"]);

  process.stdout.write("Deploying Worker and encrypted runtime secrets…\n");
  await runWrangler(["deploy", "--secrets-file", secretsPath]);

  process.stdout.write("Deployment command completed. Run the live smoke test next.\n");
}

main().catch(error => {
  process.stderr.write(`Deployment failed: ${error.message}\n`);
  process.exitCode = 1;
});
