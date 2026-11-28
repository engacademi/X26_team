import { test } from "node:test";
import assert from "node:assert/strict";
import { Studio } from "../lib/fik/studio.mjs";
import { inspectStl } from "../lib/fik/mesh.mjs";
import { standMesh, stlBytes } from "../public/rehearsal/mesh.mjs";
const create = (s) =>
  s.command("design_object", {
    brief: "Fit my phone",
    device_thickness_mm: 32,
    logo_text: "",
  });
function finish(s) {
  const mesh = standMesh(s.state.parameters);
  return s.report({
    revision: s.state.revision,
    stlBase64: Buffer.from(stlBytes(mesh)).toString("base64"),
  });
}
test("revision, build and approval refer to the same exported bytes", async () => {
  const s = new Studio();
  assert.equal(create(s).parameters.device_thickness_mm, 16);
  assert.throws(() => s.approve({ revision: 1 }), /Wait/);
  const done = s.waitForBuild(1, 1000);
  assert.throws(
    () => s.report({ revision: 1, stlBase64: "AAAA" }),
    /Invalid STL/,
  );
  const built = finish(s);
  await done;
  assert.equal(built.build.boundsMm[0], 90);
  const approved = s.approve({ revision: 1 });
  assert.equal(s.approve({ revision: 1 }).seq, approved.seq);
  assert.equal(finish(s).seq, approved.seq);
  s.command("revise_design", {
    viewing_angle_deg: 70,
    cable_slot: true,
    revision: 1,
  });
  assert.equal(s.state.revision, 2);
  assert.equal(s.state.parameters.device_thickness_mm, 16);
  assert.equal(s.state.approvedRevision, null);
  assert.equal(s.state.artifact, null);
  assert.throws(
    () => s.report({ revision: 1, status: "failed", caption: "stale" }),
    /no longer current/,
  );
  assert.throws(() => s.approve({ revision: 1 }), /no longer current/);
  assert.notEqual(finish(s).build.volumeMm3, built.build.volumeMm3);
  assert.equal(s.files.size, 1);
});
test("text errors, unknown properties, failed builds and delayed exports", () => {
  const s = new Studio();
  assert.throws(() => s.command("design_object", { brief: "" }), /brief/);
  assert.throws(
    () => s.command("design_object", { brief: "stand", script: "" }),
    /Unknown/,
  );
  create(s);
  assert.throws(
    () => s.command("revise_design", { cable_slot: "false" }),
    /Invalid/,
  );
  s.report({ revision: 1, status: "failed", caption: "CAD unavailable" });
  assert.equal(s.state.stage, "failed");
  assert.throws(() => finish(s), /closed/);
  s.command("revise_design", { stand_width_mm: 60 });
  s.report({
    revision: 2,
    status: "completed",
    volumeMm3: 400,
    boundsMm: [2, 3, 4],
  });
  assert.throws(() => s.approve({ revision: 2 }), /export/);
  finish(s);
  assert.equal(s.approve({ revision: 2 }).stage, "approved");
});
test("simulated order advances once per milestone, retries preserve its identity, RFQ retains its STL", async () => {
  const s = new Studio({ interval: 5 });
  create(s);
  finish(s);
  s.approve({ revision: 1 });
  const args = {
    revision: 1,
    quantity: 2,
    ship_to: "Boston",
    material: "PETG",
    route: "3d_print",
  };
  const order = s.fabricate(args).order;
  assert.ok(order.quote.simulated);
  assert.equal(order.quote.totalCents, order.quote.unitCents * 2 + 500);
  assert.equal(s.fabricate(args).order.id, order.id);
  assert.throws(
    () => s.fabricate({ ...args, quantity: 4 }),
    /different details/,
  );
  const rfq = s.fabricate({ ...args, route: "manufacture" }).rfq;
  assert.equal(rfq.artifact.sha256, s.state.artifact.sha256);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(
    s.state.order.timeline.map((m) => m.status),
    ["accepted", "printing", "shipped", "delivered"],
  );
  assert.deepEqual(
    s.events.map((e) => e.seq),
    s.events.map((_, i) => i + 1),
  );
  const n = s.events.length;
  s.fabricate({ ...args, route: "manufacture" });
  assert.equal(s.events.length, n);
});
test("reference STL bounds, closed edges and volume hold at all fit limits with both cable choices", () => {
  for (const thick of [6, 16])
    for (const angle of [50, 80])
      for (const width of [60, 120])
        for (const slot of [false, true]) {
          const mesh = standMesh({
            device_thickness_mm: thick,
            viewing_angle_deg: angle,
            stand_width_mm: width,
            cable_slot: slot,
          });
          const { stats } = inspectStl(
            Buffer.from(stlBytes(mesh)).toString("base64"),
          );
          const edges = new Map();
          for (const tri of mesh)
            for (let i = 0; i < 3; i++) {
              const key = [tri[i].join(","), tri[(i + 1) % 3].join(",")]
                .sort()
                .join(":");
              edges.set(key, (edges.get(key) ?? 0) + 1);
            }
          assert.ok([...edges.values()].every((n) => n === 2));
          assert.equal(stats.boundsMm[0], width);
          assert.equal(stats.boundsMm[2], 80);
          const depth = Math.max(
            72,
            9 + thick + 76 / Math.tan((angle * Math.PI) / 180),
          );
          assert.ok(Math.abs(stats.boundsMm[1] - depth) < 0.001);
          const expected =
            width * (72 * 4 + 4 * 12 + 4 * 76) - (slot ? 12 * 4 * 9 : 0);
          assert.ok(Math.abs(expected - stats.volumeMm3) < 0.1);
        }
});
