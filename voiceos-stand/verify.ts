// Integration smoke test. Starts a private Next.js instance and speaks actual MCP over stdio.
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import manifest from "./voiceos.integration.json";
import preview from "./voiceos.integration.preview.json";
import { standMesh, stlBytes } from "../public/rehearsal/mesh.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const here = fileURLToPath(new URL("./", import.meta.url));
const realBrowser = process.argv.includes("--browser");
const recordOption = process.argv.indexOf("--record");
const recording =
  recordOption >= 0 ? resolve(process.argv[recordOption + 1]) : null;
let browser, context, page;
let shot = 0;
async function snapshot(label: string) {
  if (recording && page)
    await page.screenshot({
      path: join(
        recording,
        String(++shot).padStart(2, "0") + "-" + label + ".png",
      ),
      timeout: 25000,
    });
}
const reserve = createServer();
await new Promise<void>((r) => reserve.listen(0, "127.0.0.1", r));
const port = (reserve.address() as { port: number }).port;
await new Promise<void>((r) => reserve.close(() => r()));
const key = randomBytes(24).toString("hex"),
  base = "http://127.0.0.1:" + port;
const app = Bun.spawn(
  [
    "node",
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(port),
  ],
  {
    cwd: root,
    env: { ...process.env, FIK_DEV_TOKEN: key },
    stdout: "ignore",
    stderr: "inherit",
  },
);
const client = new Client({ name: "fik-rehearsal", version: "1.0.0" });
const transport = new StdioClientTransport({
  command: "node",
  args: ["--experimental-strip-types", "server.ts"],
  cwd: here,
  env: { ...process.env, FIK_PORT: String(port), FIK_DEV_TOKEN: key } as Record<
    string,
    string
  >,
  stderr: "inherit",
});
const delay = (n: number) => new Promise((r) => setTimeout(r, n));
const headers = {
  Authorization: "Bearer " + key,
  "Content-Type": "application/json",
};
const api = async (path: string, body?: unknown) => {
  const response = await fetch(base + "/api/" + path, {
    headers,
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  assert.ok(response.ok, await response.clone().text());
  return response.json();
};
async function call(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(!result.isError, JSON.stringify(result.content));
  const data = JSON.parse((result.content as any)[0].text);
  assert.equal(data._voiceos_glance.blocks.length, 2);
  return data;
}
try {
  let up = false;
  for (let n = 0; n < 120 && !up; n++) {
    if (app.exitCode !== null)
      throw Error("Build the web app first with npm run build.");
    try {
      up = (await fetch(base + "/api/session", { headers })).ok;
    } catch {}
    if (!up) await delay(100);
  }
  assert.ok(up, "Private studio startup timed out.");
  await client.connect(transport);
  const listed = (await client.listTools()).tools;
  assert.deepEqual(
    listed.map((t) => t.name).sort(),
    manifest.tools.map((t) => t.name).sort(),
  );
  for (const tool of manifest.tools) {
    assert.deepEqual(listed.find((entry) => entry.name === tool.name)?.inputSchema, tool.inputSchema);
    assert.equal(!!tool.confirmation, tool.name !== "get_status");
  }
  console.log(
    "PASS · MCP handshake, tool schemas and four acting confirmations",
  );
  if (realBrowser) {
    const { chromium } = createRequire(
      new URL("../studio/package.json", import.meta.url),
    )("playwright");
    browser = await chromium.launch({
      channel: "chromium",
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-gpu-compositing"],
    });
    const size = { width: 1280, height: 850 };
    if (recording) await mkdir(recording, { recursive: true });
    context = await browser.newContext({
      viewport: size,
      ...(recording ? { recordVideo: { dir: recording, size } } : {}),
    });
    page = await context.newPage();
    page.on("pageerror", (e) => console.error("Browser:", e.message));
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => !!document.querySelector("iframe")?.contentWindow?.solidcraft,
      undefined,
      { timeout: 150000 },
    );
    await page
      .locator("#conn")
      .filter({ hasText: "Studio connected" })
      .waitFor();
    await snapshot("ready");
  }
  for (const [name, fixture] of Object.entries(preview.tools)) {
    const response = call(name, fixture.args);
    if (realBrowser && (name === "design_object" || name === "revise_design")) {
      await page.waitForFunction(
        (text) => document.querySelector("#revision").textContent === text,
        name === "design_object" ? "REV 01" : "REV 02",
      );
      await page.waitForTimeout(900);
      await snapshot(name + "-building");
    }
    if (
      !realBrowser &&
      (name === "design_object" || name === "revise_design")
    ) {
      const revision = name === "design_object" ? 1 : 2;
      let s = await api("session");
      for (let n = 0; n < 100 && s.revision !== revision; n++) {
        await delay(25);
        s = await api("session");
      }
      assert.equal(s.revision, revision);
      await api("build-result", {
        revision,
        status: "step",
        caption: "Extruding stand",
      });
      await api("build-result", {
        revision,
        stlBase64: Buffer.from(stlBytes(standMesh(s.parameters))).toString(
          "base64",
        ),
      });
    }
    const data = await response;
    if (realBrowser && (name === "design_object" || name === "revise_design")) {
      await page.waitForFunction(
        () =>
          !document.querySelector("#approve").disabled ||
          document
            .querySelector("#activity")
            .textContent.includes("build failed"),
        undefined,
        { timeout: 90000 },
      );
      const state = await api("session");
      assert.equal(state.stage, "review", state.build?.caption);
      console.log(
        "PASS · SolidCraft STL · " +
          state.build.triangles +
          " triangles, " +
          Math.round(state.build.volumeMm3) +
          " mm³",
      );
      await snapshot(name + "-built");
    }
    if (name === "approve_design") assert.ok(data.stlUrl);
    if (name === "fabricate") assert.ok(data.order.quote.simulated);
    if (realBrowser && name === "approve_design") {
      await page.locator("#download").waitFor();
      await snapshot("approved");
    }
    if (realBrowser && name === "fabricate") {
      await page.locator("#record").scrollIntoViewIfNeeded();
      await snapshot("print-order");
    }
    console.log("PASS · " + name + " · " + data.summary);
  }
  const draft = await call("fabricate", {
    ...preview.tools.fabricate.args,
    route: "manufacture",
  });
  assert.equal(
    createHash("sha256")
      .update(await readFile(draft.rfq.attachmentPath))
      .digest("hex"),
    draft.rfq.artifact.sha256,
  );
  console.log(
    "PASS · Manufacturer draft and byte-verified local STL attachment",
  );
  if (realBrowser) {
    await page.locator("#record").filter({ hasText: "RFQ draft" }).waitFor();
    await page.locator("#record").scrollIntoViewIfNeeded();
    await page
      .locator("#record")
      .filter({ hasText: "delivered" })
      .waitFor({ timeout: 45000 });
    await snapshot("delivered-and-rfq");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#download").click(),
    ]);
    assert.equal(
      createHash("sha256")
        .update(await readFile(await download.path()))
        .digest("hex"),
      draft.rfq.artifact.sha256,
    );
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("#record").filter({ hasText: "delivered" }).waitFor();
    const after = await api("session");
    assert.equal(after.revision, 2);
    assert.equal(after.artifact.sha256, draft.rfq.artifact.sha256);
    console.log(
      "PASS · Browser download, four live milestones and refresh recovery",
    );
  }
  const stale = await client.callTool({
    name: "approve_design",
    arguments: { revision: 1 },
  });
  assert.ok(stale.isError);
  console.log("PASS · Superseded revision rejected");
} finally {
  if (context) await context.close();
  if (recording && page)
    console.log("Recording: " + (await page.video().path()));
  if (browser) await browser.close();
  await client.close();
  app.kill();
  await app.exited;
}
