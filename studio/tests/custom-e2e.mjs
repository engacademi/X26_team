// End to end for custom flat parts: the API drives the real Studio page and SolidCraft, as the VoiceOS tool will.
// Run the dev server with FIK_DEV_TOKEN=test NEXT_PUBLIC_FIK_API=http://localhost:3300 on port 3300,
// then: node tests/custom-e2e.mjs [http://localhost:3300]
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { waitForBuild } from "./wait-for-build.mjs";

const base = process.argv[2] ?? "http://localhost:3300";
const token = process.env.FIK_DEV_TOKEN ?? "test";
const command = async (type, args = {}) => {
  const started = Date.now();
  const response = await fetch(`${base}/api/commands`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ type, args }),
  });
  const body = await response.json();
  console.log(`${type} → ${response.status} in ${((Date.now() - started) / 1000).toFixed(1)} s`, JSON.stringify(body).slice(0, 220));
  if (!response.ok) throw Error(body.error);
  return body;
};
const assert = (ok, message) => { if (!ok) throw Error(`FAILED: ${message}`); console.log(`✓ ${message}`); };

const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-gpu-compositing"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
page.on("pageerror", e => console.log("pageerror:", e.message));
await page.goto(base);
const caption = page.locator("section[aria-label='Live build'] [role=status]");
for (let i = 0; i < 500 && !(await caption.textContent())?.includes("Ready"); i++) await page.waitForTimeout(300);
assert((await caption.textContent())?.includes("Ready"), "Studio page and SolidCraft are ready");
for (let i = 0; i < 50 && !(await command("get_status")).studio_connected; i++) await page.waitForTimeout(200);

// Keychain tag: start the command, capture the mock design while it is on screen, then wait for the build.
const keychainCall = command("design_custom_part", {
  brief: "A keychain tag for the X26 hackathon with a hole for the ring",
  title: "X26 keychain tag", size_summary: "50 × 30 mm, 3 mm thick, one 5 mm ring hole",
  outline_mm: [[0, 0], [40, 0], [50, 10], [50, 20], [40, 30], [0, 30]],
  holes: [{ x_mm: 42, y_mm: 15, diameter_mm: 5 }], thickness_mm: 3,
});
for (let i = 0; i < 100 && !(await caption.textContent())?.includes("Drafting a mock design"); i++) await page.waitForTimeout(100);
assert((await caption.textContent())?.includes("Drafting a mock design") &&
  await page.locator("[aria-label='Mock design']").last().isVisible(), "chat shows the mock design card before the live build");
await page.screenshot({ path: "tests/out-custom-mock.png" });
const keychain = await keychainCall;
const keychainBuild = await waitForBuild(base, keychain);
const expectedKeychain = (50 * 30 - 2 * 50 - Math.PI * 6.25) * 3;
assert(keychain.ok && Math.abs(keychainBuild.volume_mm3 - expectedKeychain) < 2,
  `keychain built and checked (${keychainBuild.volume_mm3} mm³, expected ${Math.round(expectedKeychain)})`);
await page.screenshot({ path: "tests/out-custom-keychain.png" });

const thicker = await command("revise_design", { change_summary: "Make it 4 mm thick", thickness_mm: 4 });
const thickerBuild = await waitForBuild(base, thicker);
assert(thicker.ok && thicker.design.params.thickness_mm === 4 && Math.abs(thickerBuild.volume_mm3 - expectedKeychain * 4 / 3) < 2,
  "revision kept the outline and rebuilt at 4 mm");

const bracket = await command("design_custom_part", {
  brief: "An L bracket to mount a small shelf, two screw holes", title: "L bracket",
  outline_mm: [[0, 0], [60, 0], [60, 15], [15, 15], [15, 60], [0, 60]],
  holes: [{ x_mm: 45, y_mm: 7.5, diameter_mm: 5 }, { x_mm: 7.5, y_mm: 45, diameter_mm: 5 }], thickness_mm: 4,
});
const expectedBracket = (60 * 15 + 15 * 45 - 2 * Math.PI * 6.25) * 4;
const bracketBuild = await waitForBuild(base, bracket);
assert(bracket.ok && Math.abs(bracketBuild.volume_mm3 - expectedBracket) < 2,
  `L bracket built and checked (${bracketBuild.volume_mm3} mm³)`);
await page.screenshot({ path: "tests/out-custom-bracket.png" });

const approved = await command("approve_design");
assert(approved.stl_file === "L-bracket.stl", `approval names the STL (${approved.stl_file})`);
for (let i = 0; i < 100 && !(await caption.textContent())?.includes("STL exported"); i++) await page.waitForTimeout(300);
const link = page.locator("a[download]").last();
const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
const bytes = await readFile(await download.path());
const triangles = bytes.readUInt32LE(80);
assert(bytes.length === 84 + triangles * 50, `page exported ${download.suggestedFilename()} (${triangles} triangles)`);

const beforeRejection = await command("get_status");
const report = body => fetch(`${base}/api/build-result`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
assert((await report(beforeRejection.build)).ok, "retrying the finished CAD report succeeds");
assert((await report({ ...beforeRejection.build, design: keychain.design })).status === 409,
  "reports for a different shape cannot replace the same revision");
const star = [0, 2, 4, 1, 3].map(i => {
  const a = (Math.PI * 2 * i) / 5 + Math.PI / 2;
  return [40 + 40 * Math.cos(a), 40 + 40 * Math.sin(a)];
});
const rejected = await command("design_custom_part", { brief: "A star", title: "Star", outline_mm: star });
assert(rejected.ok === false && /crosses itself/.test(rejected.reason), `invalid star rejected: "${rejected.reason}"`);
const status = await command("get_status");
assert(status.stage === "approved" && status.design.params.title === "L bracket" && status.brief === beforeRejection.brief &&
  status.revision === beforeRejection.revision, "a rejected shape preserves the approved design, brief and revision");

await page.reload();
await page.locator("summary", { hasText: "Controls without voice" }).click();
const [manualReport] = await Promise.all([
  page.waitForResponse(response => response.url() === `${base}/api/build-result` &&
    response.request().method() === "POST" &&
    response.request().postDataJSON().revision === status.revision + 1, { timeout: 90000 }),
  page.getByRole("button", { name: "Keychain tag", exact: true }).click(),
]);
assert(manualReport.ok(), "Studio accepted the manual revision's CAD report");
const fresh = await command("get_status");
assert(fresh.revision === status.revision + 1 && fresh.stage === "designed" &&
  fresh.approved === null && fresh.design.params.title === "X26 keychain tag", "a manual build clears approval of the previous voice revision");

await browser.close();
console.log("\nCustom part flow passed");
