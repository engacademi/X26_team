/** Fik: a VoiceOS integration server (standard MCP over stdio). Forwards each tool to Fik Studio's API. */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFileSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

// VoiceOS glance helper, inlined as the integration SDK does.
function glanceResult(blocks: Array<Record<string, unknown> & { type: string }>) {
  if (blocks.length === 0 || blocks.length > 3) throw new Error("glanceResult: pass 1-3 blocks");
  return { _voiceos_glance: { blocks } };
}
const jsonResult = (payload: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(payload) }] });

// VoiceOS's "Create" box starts this server as a plain command without setup fields, so settings can also
// come from arguments: --api=https://x26team.vercel.app --token=... --pair=4821. The token falls back to
// studio/.env.local next door.
const arg = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3).trim();
function devToken(): string {
  const value = arg("token") || process.env.FIK_DEV_TOKEN;
  if (value) return value;
  try {
    const env = readFileSync(new URL("../studio/.env.local", import.meta.url), "utf8");
    return env.match(/^FIK_DEV_TOKEN=(.+)$/m)?.[1].trim() ?? "";
  } catch { return ""; }
}
const TOKEN = devToken();
const API = (arg("api") || process.env.FIK_API_URL || "http://localhost:3100").replace(/\/+$/, "");

// The hosted Studio gives every browser its own session and shows a 4-digit pairing code. Each call carries
// the code so it drives that page. The last code paired by voice is remembered per Studio URL.
const PAIR_FILE = new URL("./.fik-pair.json", import.meta.url);
function savedPair(): string {
  try {
    const saved = JSON.parse(readFileSync(PAIR_FILE, "utf8"));
    return saved.api === API ? String(saved.code ?? "") : "";
  } catch { return ""; }
}
let PAIR = (arg("pair") || process.env.FIK_PAIR_CODE || savedPair()).replace(/\D/g, "");

type Json = Record<string, any>;
async function command(type: string, args: Json = {}, pair = PAIR): Promise<Json> {
  let response: Response;
  try {
    response = await fetch(`${API}/api/commands`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}`, ...(pair ? { "x-fik-pair": pair } : {}) },
      body: JSON.stringify({ type, args }),
      signal: AbortSignal.timeout(27_000),
    });
  } catch {
    throw new Error(`Fik Studio is not reachable at ${API}. Start it with npm run dev in studio/.`);
  }
  const body = (await response.json().catch(() => ({}))) as Json;
  if (!response.ok) throw new Error(body.error || `Fik returned HTTP ${response.status}.`);
  return body;
}

/** keyValue caps: label 1-32, value 1-64 characters. */
const cap = (pairs: [string, string][]) => pairs.slice(0, 5).map(([k, v]) => [k.slice(0, 32), (v || "-").slice(0, 64)] as [string, string]);
const label = (design?: Json) =>
  design?.recipe === "custom_part" ? String(design.params?.title ?? "Custom part")
  : design?.recipe === "phone_stand" ? "Lanyard phone stand" : "X26 lanyard badge";
const pretty = (key: string, value: unknown) => {
  const name = key.replace(/_(mm|deg)$/, "").replaceAll("_", " ");
  const unit = key.endsWith("_mm") ? " mm" : key.endsWith("_deg") ? "°" : "";
  return [name[0].toUpperCase() + name.slice(1), `${value}${unit}`] as [string, string];
};

function customPairs(params: Json): [string, string][] {
  const pts = (params.outline_mm ?? []) as number[][];
  const w = Math.max(...pts.map(p => p[0])), h = Math.max(...pts.map(p => p[1]));
  const holes = (params.holes ?? []) as Json[];
  return [["Size", `${Math.round(w * 10) / 10} × ${Math.round(h * 10) / 10} mm`], ["Thickness", `${params.thickness_mm} mm`],
    ["Holes", holes.length ? holes.map(x => `⌀${x.diameter_mm}`).join(", ") : "none"]];
}

/** A rejected shape: the agent reads the reason and retries; the user sees why. */
const rejectedCard = (result: Json) => glanceResult([
  { type: "header", icon: "warning", title: "Shape needs a fix", trailing: "Not built" },
  { type: "text", text: String(result.reason).slice(0, 280) },
]);

const STYLE_KEYS = ["text", "text_height_mm", "text_style", "body_color", "text_color"];

/** Lettering and colour as two short rows, from the style summary Studio returns. */
function stylePairs(style?: Json): [string, string][] {
  if (!style) return [];
  const colours = [style.body_color && `${style.body_color} body`, style.text_color && `${style.text_color} text`].filter(Boolean).join(", ");
  return [
    ...(style.text ? [["Text", `${style.text} · ${style.lettering}`] as [string, string]] : []),
    ...(colours ? [["Colour", colours] as [string, string]] : []),
  ];
}

function designCard(result: Json) {
  const style = stylePairs(result.style);
  const params = [...(result.design?.recipe === "custom_part" ? customPairs(result.design.params)
    : Object.entries(result.design?.params ?? {}).filter(([k]) => !STYLE_KEYS.includes(k)).slice(0, 4)
      .map(([k, v]) => pretty(k, v))).slice(0, 5 - style.length), ...style];
  const status = result.status === "built" ? `Built · rev ${result.revision}` : result.status === "still_building" ? "Building…" : "Waiting for Studio";
  const blocks: Array<Record<string, unknown> & { type: string }> = [
    { type: "header", icon: "sparkle", title: label(result.design), trailing: status },
    { type: "keyValue", pairs: cap(params) },
  ];
  if (result.volume_mm3) blocks.push({ type: "badges", items: [{ text: `${(result.volume_mm3 / 1000).toFixed(1)} cm³ checked`, tone: "good" }] });
  return blocks;
}

const num = (d: string) => z.coerce.number().optional().describe(d);
const designShape = {
  recipe: z.enum(["lanyard_badge", "phone_stand"]).describe("lanyard_badge for a badge or tag on a lanyard; phone_stand for a stand that holds a phone (it keeps a lanyard channel)."),
  badge_width_mm: num("Badge width in mm, 40 to 80 (default 54). lanyard_badge only."),
  badge_height_mm: num("Badge height in mm, 60 to 110 (default 86). lanyard_badge only."),
  thickness_mm: num("Badge thickness in mm, 2 to 5 (default 3). lanyard_badge only."),
  device_thickness_mm: num("Phone thickness in its case, in mm, 6 to 16 (default 9). phone_stand only."),
  viewing_angle_deg: num("Back support angle from horizontal in degrees, 55 to 75 (default 65). phone_stand only."),
  stand_width_mm: num("Stand width in mm, 40 to 120 (defaults to the badge width). phone_stand only."),
  cable_channel: z.preprocess(v => (v === "true" ? true : v === "false" ? false : v), z.boolean().optional())
    .describe("Charging-cable channel through the base (default true). phone_stand only."),
};

// Lettering and preview colour, for any design. Colours are names (black, red, terminal red, vision blue) or hex.
const styleShape = {
  text: z.string().optional().describe("Raised lettering on the top face, up to 24 characters, for example 'TERMINAL X26'. Pass 'none' to remove it. TERMINAL text defaults to a black body with red lettering."),
  text_height_mm: num("Letter height in mm, 3 to 20. Omit to fit the text to the part."),
  text_style: z.enum(["raised", "engraved"]).optional().describe("raised (default, 1 mm, can have its own colour) or engraved (cut 0.6 mm into the part, shows the body colour)."),
  color: z.string().optional().describe("Colour for the whole design, lettering included: a name like black, white, red, blue, terminal black, or a hex code."),
  body_color: z.string().optional().describe("Colour for the base part only, keeping the lettering colour."),
  text_color: z.string().optional().describe("Colour for the lettering only."),
};

const manifest = JSON.parse(readFileSync(new URL("./voiceos.integration.json", import.meta.url), "utf8"));
const describe = (name: string) => manifest.tools.find((t: Json) => t.name === name)?.description ?? name;

const server = new McpServer({ name: "fik", version: manifest.version });

server.registerTool("design_object", {
  title: "Design in Fik",
  description: describe("design_object"),
  inputSchema: { brief: z.string().describe("The user's description of what they want, in their words."), ...designShape, ...styleShape },
}, async args => {
  const result = await command("design_object", args);
  if (result.ok === false) return jsonResult({ ...result, ...rejectedCard(result) });
  return jsonResult({ ...result, ...glanceResult(designCard(result)) });
});

const point = z.array(z.coerce.number()).length(2);
const hole = z.object({ x_mm: z.coerce.number(), y_mm: z.coerce.number(), diameter_mm: z.coerce.number() });
const customShape = {
  title: z.string().describe("Short name for the part, for example 'X26 keychain tag'."),
  outline_mm: z.array(point).min(3).max(32).describe("Closed outline as [x, y] points in mm, in order, first point not repeated."),
  holes: z.array(hole).max(12).describe("Round through holes: centre x_mm, y_mm and diameter_mm. Empty list for none."),
};

server.registerTool("design_custom_part", {
  title: "Design a custom part",
  description: describe("design_custom_part"),
  inputSchema: {
    brief: z.string().describe("The user's description of what they want, in their words."),
    title: customShape.title,
    size_summary: z.string().optional().describe("One line shown to the user, for example '50 × 30 mm, 3 mm thick, one 5 mm ring hole'."),
    outline_mm: customShape.outline_mm,
    holes: customShape.holes.optional(),
    thickness_mm: num("Sheet thickness in mm, 1 to 20 (default 3)."),
    ...styleShape,
  },
}, async args => {
  const result = await command("design_custom_part", args);
  if (result.ok === false) return jsonResult({ ...result, ...rejectedCard(result) });
  return jsonResult({ ...result, ...glanceResult(designCard(result)) });
});

server.registerTool("revise_design", {
  title: "Revise the design",
  description: describe("revise_design"),
  inputSchema: {
    change_summary: z.string().describe("One short sentence describing the change, shown to the user."),
    ...designShape,
    recipe: z.enum(["lanyard_badge", "phone_stand", "custom_part"]).optional()
      .describe("lanyard_badge, phone_stand, or custom_part for a part designed with design_custom_part. Omit to keep the current kind."),
    thickness_mm: num("Thickness in mm: lanyard_badge 2 to 5, custom_part 1 to 20."),
    title: customShape.title.optional().describe("custom_part only: a new name for the part."),
    outline_mm: customShape.outline_mm.optional().describe("custom_part only: a full replacement outline, same rules as design_custom_part."),
    holes: customShape.holes.optional().describe("custom_part only: the full replacement list of holes."),
    ...styleShape,
  },
}, async args => {
  const result = await command("revise_design", args);
  if (result.ok === false) return jsonResult({ ...result, ...rejectedCard(result) });
  return jsonResult({ ...result, ...glanceResult(designCard(result)) });
});

server.registerTool("approve_design", {
  title: "Approve and export",
  description: describe("approve_design"),
  inputSchema: {},
}, async () => {
  const result = await command("approve_design");
  return jsonResult({ ...result, ...glanceResult([
    { type: "header", icon: "check", title: "Design approved", trailing: `Rev ${result.revision}` },
    { type: "keyValue", pairs: cap([["STL", result.stl_file], ["Volume", `${(result.volume_mm3 / 1000).toFixed(1)} cm³`]]) },
  ]) });
});

/**
 * Downloads the approved STL from Studio, checks its SHA-256 and saves it to a private temp file,
 * so VoiceOS's email integration can attach a real local file to the RFQ.
 */
async function attachment(file: { url: string; filename: string; sha256: string }) {
  if (!/^\/api\/artifacts\/[a-zA-Z0-9-]+$/.test(file.url) || !/^[A-Za-z0-9._-]+\.stl$/.test(file.filename))
    throw Error("Invalid STL reference from Studio.");
  const response = await fetch(`${API}${file.url}`, { headers: { authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw Error(`Studio returned ${response.status} for the STL.`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== file.sha256) throw Error("STL checksum mismatch.");
  const path = join(await mkdtemp(join(tmpdir(), "fik-rfq-")), file.filename);
  await writeFile(path, bytes, { mode: 0o600 });
  return path;
}

server.registerTool("fabricate", {
  title: "Make it",
  description: describe("fabricate"),
  inputSchema: {
    route: z.enum(["3d_print", "manufacture"]).describe("3d_print for a 3D print order shipped home; manufacture for a request for quote to a manufacturer."),
    quantity: num("How many to make (default 1)."),
    material: z.enum(["PLA", "PETG", "Resin"]).optional().describe("Print material (default PLA)."),
    ship_to: z.string().optional().describe("Shipping address or name for delivery."),
    to: z.string().optional().describe("Manufacturer email address, for route manufacture."),
  },
}, async args => {
  const result = await command("fabricate", args);
  if (result.route === "manufacture") {
    if (result.rfq?.stl) {
      try { result.attachment_path = await attachment(result.rfq.stl); }
      catch (error) { result.attachment_error = (error as Error).message; }
    }
    if (!result.attachment_path)
      result.next = "Send this email with your email integration. The STL could not be attached automatically; say it is available on request.";
    return jsonResult({ ...result, ...glanceResult([
      { type: "header", icon: "mail", title: "Request for quote", trailing: "Draft ready" },
      { type: "keyValue", pairs: cap([["To", result.rfq.to || "(add a recipient)"], ["Subject", result.rfq.subject], ["Attach", result.attachment_path ? result.rfq.attachment : "Not attached"]]) },
    ]) });
  }
  const o = result.order;
  return jsonResult({ ...result, ...glanceResult([
    { type: "header", icon: "home", title: "3D print order", trailing: o.id },
    { type: "keyValue", pairs: cap([["Price", `$${o.price_usd.toFixed(2)}`], ["Material", `${o.material} × ${o.quantity}`], ["Arrives", `${o.lead_time_days} business days`], ["Ship to", o.ship_to]]) },
    { type: "badges", items: [{ text: "Simulated print service" }] },
  ]) });
});

server.registerTool("pair_studio", {
  title: "Pair with Fik Studio",
  description: describe("pair_studio"),
  inputSchema: { code: z.string().describe("The 4-digit pairing code shown in Fik Studio, as digits, for example 4821.") },
}, async ({ code }) => {
  const digits = String(code).replace(/\D/g, "");
  if (digits.length !== 4) throw new Error("Pairing codes have 4 digits. Ask the user to read the code shown at the top left of Fik Studio.");
  const result = await command("pair", {}, digits);
  PAIR = digits;
  try { writeFileSync(PAIR_FILE, JSON.stringify({ api: API, code: digits }), { mode: 0o600 }); } catch { /* remembered for this run only */ }
  return jsonResult({ ...result, ...glanceResult([
    { type: "header", icon: "check", title: "Paired with Fik Studio", trailing: digits },
    { type: "keyValue", pairs: cap([["Studio", API.replace(/^https?:\/\//, "")], ["Page", result.studio_connected ? "Open" : "Not open"]]) },
  ]) });
});

server.registerTool("get_status", {
  title: "Fik status",
  description: describe("get_status"),
  inputSchema: {},
}, async () => {
  const s = await command("get_status");
  const pairs: [string, string][] = [["Stage", s.stage], ["Revision", String(s.revision)]];
  if (s.order) pairs.push(["Order", `${s.order.id} · ${s.order.status}`]);
  if (s.rfq) pairs.push(["Quote request", s.rfq.subject]);
  pairs.push(["Studio", s.studio_connected ? "Open" : "Not open"]);
  return jsonResult({ ...s, ...glanceResult([
    { type: "header", icon: "list", title: s.design ? label(s.design) : "Fik", trailing: s.stage },
    { type: "keyValue", pairs: cap(pairs) },
  ]) });
});

await server.connect(new StdioServerTransport());
