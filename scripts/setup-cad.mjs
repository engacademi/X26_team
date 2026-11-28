import { spawnSync } from "node:child_process";
import { cp, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
const root = fileURLToPath(new URL("../", import.meta.url));
const download = spawnSync(
  process.execPath,
  ["studio/scripts/setup-solidcraft.mjs"],
  { cwd: root, stdio: "inherit" },
);
if (download.status !== 0) process.exit(download.status ?? 1);
const target = new URL("../public/solidcraft/", import.meta.url);
await mkdir(target, { recursive: true });
await cp(new URL("../studio/public/solidcraft/", import.meta.url), target, {
  recursive: true,
  force: false,
  errorOnExist: false,
});
await build({
  absWorkingDir: root,
  entryPoints: ["lib/fik/cad-browser.ts"],
  outfile: "public/rehearsal/cad.mjs",
  bundle: true,
  format: "esm",
  platform: "browser",
});
