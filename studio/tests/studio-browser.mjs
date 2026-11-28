// Real-engine check: opens the studio, builds the badge, turns it into a stand, changes the angle.
// Usage: npm run dev -- -p 3100, then node tests/studio-browser.mjs [url]
import { chromium } from "playwright";

const url = process.argv[2] ?? "http://localhost:3100/";
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", e => console.log("pageerror:", e.message));
await page.goto(url);
const caption = page.locator("main [role=status]");
const alert = page.locator("main [role=alert]");
const waitFor = async (text, ms = 120000) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await alert.count()) throw Error(`Studio error: ${await alert.textContent()}`);
    if ((await caption.textContent())?.includes(text)) return;
    await page.waitForTimeout(300);
  }
  throw Error(`Timed out waiting for "${text}"; caption is "${await caption.textContent()}"`);
};

await waitFor("Ready", 150000);
await page.getByText("Controls without voice").click();
for (const [button, done] of [
  ["Make the X26 badge", "lanyard badge is ready"],
  ["Turn it into a phone stand", "now a phone stand"],
  ["Angle 70°", "now a phone stand"],
]) {
  const started = Date.now();
  await page.getByRole("button", { name: button }).click();
  await waitFor("Opening a new design", 10000).catch(() => {});
  await waitFor(done);
  console.log(`${button}: ok in ${((Date.now() - started) / 1000).toFixed(1)} s ·`, await page.locator("aside").getByText("Checked").textContent());
  await page.screenshot({ path: `tests/out-${button.replace(/\W+/g, "-")}.png` });
}
await page.getByRole("button", { name: "Approve and export STL" }).click();
await waitFor("STL exported", 30000);
const link = page.locator("aside a[download]");
const download = await Promise.all([page.waitForEvent("download"), link.click()]).then(([d]) => d);
const bytes = await (await import("node:fs/promises")).readFile(await download.path());
const triangles = bytes.readUInt32LE(80);
if (bytes.length !== 84 + triangles * 50) throw Error(`Not a binary STL: ${bytes.length} bytes, ${triangles} triangles`);
console.log(`STL: ${download.suggestedFilename()} · ${bytes.length} bytes · ${triangles} triangles`);
await page.screenshot({ path: "tests/out-approved.png" });
await browser.close();
