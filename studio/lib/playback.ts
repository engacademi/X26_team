import { expectedVolume, type Profile } from "./profile";

export type SolidApi = {
  request: (method: string, params?: Record<string, unknown>) => Promise<unknown>;
  execute: (command: string, params?: Record<string, unknown>) => Promise<unknown>;
};
export type Inspection = {
  active_sketch: number | null;
  timeline: { id: number; type: string; error?: string | null }[];
  bodies: { name: string; volume_mm3?: number; bbox?: { min: number[]; max: number[] } }[];
};
export type BuildResult = { volume_mm3: number; expected_volume_mm3: number; bbox?: { min: number[]; max: number[] } };

/** Frames the whole model so every build step stays in view. */
const fit = (api: SolidApi) => api.request("ui.camera", { fit: true }).catch(() => {});
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Waits for the embedded SolidCraft editor to expose its automation API. */
export async function waitForSolid(frame: HTMLIFrameElement, timeoutMs = 120000): Promise<SolidApi> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const api = (frame.contentWindow as (Window & { solidcraft?: SolidApi }) | null)?.solidcraft;
    if (api) {
      try { await api.request("document.inspect", {}); return api; } catch {}
    }
    await sleep(400);
  }
  throw Error("SolidCraft did not start. Run npm run setup:solidcraft and reload.");
}

/**
 * Builds the profile in a fresh document, one visible step at a time.
 * onStep receives a caption for each step so the page can narrate the build.
 */
export async function playProfile(api: SolidApi, plan: Profile, onStep: (caption: string) => void, pauseMs = 900) {
  const step = async (caption: string, run: () => Promise<unknown>) => {
    onStep(caption);
    await run();
    await sleep(pauseMs);
  };
  await step("Opening a new design", () => api.request("ui.documents", { action: "new" }));
  await step("Sketching the outline", async () => {
    await api.execute("sketch.create", { plane: "XY", name: `${plan.title} outline` });
    await api.execute("sketch.line", { points: plan.outline, closed: true, ids: plan.outline.map((_, i) => `edge-${i + 1}`) });
    await api.execute("sketch.finish", {});
    await fit(api);
  });
  await step(`Extruding ${plan.thickness_mm} mm`, async () => {
    await api.execute("solid.extrude", {
      distance: plan.thickness_mm, direction: "positive", operation: "new_body", body_name: plan.title,
    });
    await fit(api);
  });
  if (plan.holes.length) {
    await step(plan.holes.length === 1 ? "Cutting the lanyard hole" : "Cutting the lanyard and cable channels", async () => {
      await api.execute("sketch.create", { plane: "XY", name: "Through holes" });
      for (const h of plan.holes)
        await api.execute("sketch.circle.center", { center: [h.x_mm, h.y_mm], diameter: h.diameter_mm });
      await api.execute("sketch.finish", {});
      await api.execute("solid.extrude", { distance: plan.thickness_mm, direction: "positive", operation: "cut" });
    });
  }
  onStep("Checking the model");
  const inspection = (await api.request("document.inspect", { measure: true, sketch_counts: true })) as Inspection;
  const body = inspection.bodies[0];
  if (inspection.bodies.length !== 1 || inspection.timeline.some(f => f.error) || typeof body?.volume_mm3 !== "number")
    throw Error("The CAD rebuild did not produce one clean solid.");
  const expected = expectedVolume(plan);
  if (Math.abs(body.volume_mm3 - expected) > Math.max(1, expected * 0.002))
    throw Error("The built model's volume does not match the design.");
  await fit(api);
  return { volume_mm3: body.volume_mm3, expected_volume_mm3: expected, bbox: body.bbox } satisfies BuildResult;
}

/** Asks SolidCraft to write an STL; the editor delivers it as a browser download. */
export const exportStl = (api: SolidApi, name: string) =>
  api.execute("file.export", { path: `/downloads/${name.replace(/[^a-z0-9_.-]/gi, "_")}.stl`, format: "stl" });
