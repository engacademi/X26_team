/**
 * Smoke test in the shape of the VoiceOS SDK's verify.ts (the SDK is not on npm during the developer preview).
 * Speaks real MCP over stdio: handshake, tools/list, then tools/call per preview fixture.
 * Fixtures call a running Fik Studio (FIK_API_URL, default http://localhost:3100) with FIK_DEV_TOKEN.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const here = (p: string) => new URL(p, import.meta.url);
const manifest = JSON.parse(await Bun.file(here("./voiceos.integration.json")).text());
const preview = JSON.parse(await Bun.file(here("./voiceos.integration.preview.json")).text());
let failed = 0;
const check = (ok: unknown, message: string) => {
  console.log(`${ok ? "✓" : "✗"} ${message}`);
  if (!ok) failed++;
};

check(manifest.schemaVersion === 1, "manifest schema version is v1");
check(preview.schemaVersion === 1, "preview fixture schema version is v1");
check(/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(manifest.id), "manifest id is reverse-DNS");
check(manifest.summary?.length >= 1 && manifest.summary.length <= 140, "summary is 1-140 characters");

const READ_ONLY = new Set(["get_status", "pair_studio"]); // no confirmation: they change no design or order
const collectBinds = (node: unknown, out: string[] = []): string[] => {
  if (Array.isArray(node)) node.forEach(n => collectBinds(n, out));
  else if (node && typeof node === "object")
    for (const [k, v] of Object.entries(node)) {
      if (typeof v === "string") for (const m of v.matchAll(/\{\{([\w.]+)\}\}/g)) out.push(m[1]);
      else collectBinds(v, out);
      void k;
    }
  return out;
};
for (const tool of manifest.tools) {
  if (READ_ONLY.has(tool.name)) check(!tool.confirmation, `${tool.name} is read-only and declares no confirmation`);
  else check(tool.confirmation?.schemaVersion === 1, `${tool.name} acts and declares a confirmation`);
  const props = Object.keys(tool.inputSchema?.properties ?? {});
  const missing = collectBinds(tool.confirmation).filter(b => !props.includes(b.split(".")[0]));
  check(missing.length === 0, `${tool.name} confirmation binds only declared arguments${missing.length ? ` (missing: ${missing})` : ""}`);
}

const transport = new StdioClientTransport({
  command: manifest.runtime.command === "bun" ? process.execPath : manifest.runtime.command,
  args: manifest.runtime.args,
  cwd: fileURLToPath(new URL(".", import.meta.url)),
  env: { ...process.env } as Record<string, string>,
  stderr: "inherit",
});
const client = new Client({ name: "fik-verify", version: "1.0.0" });
await client.connect(transport);
check(true, "initialize handshake");

const listed = (await client.listTools()).tools;
const names = (xs: { name: string }[]) => xs.map(t => t.name).sort().join(", ");
check(names(listed) === names(manifest.tools), `tools match voiceos.integration.json: ${names(listed)}`);
for (const tool of listed) check((tool.description ?? "").length > 40, `${tool.name} has a model-facing description`);
for (const tool of manifest.tools) {
  const server = listed.find(t => t.name === tool.name);
  const serverProps = Object.keys((server?.inputSchema as { properties?: object })?.properties ?? {}).sort().join(",");
  const manifestProps = Object.keys(tool.inputSchema?.properties ?? {}).sort().join(",");
  check(serverProps === manifestProps, `${tool.name} server and manifest arguments match`);
}

for (const [name, fixture] of Object.entries(preview.tools as Record<string, { args: object; expectedGlanceBlocks?: number }>)) {
  try {
    const result = await client.callTool({ name, arguments: fixture.args as Record<string, unknown> });
    const text = (result.content as { type: string; text?: string }[])?.find(c => c.type === "text")?.text;
    check(!result.isError && text, `${name} preview call returns text`);
    const blocks = JSON.parse(text ?? "{}")._voiceos_glance?.blocks ?? [];
    check(blocks.length >= 1 && blocks.length <= 3, `${name} preview call returns 1-3 glance blocks (${blocks.length})`);
  } catch (error) {
    check(false, `${name} preview call: ${(error as Error).message}`);
  }
}

await client.close();
if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log("\nAll checks passed");
