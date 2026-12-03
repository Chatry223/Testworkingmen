import { randomBytes } from "node:crypto";
import { appendFile } from "node:fs/promises";
import { spawn } from "node:child_process";

function randomHex(bytes) {
  return randomBytes(bytes).toString("hex");
}

function validate(name, value) {
  if (name === "ADMIN_ROUTE_KEY" || name === "WS_PATH") {
    return /^[a-f0-9]{64}$/i.test(value || "");
  }
  if (name === "ADMIN_TOKEN") {
    return typeof value === "string" && value.length >= 48;
  }
  return false;
}

function saveRepositorySecret(name, value, repository) {
  return new Promise((resolve, reject) => {
    const child = spawn("gh", ["secret", "set", name, "--repo", repository], {
      stdio: ["pipe", "ignore", "pipe"],
      env: process.env
    });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", code => {
      if (code === 0) resolve();
      else reject(new Error(
        `Could not persist ${name} in GitHub Actions Secrets (exit ${code ?? "unknown"}): ${stderr.trim() || "check the workflow Actions: write permission"}`
      ));
    });
    child.stdin.end(value);
  });
}

async function main() {
  const repository = process.env.GITHUB_REPOSITORY || "";
  const githubEnv = process.env.GITHUB_ENV;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("GITHUB_REPOSITORY is missing or invalid.");
  }
  if (!process.env.GH_TOKEN) {
    throw new Error("GH_TOKEN is missing; the workflow needs Actions write permission.");
  }

  const definitions = [
    { name: "ADMIN_ROUTE_KEY", bytes: 32 },
    { name: "ADMIN_TOKEN", bytes: 48 },
    { name: "WS_PATH", bytes: 32 }
  ];

  const values = {};
  for (const definition of definitions) {
    const supplied = process.env[definition.name] || "";
    const value = validate(definition.name, supplied)
      ? supplied
      : randomHex(definition.bytes);

    if (value !== supplied) {
      await saveRepositorySecret(definition.name, value, repository);
    }
    values[definition.name] = value;
  }

  if (!githubEnv) {
    throw new Error("GITHUB_ENV is unavailable; run this script inside GitHub Actions.");
  }

  const envLines = Object.entries(values).map(([name, value]) => `${name}=${value}\n`).join("");
  await appendFile(githubEnv, envLines, { encoding: "utf8", mode: 0o600 });

  process.stdout.write(
    "Stable private Worker secrets are ready and stored in GitHub Actions Secrets. Values were not printed.\n"
  );
}

main().catch(error => {
  process.stderr.write(`Deployment secret setup failed: ${error.message}\n`);
  process.exitCode = 1;
});
