// A reload must show the current model again, even while the old tab's event stream is still open.
// Run the dev server with FIK_DEV_TOKEN=test, then: node tests/reload-e2e.mjs [http://localhost:3200]
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:3200";
const command = async (type, args = {}) => {
  const r = await fetch(`${base}/api/commands`, { method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${process.env.FIK_DEV_TOKEN ?? "test"}` },
    body: JSON.stringify({ type, args }) });
  const b = await r.json(); if (!r.ok) throw Error(b.error); return b;
};
const assert = (ok, message) => { if (!ok) throw Error(`FAILED: ${message}`); console.log(`✓ ${message}`); };
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const ready = async page => {
  await page.goto(base);
  const caption = page.locator("section[aria-label='Live build'] [role=status]");
  for (let i = 0; i < 500 && !/Ready|built/.test(await caption.textContent() ?? ""); i++) await page.waitForTimeout(300);
  return caption;
};
const letters = page => page.evaluate(async () => {
  const api = document.querySelector("iframe").contentWindow.solidcraft;
  return (await api.request("document.inspect", {})).bodies.length;
});
const first = await context.newPage();
await ready(first);
for (let i = 0; i < 50 && !(await command("get_status")).studio_connected; i++) await first.waitForTimeout(200);
const res = await command("design_object", { recipe: "lanyard_badge", text: "X26 HACKATHON" });
for (let i = 0; i < 400; i++) { const s = await command("get_status"); if (s.build?.revision === res.revision) break; await first.waitForTimeout(250); }
const before = await letters(first);
assert(before > 1, `first tab built the badge with lettering (${before} bodies)`);

// Same browser session in a second tab while the first is still connected, like a reload before the old stream closes.
const second = await context.newPage();
const caption = await ready(second);
for (let i = 0; i < 400 && !/built and checked/.test(await caption.textContent() ?? ""); i++) await second.waitForTimeout(250);
const after = await letters(second);
assert(after === before, `the reloaded tab rebuilt the same model (${after} bodies)`);
await browser.close();
console.log("reload-e2e passed");
