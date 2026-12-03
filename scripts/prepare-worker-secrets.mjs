import { writeFile } from "node:fs/promises";

const secrets = {
  ADMIN_ROUTE_KEY: process.env.ADMIN_ROUTE_KEY || "",
  ADMIN_TOKEN: process.env.ADMIN_TOKEN || "",
  WS_PATH: process.env.WS_PATH || ""
};

if (!/^[a-f0-9]{64}$/i.test(secrets.ADMIN_ROUTE_KEY)) {
  throw new Error("ADMIN_ROUTE_KEY must be exactly 64 hexadecimal characters.");
}
if (!/^[a-f0-9]{64}$/i.test(secrets.WS_PATH)) {
  throw new Error("WS_PATH must be exactly 64 hexadecimal characters.");
}
if (secrets.ADMIN_TOKEN.length < 48) {
  throw new Error("ADMIN_TOKEN must contain at least 48 characters.");
}

await writeFile(
  ".worker-secrets.generated.json",
  JSON.stringify(secrets, null, 2) + "\n",
  { encoding: "utf8", mode: 0o600 }
);
process.stdout.write("Worker secrets prepared for this deployment.\n");
