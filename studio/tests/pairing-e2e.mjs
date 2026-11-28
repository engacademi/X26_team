// Hosted mode end to end: two browsers get separate sessions, and VoiceOS reaches one by its pairing code.
// Pairing goes through the real VoiceOS bridge (voiceos/server.ts), started with node the way VoiceOS starts it.
// Run the server with FIK_HOSTED=1 FIK_DEV_TOKEN=test, then: node tests/pairing-e2e.mjs [http://localhost:3410]
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:3410";
const token = process.env.FIK_DEV_TOKEN ?? "test";
const assert = (ok, message) => { if (!ok) throw Error(`FAILED: ${message}`); console.log(`✓ ${message}`); };
const call = async (type, args = {}, pair) => {
  const response = await fetch(`${base}/api/commands`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(pair ? { "x-fik-pair": pair } : {}) },
    body: JSON.stringify({ type, args }),
  });
  return { status: response.status, body: await response.json() };
};

const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-gpu-compositing"] });
const open = async () => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on("pageerror", e => console.log("pageerror:", e.message));
  await page.goto(base);
  return page;
};
const [a, b] = await Promise.all([open(), open()]);
const codeOf = async page => {
  const code = page.locator("[aria-label^='Pairing code']");
  await code.waitFor({ timeout: 30000 });
  return (await code.textContent()).trim();
};
const caption = page => page.locator("section[aria-label='Live build'] [role=status]");
const ready = async page => {
  for (let i = 0; i < 500 && !(await caption(page).textContent())?.includes("Ready"); i++) await page.waitForTimeout(300);
};
await Promise.all([ready(a), ready(b)]);
const [codeA, codeB] = await Promise.all([codeOf(a), codeOf(b)]);
assert(/^\d{4}$/.test(codeA) && /^\d{4}$/.test(codeB) && codeA !== codeB, `each browser shows its own pairing code (${codeA}, ${codeB})`);
await a.screenshot({ path: "tests/out-pair-code.png" });

const unpaired = await call("get_status");
assert(unpaired.status === 428 && /pair_studio/.test(unpaired.body.error), "a VoiceOS call without a code is told to pair first");
assert((await call("get_status", {}, "0000")).status === 404, "an unknown code is rejected");

// The VoiceOS bridge over stdio (newline-delimited JSON-RPC), as VoiceOS runs it.
const bridge = spawn(process.execPath, [fileURLToPath(new URL("../../voiceos/server.ts", import.meta.url)), `--api=${base}`, `--token=${token}`],
  { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, FIK_PAIR_CODE: "" } });
const rpc = (() => {
  let id = 0, buffer = "";
  const pending = new Map();
  bridge.stdout.on("data", chunk => {
    buffer += chunk;
    for (let i; (i = buffer.indexOf("\n")) >= 0;) {
      const line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
      if (!line.trim()) continue;
      const message = JSON.parse(line);
      pending.get(message.id)?.(message); pending.delete(message.id);
    }
  });
  return (method, params) => new Promise(resolve => {
    const n = ++id; pending.set(n, resolve);
    bridge.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
  });
})();
const tool = async (name, args = {}) => {
  const reply = await rpc("tools/call", { name, arguments: args });
  const text = reply.result?.content?.[0]?.text ?? "";
  if (reply.result?.isError || reply.error) return { error: reply.error?.message ?? text };
  return JSON.parse(text);
};
await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "pairing-e2e", version: "1" } });
bridge.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");

const beforePairing = await tool("get_status");
assert(/pair/i.test(beforePairing.error ?? ""), "the bridge relays the pairing request before a code is set");
const paired = await tool("pair_studio", { code: codeA.split("").join(" ") });
assert(paired.paired === true && paired.pair_code === codeA && paired.studio_connected, "pair_studio pairs the bridge with browser A");
await a.getByText("VoiceOS is paired with this Studio").waitFor({ timeout: 10000 });
assert(await b.getByText("VoiceOS is paired").count() === 0, "browser B is not paired");

const designed = await tool("design_object", { brief: "We're hosting the X26 hackathon, make us a lanyard badge", recipe: "lanyard_badge" });
assert(designed.revision === 1 && !designed.error, `the bridge's design call reached browser A (${designed.status})`);
await a.getByText(/Checked:/).last().waitFor({ timeout: 120000 });
assert(await a.getByText("via VoiceOS").count() >= 1, "browser A shows the request as a VoiceOS message");
assert(await b.getByText(/Checked:/).count() === 0 && (await call("get_status", {}, codeB)).body.revision === 0, "browser B saw none of it");
await a.waitForTimeout(800);
await a.screenshot({ path: "tests/out-pair-a.png" });

const keychain = await call("design_custom_part", {
  brief: "A keychain tag with a ring hole", title: "X26 keychain tag", thickness_mm: 3,
  outline_mm: [[0, 0], [40, 0], [50, 10], [50, 20], [40, 30], [0, 30]], holes: [{ x_mm: 42, y_mm: 15, diameter_mm: 5 }],
}, codeB);
assert(keychain.status === 200 && keychain.body.revision === 1, "a call with B's code designs on browser B");
await b.getByText(/Checked:/).last().waitFor({ timeout: 120000 });
const statusA = (await call("get_status", {}, codeA)).body, statusB = (await call("get_status", {}, codeB)).body;
assert(statusA.design.recipe === "lanyard_badge" && statusB.design.recipe === "custom_part", "the two sessions keep separate designs");
await b.waitForTimeout(800);
await b.screenshot({ path: "tests/out-pair-b.png" });

await a.reload();
assert(await codeOf(a) === codeA, "a reload keeps the browser's session and code");
const status = await tool("get_status");
assert(status.revision === 1 && status.design?.recipe === "lanyard_badge", "the bridge keeps its code between calls");

bridge.kill();
await browser.close();
console.log("\nPairing flow passed");
