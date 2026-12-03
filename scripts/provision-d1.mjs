import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const API_ROOT = "https://api.cloudflare.com/client/v4";

async function cloudflareRequest(path, token, options = {}) {
  const response = await fetch(API_ROOT + path, {
    ...options,
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
      ...(options.headers || {})
    }
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    const details = payload?.errors?.map(error => error.message).filter(Boolean).join("; ");
    throw new Error(details || `Cloudflare API request failed (${response.status})`);
  }
  return payload.result;
}

export async function provisionD1({
  token = process.env.CLOUDFLARE_API_TOKEN,
  accountId = process.env.CLOUDFLARE_ACCOUNT_ID,
  databaseName = process.env.CLOUDFLARE_D1_NAME || null,
  configPath = resolve("wrangler.toml")
} = {}) {
  if (!token || token.length < 20) {
    throw new Error("Set CLOUDFLARE_API_TOKEN in the environment first.");
  }
  if (!/^[a-f0-9]{32}$/i.test(accountId || "")) {
    throw new Error("CLOUDFLARE_ACCOUNT_ID must be the 32-character account ID.");
  }
  const initialConfig = await readFile(configPath, "utf8");
  const configuredDatabaseName = initialConfig.match(/^database_name\\s*=\\s*"([^"]+)"/m)?.[1];
  databaseName = databaseName || configuredDatabaseName || "volveedge";
  if (!/^[a-zA-Z0-9_-]{1,63}$/.test(databaseName)) {
    throw new Error("The D1 database name must be 1-63 letters, numbers, underscores or hyphens.");
  }

  const accountPath = `/accounts/${accountId}`;
  const query = new URLSearchParams({ name: databaseName, per_page: "100" });
  const databases = await cloudflareRequest(
    `${accountPath}/d1/database?${query}`,
    token
  );

  let database = databases.find(item => item.name === databaseName);
  let created = false;

  if (database && database.jurisdiction !== "eu") {
    throw new Error(
      `D1 database "${databaseName}" already exists without an explicit EU jurisdiction. Set CLOUDFLARE_D1_NAME to a new unused name to create an EU database; the existing database was not changed.`
    );
  }

  if (!database) {
    database = await cloudflareRequest(
      `${accountPath}/d1/database`,
      token,
      {
        method: "POST",
        body: JSON.stringify({
          name: databaseName,
          jurisdiction: "eu"
        })
      }
    );
    created = true;
  }

  const databaseId = database.uuid || database.id;
  if (!/^[a-f0-9-]{36}$/i.test(databaseId || "")) {
    throw new Error("Cloudflare did not return a valid D1 database identifier.");
  }

  let config = await readFile(configPath, "utf8");
  const marker = "[[d1_databases]]";
  const sectionStart = config.indexOf(marker);
  if (sectionStart < 0) throw new Error("No [[d1_databases]] binding exists in wrangler.toml.");

  const nextSection = config.indexOf("\n[[", sectionStart + marker.length);
  const sectionEnd = nextSection < 0 ? config.length : nextSection;
  const before = config.slice(0, sectionStart);
  let section = config.slice(sectionStart, sectionEnd);
  const after = config.slice(sectionEnd);

  if (/^database_name\s*=\s*".*"\s*$/m.test(section)) {
    section = section.replace(
      /^database_name\s*=\s*".*"\s*$/m,
      `database_name = "${databaseName}"`
    );
  } else {
    section = section.trimEnd() + `\ndatabase_name = "${databaseName}"\n`;
  }

  if (/^database_id\s*=\s*".*"\s*$/m.test(section)) {
    section = section.replace(
      /^database_id\s*=\s*".*"\s*$/m,
      `database_id = "${databaseId}"`
    );
  } else {
    section = section.trimEnd() + `\ndatabase_id = "${databaseId}"\n`;
  }

  config = before + section + after;
  await writeFile(configPath, config, "utf8");

  return { databaseId, created, databaseName };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = await provisionD1();
    process.stdout.write(
      `D1 ${result.created ? "created" : "found"}: ${result.databaseName}\n` +
      `Database ID configured in wrangler.toml.\n`
    );
  } catch (error) {
    process.stderr.write(`D1 provisioning failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
