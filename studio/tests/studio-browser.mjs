// Real-engine check: opens the studio, builds the badge, turns it into a stand, changes the angle.
// Usage: npm run dev -- -p 3100, then node tests/studio-browser.mjs [url]
import { chromium } from "playwright";

const url = process.argv[2] ?? "http://localhost:3100/";
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", e => console.log("pageerror:", e.message));
await page.goto(url);
const caption = page.locator("section[aria-label='Live build'] [role=status]");
const alert = page.locator("section[aria-label='Live build'] [role=alert]");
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
await page.screenshot({ path: "tests/out-empty-chat.png" });
await page.locator("summary", { hasText: "Controls without voice" }).click();
const controls = page.locator("details");
for (const [button, done] of [
  ["Make the X26 badge", "X26 lanyard badge is built"],
  ["Turn it into a phone stand", "phone stand is built"],
  ["Angle 70°", "phone stand is built"],
]) {
  const started = Date.now();
  await controls.getByRole("button", { name: button, exact: true }).click();
  await waitFor("Opening a new design", 10000).catch(() => {});
  await waitFor(done);
  console.log(`${button}: ok in ${((Date.now() - started) / 1000).toFixed(1)} s ·`, await page.getByText(/Checked:/).last().textContent());
  await page.screenshot({ path: `tests/out-${button.replace(/\W+/g, "-")}.png` });
}
await controls.getByRole("button", { name: "Approve", exact: true }).click();
await waitFor("STL exported", 30000);
const link = page.locator("a[download]").last();
const download = await Promise.all([page.waitForEvent("download"), link.click()]).then(([d]) => d);
const bytes = await (await import("node:fs/promises")).readFile(await download.path());
const triangles = bytes.readUInt32LE(80);
if (bytes.length !== 84 + triangles * 50) throw Error(`Not a binary STL: ${bytes.length} bytes, ${triangles} triangles`);
console.log(`STL: ${download.suggestedFilename()} · ${bytes.length} bytes · ${triangles} triangles`);
await page.screenshot({ path: "tests/out-approved.png" });
await browser.close();
