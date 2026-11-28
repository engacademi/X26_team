// Downloads the pinned open-source SolidCraft web release into public/solidcraft/.
// The release is not committed: SolidCraft's look is under its own brand licence.
import { createHash } from "node:crypto";
import { mkdir, rm, writeFile, access } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

const release = {
  version: "0.42.0",
  sha256: "ba64590abf6b29c4f1aa7c1696885210274333ba29c2f46f2160a40ca89f6eed",
  url: "https://github.com/tangency-labs/solidcraft/releases/download/v0.42.0/solidcraft-web-0.42.0.zip",
};
const out = resolve(dirname(fileURLToPath(import.meta.url)), "../public/solidcraft");

try {
  await access(join(out, "index.html"));
  if (!process.argv.includes("--force")) {
    console.log("SolidCraft already prepared. Pass --force to download again.");
    process.exit(0);
  }
} catch {}

const response = await fetch(release.url);
if (!response.ok) throw Error(`Download failed: HTTP ${response.status}`);
const bytes = Buffer.from(await response.arrayBuffer());
const actual = createHash("sha256").update(bytes).digest("hex");
if (actual !== release.sha256) throw Error(`Checksum mismatch: ${actual}`);

const zip = await JSZip.loadAsync(bytes);
const prefix = `solidcraft-web-${release.version}/`;
await rm(out, { recursive: true, force: true });
for (const [path, entry] of Object.entries(zip.files)) {
  if (entry.dir) continue;
  const name = path.slice(prefix.length);
  if (!path.startsWith(prefix) || name.split("/").some(p => !/^[-a-zA-Z0-9_.]+$/.test(p) || p === ".."))
    throw Error(`Unsafe archive path: ${path}`);
  // The service worker would cache the app outside our control during development.
  if (name === "sw.js") continue;
  const target = join(out, name);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, await entry.async("nodebuffer"));
}
console.log(`SolidCraft ${release.version} prepared in public/solidcraft/`);
