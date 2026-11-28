// End to end for lettering and colour: phone stand, TERMINAL X26 in the Terminal colours, then a body colour
// and a text colour change, then approval and the STL. Run the dev server with FIK_DEV_TOKEN=test, then:
// node tests/style-e2e.mjs [http://localhost:3200] [screenshot-dir]
import { chromium } from "playwright";
import { waitForBuild } from "./wait-for-build.mjs";

const base = process.argv[2] ?? "http://localhost:3200";
const shots = process.argv[3] ?? "tests";
const token = process.env.FIK_DEV_TOKEN ?? "test";
const command = async (type, args = {}) => {
  const started = Date.now();
  const response = await fetch(`${base}/api/commands`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ type, args }),
  });
  const body = await response.json();
  console.log(`${type} → ${response.status} in ${((Date.now() - started) / 1000).toFixed(1)} s`, JSON.stringify(body).slice(0, 200));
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
for (let i = 0; i < 50 && !(await command("get_status")).studio_connected; i++) await page.waitForTimeout(200);
const bodies = () => page.evaluate(async () => {
  const api = document.querySelector("iframe").contentWindow.solidcraft;
  const r = await api.request("document.inspect", { measure: true });
  return { bodies: r.bodies.map(b => ({ name: b.name, volume: b.volume_mm3 })), errors: r.timeline.filter(f => f.error).length };
});

const stand = await command("design_object", { recipe: "phone_stand" });
const standBuild = await waitForBuild(base, stand);
assert(standBuild.volume_mm3 > 0, "phone stand built");

const lettered = await command("revise_design", { change_summary: "Put TERMINAL X26 on it", text: "TERMINAL X26" });
assert(lettered.ok && lettered.design.params.text === "TERMINAL X26" && lettered.design.params.body_color === "#0B0B0D"
  && lettered.design.params.text_color === "#E5243B", "TERMINAL X26 defaults to a black body and red lettering");
const letteredBuild = await waitForBuild(base, lettered);
let model = await bodies();
const letters = model.bodies.filter(b => b.name.startsWith("Lettering"));
assert(model.errors === 0 && model.bodies.length === letters.length + 1 && letters.length >= 10 && letters.every(b => b.volume > 0),
  `stand plus ${letters.length} raised glyph bodies, no timeline errors`);
assert(Math.abs(letteredBuild.volume_mm3 - standBuild.volume_mm3) < 1, "base volume still matches the design");
await page.screenshot({ path: `${shots}/style-terminal.png` });

const body = await command("revise_design", { change_summary: "Make the base white", body_color: "white" });
await waitForBuild(base, body);
assert(body.design.params.body_color === "#F4F4F2" && body.design.params.text_color === "#E5243B", "body colour changed, lettering kept red");
const text = await command("revise_design", { change_summary: "Make the text blue", text_color: "vision blue" });
await waitForBuild(base, text);
assert(text.design.params.text_color === "#3D5EEB" && text.design.params.text === "TERMINAL X26", "text colour changed, text kept");
model = await bodies();
assert(model.errors === 0 && model.bodies.length === letters.length + 1, "recolouring kept the same clean bodies without a rebuild");
await page.waitForTimeout(800);
await page.screenshot({ path: `${shots}/style-recoloured.png` });

const bad = await command("revise_design", { text_color: "sparkly" });
assert(bad.ok === false && /not a colour/.test(bad.reason), "unknown colour is refused with a reason");

const approved = await command("approve_design");
await page.getByRole("link", { name: /Download X26-lanyard-stand\.stl/ }).waitFor({ timeout: 60000 });
const session = await (await fetch(`${base}/api/session`)).json();
const stlUrl = session.artifact?.url ?? session.approved?.url;
const href = stlUrl ?? await page.getByRole("link", { name: /Download X26-lanyard-stand\.stl/ }).getAttribute("href");
const stl = new Uint8Array(await (await fetch(new URL(href, base))).arrayBuffer());
const triangles = new DataView(stl.buffer).getUint32(80, true);
assert(approved.stl_file === "X26-lanyard-stand.stl" && stl.length === 84 + triangles * 50 && triangles > 500,
  `STL exported with the lettering (${triangles} triangles, ${stl.length} bytes)`);
await browser.close();
