// End to end for lettering and colour: phone stand, TERMINAL X26 in the Terminal colours, body, text and whole
// colour changes by API, chip and typed chat, engraving, refusals, the STL and the print order's colour.
// Run the dev server with FIK_DEV_TOKEN=test (hosted mode works too: the test pairs by the page's code), then:
// node tests/style-e2e.mjs [http://localhost:3200] [screenshot-dir]
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:3200";
const shots = process.argv[3] ?? "tests";
const token = process.env.FIK_DEV_TOKEN ?? "test";
let pair = "";
const command = async (type, args = {}, quiet = false) => {
  const started = Date.now();
  const response = await fetch(`${base}/api/commands`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(pair ? { "x-fik-pair": pair } : {}) },
    body: JSON.stringify({ type, args }),
  });
  const body = await response.json();
  if (!quiet) console.log(`${type} → ${response.status} in ${((Date.now() - started) / 1000).toFixed(1)} s`, JSON.stringify(body).slice(0, 200));
  if (!response.ok) throw Error(body.error);
  return body;
};
const assert = (ok, message) => { if (!ok) throw Error(`FAILED: ${message}`); console.log(`✓ ${message}`); };

const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-gpu-compositing"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", e => console.log("pageerror:", e.message));
await page.goto(base);
const caption = page.locator("section[aria-label='Live build'] [role=status]");
for (let i = 0; i < 500 && !(await caption.textContent())?.includes("Ready"); i++) await page.waitForTimeout(300);
assert((await caption.textContent())?.includes("Ready"), "Studio page and SolidCraft are ready");
const code = page.locator("[aria-label^='Pairing code']");
if (await code.count()) pair = (await code.textContent()).trim();
if (pair) console.log(`hosted Studio, pairing code ${pair}`);
for (let i = 0; i < 50 && !(await command("get_status", {}, true)).studio_connected; i++) await page.waitForTimeout(200);
const bodies = () => page.evaluate(async () => {
  const api = document.querySelector("iframe").contentWindow.solidcraft;
  const r = await api.request("document.inspect", { measure: true });
  return { bodies: r.bodies.map(b => ({ name: b.name, volume: b.volume_mm3 })), errors: r.timeline.filter(f => f.error).length };
});

const status = () => command("get_status", {}, true);
/** Waits until the page has built (or recoloured) the revision after `before`. */
async function nextBuild(before) {
  for (let i = 0; i < 400; i++) {
    const s = await status();
    if (s.revision > before && s.build?.revision === s.revision) {
      if (s.build.error) throw Error(`FAILED: build error ${s.build.error}`);
      return s;
    }
    await page.waitForTimeout(250);
  }
  throw Error(`FAILED: no build after revision ${before}`);
}
const typed = async line => {
  const before = (await status()).revision;
  await page.getByPlaceholder(/Describe what you want to make/).fill(line);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  return nextBuild(before);
};
/** The command's own revision, once the page has built it. VoiceOS gets control back before slow builds finish. */
const waitForBuild = async (_base, result) => {
  if (result.status === "built") return result;
  return nextBuild(result.revision - 1).then(s => s.build);
};
const stlTop = bytes => {
  const view = new DataView(bytes.buffer), n = view.getUint32(80, true);
  let top = -Infinity;
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) top = Math.max(top, view.getFloat32(84 + i * 50 + 12 + k * 12 + 8, true));
  return { triangles: n, top };
};

const stand = await command("design_object", { recipe: "phone_stand" });
const standBuild = await waitForBuild(base, stand);
assert(standBuild.volume_mm3 > 0, "phone stand built");

// Quick-action chip, as a user without voice would.
await page.locator("summary", { hasText: "Controls without voice" }).click();
await page.getByRole("button", { name: "Add TERMINAL X26", exact: true }).click();
let s = await nextBuild(stand.revision);
assert(s.design.params.text === "TERMINAL X26" && s.design.params.body_color === "#0B0B0D" && s.design.params.text_color === "#E5243B",
  "the Add TERMINAL X26 chip adds the text in the Terminal colours (black body, red lettering)");
let model = await bodies();
const letters = model.bodies.filter(b => b.name.startsWith("Lettering"));
assert(model.errors === 0 && model.bodies.length === letters.length + 1 && letters.length >= 10 && letters.every(b => b.volume > 0),
  `stand plus ${letters.length} raised glyph bodies, no timeline errors`);
assert(Math.abs(s.build.volume_mm3 - standBuild.volume_mm3) < 1 && s.build.lettering_mm3 > 0, "base volume still matches the design");
await page.locator("summary", { hasText: "Controls without voice" }).click();
await page.waitForTimeout(500);
await page.screenshot({ path: `${shots}/style-terminal.png` });

// VoiceOS path: body colour only, recoloured without a rebuild.
const body = await command("revise_design", { change_summary: "Make the base white", body_color: "white" });
await waitForBuild(base, body);
assert(body.design.params.body_color === "#F4F4F2" && body.design.params.text_color === "#E5243B" && body.style?.body_color === "white",
  "body colour changed, lettering kept terminal red");
model = await bodies();
assert(model.errors === 0 && model.bodies.length === letters.length + 1, "recolouring kept the same clean bodies without a rebuild");

// Typed chat.
s = await typed("make the lettering vision blue");
assert(s.design.params.text_color === "#3D5EEB" && s.design.params.body_color === "#F4F4F2" && s.design.params.text === "TERMINAL X26",
  "typed: make the lettering vision blue");
await page.waitForTimeout(800);
await page.screenshot({ path: `${shots}/style-recoloured.png` });
s = await typed("colour the base black and the lettering red");
assert(s.design.params.body_color === "#111111" && s.design.params.text_color === "#D7263D", "typed: colour the base black and the lettering red");
const whole = await command("revise_design", { change_summary: "Make it orange", color: "orange" });
await waitForBuild(base, whole);
assert(whole.design.params.body_color === "#F2853A" && whole.design.params.text_color === "#F2853A", "color applies to the whole design");

// Engraved, then back to raised Terminal colours.
const engraved = await command("revise_design", { change_summary: "Engrave the text", text_style: "engraved", body_color: "terminal black" });
await waitForBuild(base, engraved);
const engravedBuild = (await status()).build;
model = await bodies();
assert(model.errors === 0 && model.bodies.length === 1 && engravedBuild.volume_mm3 < standBuild.volume_mm3 - 1 && engravedBuild.lettering_mm3 < 0,
  `engraved text cuts into one solid (${Math.round(engravedBuild.volume_mm3)} < ${Math.round(standBuild.volume_mm3)} mm³)`);
await page.waitForTimeout(800);
await page.screenshot({ path: `${shots}/style-engraved.png` });
const engravedColour = await command("revise_design", { text_color: "red" });
assert(engravedColour.ok === false && /body colour/.test(engravedColour.reason), "a lettering colour on engraved text is refused with a reason");
const raised = await command("revise_design", { change_summary: "Raise the text again in Terminal colours", text_style: "raised", body_color: "terminal black", text_color: "terminal red" });
await waitForBuild(base, raised);
model = await bodies();
assert(model.bodies.length === letters.length + 1, "raised again");

const bad = await command("revise_design", { text_color: "sparkly" });
assert(bad.ok === false && /not a colour/.test(bad.reason), "unknown colour is refused with a reason");
const long = await command("revise_design", { text: "TERMINAL X26 HACKATHON 2026 BOSTON" });
assert(long.ok === false && /24 or fewer/.test(long.reason), "text over 24 characters is refused with a reason");

const approved = await command("approve_design");
let artifact = null;
for (let i = 0; i < 240 && artifact?.revision !== approved.revision; i++) {
  artifact = (await status()).artifact;
  await page.waitForTimeout(250);
}
assert(artifact?.revision === approved.revision, `the page exported and uploaded ${artifact?.filename}`);
// Fetched by the page, so a hosted Studio's session cookie comes along.
const stl = new Uint8Array(await page.evaluate(async url => [...new Uint8Array(await (await fetch(url)).arrayBuffer())], artifact.url));
const { triangles, top } = stlTop(stl);
assert(approved.stl_file === "X26-lanyard-stand.stl" && stl.length === 84 + triangles * 50 && Math.abs(top - 55) < 0.01,
  `STL includes the raised lettering: top at ${top.toFixed(2)} mm = 54 mm part + 1 mm letters (${triangles} triangles)`);
await command("fabricate", { route: "3d_print", quantity: 1, material: "PETG" });
const order = (await status()).order;
assert(order?.color === "terminal black body, terminal red lettering", `the print order carries the colour: ${order?.color}`);

// A badge asked for with its lettering up front.
const badge = await command("design_object", { recipe: "lanyard_badge", text: "TERMINAL X26" });
await waitForBuild(base, badge);
model = await bodies();
assert(model.errors === 0 && model.bodies.filter(b => b.name.startsWith("Lettering")).length >= 10, "badge with TERMINAL X26 builds");
await page.waitForTimeout(800);
await page.screenshot({ path: `${shots}/style-badge.png` });
await browser.close();
console.log("\nLettering and colour flow passed");
