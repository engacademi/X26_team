// Prepares studio/: downloads the pinned SolidCraft release and creates a random local demo key
// in studio/.env.local (never committed). --show-key prints the key for the VoiceOS integration.
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const env = new URL("../studio/.env.local", import.meta.url);
const text = existsSync(env) ? readFileSync(env, "utf8") : "";
let key = text.match(/^FIK_DEV_TOKEN=(.+)$/m)?.[1].trim();
if (!key) {
  key = randomBytes(16).toString("hex");
  appendFileSync(env, `${text && !text.endsWith("\n") ? "\n" : ""}FIK_DEV_TOKEN=${key}\n`, { mode: 0o600 });
}
if (process.argv.includes("--show-key")) { console.log(key); process.exit(0); }
const cad = spawnSync(process.execPath, ["scripts/setup-solidcraft.mjs"], { cwd: new URL("../studio/", import.meta.url), stdio: "inherit" });
process.exit(cad.status ?? 1);
