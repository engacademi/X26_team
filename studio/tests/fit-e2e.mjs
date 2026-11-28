// Long lettering must stay on the part: builds wide text on the badge and the phone stand, then checks every
// lettering body sits inside the base body's footprint. Also checks "x26 colours" and "red and black".
// Run the dev server with FIK_DEV_TOKEN=test, then: node tests/fit-e2e.mjs [http://localhost:3200] [screenshot-dir]
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:3200";
const shots = process.argv[3] ?? "tests";
const token = process.env.FIK_DEV_TOKEN ?? "test";
let pair = "";
const command = async (type, args = {}) => {
  const response = await fetch(`${base}/api/commands`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(pair ? { "x-fik-pair": pair } : {}) },
    body: JSON.stringify({ type, args }),
  });
  const body = await response.json();
  if (!response.ok) throw Error(body.error);
  return body;
};
const assert = (ok, message) => { if (!ok) throw Error(`FAILED: ${message}`); console.log(`✓ ${message}`); };

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-gpu-compositing"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", e => console.log("pageerror:", e.message));
await page.goto(base);
const caption = page.locator("section[aria-label='Live build'] [role=status]");
for (let i = 0; i < 500 && !(await caption.textContent())?.includes("Ready"); i++) await page.waitForTimeout(300);
const code = page.locator("[aria-label^='Pairing code']");
if (await code.count()) pair = (await code.textContent()).trim();
for (let i = 0; i < 50 && !(await command("get_status")).studio_connected; i++) await page.waitForTimeout(200);

async function built(result) {
  for (let i = 0; i < 400; i++) {
    const s = await command("get_status");
    if (s.revision >= result.revision && s.build?.revision === s.revision) {
      if (s.build.error) throw Error(`FAILED: build error ${s.build.error}`);
      return s;
    }
    await page.waitForTimeout(250);
  }
  throw Error("FAILED: build timed out");
}
const footprint = () => page.evaluate(async () => {
  const api = document.querySelector("iframe").contentWindow.solidcraft;
  const r = await api.request("document.inspect", { measure: true });
  const letters = r.bodies.filter(b => b.name.startsWith("Lettering"));
  const baseBody = r.bodies.find(b => !b.name.startsWith("Lettering"));
  const min = [0, 1].map(k => Math.min(...letters.map(b => b.bbox.min[k])));
  const max = [0, 1].map(k => Math.max(...letters.map(b => b.bbox.max[k])));
  return { errors: r.timeline.filter(f => f.error).length, n: letters.length, base: baseBody.bbox, min, max };
});
const inside = f => f.n > 0 && f.errors === 0 && [0, 1].every(k => f.min[k] >= f.base.min[k] - 0.01 && f.max[k] <= f.base.max[k] + 0.01);

const cases = [
  ["phone_stand", "X26 HACKATHON"],
  ["lanyard_badge", "X26 HACKATHON"],
  ["lanyard_badge", "TERMINAL X26 HACKATHON"],
  ["phone_stand", "WWW MMM WWW"],
];
for (const [recipe, text] of cases) {
  const s = await built(await command("design_object", { recipe, text }));
  const f = await footprint();
  console.log(`  ${recipe} "${text}": letters x ${f.min[0].toFixed(1)}..${f.max[0].toFixed(1)} y ${f.min[1].toFixed(1)}..${f.max[1].toFixed(1)}; part x ${f.base.min[0].toFixed(1)}..${f.base.max[0].toFixed(1)} y ${f.base.min[1].toFixed(1)}..${f.base.max[1].toFixed(1)}`);
  assert(inside(f) && s.build.volume_mm3 > 0, `${recipe}: "${text}" stays inside the part`);
  await page.screenshot({ path: `${shots}/fit-${recipe}-${text.replace(/\W+/g, "-")}.png` });
}

let s = await built(await command("revise_design", { color: "x26 colours" }));
assert(s.design.params.body_color === "#0B0B0D" && s.design.params.text_color === "#E5243B", "x26 colours: terminal black body, terminal red lettering");
s = await built(await command("revise_design", { color: "white" }));
s = await built(await command("revise_design", { color: "red and black" }));
assert(s.design.params.body_color === "#111111" && s.design.params.text_color === "#D7263D", "red and black: black body, red lettering");
await page.screenshot({ path: `${shots}/fit-red-and-black.png` });
await browser.close();
console.log("fit-e2e passed");
