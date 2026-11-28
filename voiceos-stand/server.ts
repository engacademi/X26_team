import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import Ajv from "ajv";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import manifest from "./voiceos.integration.json" with { type: "json" };

function demoKey() {
  if (process.env.FIK_DEV_TOKEN) return process.env.FIK_DEV_TOKEN;
  try {
    return parseEnv(readFileSync(new URL("../.env.local", import.meta.url), "utf8")).FIK_DEV_TOKEN;
  } catch { return undefined; }
}
const token = demoKey();

const port = Number(process.env.FIK_PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw Error("Invalid local studio port.");
const origin = "http://127.0.0.1:" + port;
const schema = new Ajv({ coerceTypes: true });
const definitions = manifest.tools.map(
  ({ name, title, description, inputSchema }) => ({
    name,
    title,
    description,
    inputSchema,
  }),
);
const validators = new Map(
  definitions.map((tool) => [tool.name, schema.compile(tool.inputSchema)]),
);
const server = new Server(
  { name: "fik", version: manifest.version },
  { capabilities: { tools: {} } },
);
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: definitions,
}));

async function callStudio(path: string, options: RequestInit = {}) {
  if (!token)
    throw Error("Run npm run demo:setup in the repository or set FIK_DEV_TOKEN before starting the integration.");
  const res = await fetch(new URL(path, origin), {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(24500),
    headers: {
      ...options.headers,
      Authorization: "Bearer " + token,
    },
  });
  if (!res.ok) {
    const info = await res.json().catch(() => ({}));
    throw Error(info.error || "The local studio returned " + res.status);
  }
  return res;
}
async function attachment(file: {
  url: string;
  filename: string;
  sha256: string;
}) {
  if (
    !/^\/api\/artifacts\/[a-zA-Z0-9-]+$/.test(file.url) ||
    !/^fik-stand-r\d+\.stl$/.test(file.filename)
  )
    throw Error("Invalid local STL reference.");
  const bytes = Buffer.from(await (await callStudio(file.url)).arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== file.sha256)
    throw Error("STL checksum mismatch.");
  const dir = await mkdtemp(join(tmpdir(), "fik-rfq-"));
  const path = join(dir, file.filename);
  await writeFile(path, bytes, { mode: 0o600 });
  return path;
}
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  try {
    const validate = validators.get(params.name);
    const args = structuredClone(params.arguments ?? {});
    if (!validate || !validate(args))
      throw Error(schema.errorsText(validate?.errors));
    const res = await callStudio("/api/commands", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Prefer: "wait=20",
      },
      body: JSON.stringify({ type: params.name, args }),
    });
    const s = await res.json();
    const p = s.parameters;
    let summary = "Revision " + s.revision + " · " + s.stage;
    if (s.stage === "building")
      summary += ". Still building. Watch the open Fik canvas.";
    if (s.stage === "failed") summary += ". " + s.build.caption;
    if (s.stage === "review")
      summary +=
        ". Fits a " +
        p.device_thickness_mm +
        " mm phone at " +
        p.viewing_angle_deg +
        " degrees, " +
        p.stand_width_mm +
        " mm wide. " +
        (params.name === "design_object"
          ? "Would you like 60 or 70 degrees, or a cable opening?"
          : "Would you like another change or to approve this revision?");
    if (params.name === "approve_design")
      summary += ". STL ready. Simulate a print or prepare a manufacturer RFQ?";
    if (p.logo_text && ["review", "approved"].includes(s.stage))
      summary += " The exported stand has a plain finish. Logo engraving is pending.";
    if (params.name === "fabricate")
      summary =
        args.route === "manufacture"
          ? "RFQ draft and STL are ready to review."
          : "Simulated order " +
            s.order.id +
            ", $" +
            (s.order.quote.totalCents / 100).toFixed(2) +
            " including shipping.";
    const rfq =
      params.name === "fabricate" && args.route === "manufacture"
        ? { ...s.rfq, attachmentPath: await attachment(s.artifact) }
        : undefined;
    const data = {
      summary,
      revision: s.revision,
      stage: s.stage,
      parameters: p,
      build: s.build,
      order: s.order,
      rfq,
      studioUrl: origin,
      stlUrl: s.artifact ? new URL(s.artifact.url, origin).href : undefined,
      _voiceos_glance: {
        blocks: [
          {
            type: "header",
            title: "Fik",
            icon: "sparkle",
            trailing: "Rev " + s.revision,
          },
          {
            type: "keyValue",
            pairs: [
              ["Stage", s.stage],
              [
                "Fit",
                p.device_thickness_mm + " mm · " + p.viewing_angle_deg + "°",
              ],
              [
                "Fabrication",
                rfq
                  ? "RFQ drafted"
                  : s.order
                    ? "Simulated · " + s.order.status
                    : "Awaiting route",
              ],
            ],
          },
        ],
      },
    };
    return { content: [{ type: "text", text: JSON.stringify(data) }] };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Tool failed.";
    return {
      isError: true,
      content: [
        {
          type: "text",
          text:
            msg === "fetch failed"
              ? "Open Fik on the configured local port."
              : msg,
        },
      ],
    };
  }
});
await server.connect(new StdioServerTransport());
