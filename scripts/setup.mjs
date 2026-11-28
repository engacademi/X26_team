import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync } from "node:fs";
const file = new URL("../.env.local", import.meta.url);
if (existsSync(file)) process.loadEnvFile(file);
if (!process.env.FIK_DEV_TOKEN) {
  process.env.FIK_DEV_TOKEN = randomBytes(32).toString("hex");
  appendFileSync(file, "\nFIK_DEV_TOKEN=" + process.env.FIK_DEV_TOKEN + "\n", {
    mode: 0o600,
  });
}
if (process.argv.includes("--show-key")) console.log(process.env.FIK_DEV_TOKEN);
