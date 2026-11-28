// End to end: the API drives the real Studio page and SolidCraft, the way VoiceOS tools will.
// Run the dev server with FIK_DEV_TOKEN=test NEXT_PUBLIC_FIK_API=http://localhost:3200 FIK_ORDER_STEP_MS=1500,
// then: node tests/api-e2e.mjs [http://localhost:3200]
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:3200";
const token = process.env.FIK_DEV_TOKEN ?? "test";
const command = async (type, args = {}) => {
  const started = Date.now();
  const response = await fetch(`${base}/api/commands`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ type, args }),
  });
  const body = await response.json();
  console.log(`${type} → ${response.status} in ${((Date.now() - started) / 1000).toFixed(1)} s`, JSON.stringify(body).slice(0, 260));
  if (!response.ok) throw Error(body.error);
  return body;
};
const assert = (ok, message) => { if (!ok) throw Error(`FAILED: ${message}`); console.log(`✓ ${message}`); };

const unauthorized = await fetch(`${base}/api/commands`, { method: "POST", body: JSON.stringify({ type: "get_status" }) });
assert(unauthorized.status === 401, "rejects a call without the dev token");

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", e => console.log("pageerror:", e.message));
await page.goto(base);
const caption = page.locator("main [role=status]");
for (let i = 0; i < 500 && !(await caption.textContent())?.includes("Ready"); i++) await page.waitForTimeout(300);
assert((await caption.textContent())?.includes("Ready"), "Studio page and SolidCraft are ready");
for (let i = 0; i < 50 && !(await command("get_status")).studio_connected; i++) await page.waitForTimeout(200);

const badge = await command("design_object", { brief: "A lanyard badge for the X26 hackathon", recipe: "lanyard_badge" });
assert(badge.status === "built" && badge.volume_mm3 > 0, `badge built and checked (${badge.volume_mm3} mm³)`);
assert(/phone stand/i.test(badge.next), "result steers the agent to offer the phone stand");

const stand = await command("revise_design", { change_summary: "Turn it into a phone stand", recipe: "phone_stand", device_thickness_mm: 9 });
assert(stand.status === "built" && stand.design.params.stand_width_mm === 54, "badge became a 54 mm wide phone stand");

const angled = await command("revise_design", { change_summary: "70 degrees", viewing_angle_deg: "70" });
assert(angled.status === "built" && angled.design.params.viewing_angle_deg === 70 && angled.revision === stand.revision + 1, "A/B answer rebuilt at 70°");
await page.screenshot({ path: "tests/out-api-stand-70.png" });

const approved = await command("approve_design");
assert(approved.stl_file === "X26-lanyard-stand.stl", "approval names the STL the page exports");
await page.getByRole("link", { name: /Download X26-lanyard-stand\.stl/ }).waitFor({ timeout: 60000 });
assert(true, "page exported the STL after the approval event");

const order = await command("fabricate", { route: "3d_print", quantity: 2, material: "PETG", ship_to: "X26 venue, Toronto" });
assert(order.simulated && order.order.price_usd > 0, `simulated print quote $${order.order.price_usd}`);
let status;
for (let i = 0; i < 40; i++) {
  status = await (await fetch(`${base}/api/session`)).json();
  if (status.order?.status === "Delivered") break;
  await page.waitForTimeout(500);
}
assert(status.order.history.map(h => h.status).join(" → ") === "Accepted by the print service → Printing → Shipped → Delivered", "order timeline ran to Delivered");
assert((await caption.textContent())?.includes("Delivered"), "page caption shows the delivery");
assert(await page.locator("nav li[data-state=current]").textContent() === "Shipped", "progress rail reached Shipped");

const rfq = await command("fabricate", { route: "manufacture", quantity: 500, material: "PLA", to: "maker@example.com" });
assert(rfq.rfq.attachment === "X26-lanyard-stand.stl" && /500/.test(rfq.rfq.subject), "manufacture route drafts the request for quote");
await page.screenshot({ path: "tests/out-api-final.png" });
await browser.close();
console.log("\nEnd-to-end flow passed");
