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

/** Isometric view, framed on the whole model, so every build step stays in view. */
const fit = (api: SolidApi) => api.request("ui.camera", { yaw: -Math.PI / 4, pitch: 0.61548, roll: 0, fit: true }).catch(() => {});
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
 * onStep receives a caption and the SolidCraft commands of each step so the page can narrate the build.
 */
export async function playProfile(
  api: SolidApi, plan: Profile, onStep: (caption: string, commands?: string[]) => void,
  { pauseMs = 900, holeCaption }: { pauseMs?: number; holeCaption?: string } = {},
) {
  const step = async (caption: string, commands: string[], run: () => Promise<unknown>) => {
    onStep(caption, commands);
    await run();
    await sleep(pauseMs);
  };
  await step("Opening a new design", ["ui.documents new"], () => api.request("ui.documents", { action: "new" }));
  await step("Sketching the outline", ["sketch.create XY", `sketch.line ${plan.outline.length} points, closed`, "sketch.finish"], async () => {
    await api.execute("sketch.create", { plane: "XY", name: `${plan.title} outline` });
    await api.execute("sketch.line", { points: plan.outline, closed: true, ids: plan.outline.map((_, i) => `edge-${i + 1}`) });
    await api.execute("sketch.finish", {});
    await fit(api);
  });
  await step(`Extruding ${plan.thickness_mm} mm`, [`solid.extrude ${plan.thickness_mm} mm, new body`], async () => {
    await api.execute("solid.extrude", {
      distance: plan.thickness_mm, direction: "positive", operation: "new_body", body_name: plan.title,
    });
    await fit(api);
  });
  if (plan.holes.length) {
    const caption = holeCaption ?? `Cutting ${plan.holes.length} through hole${plan.holes.length === 1 ? "" : "s"}`;
    const commands = ["sketch.create XY", ...plan.holes.map(h => `sketch.circle.center ⌀${h.diameter_mm} at ${h.x_mm}, ${h.y_mm}`),
      "sketch.finish", `solid.extrude ${plan.thickness_mm} mm, cut`];
    await step(caption, commands, async () => {
      await api.execute("sketch.create", { plane: "XY", name: "Through holes" });
      for (const h of plan.holes)
        await api.execute("sketch.circle.center", { center: [h.x_mm, h.y_mm], diameter: h.diameter_mm });
      await api.execute("sketch.finish", {});
      await api.execute("solid.extrude", { distance: plan.thickness_mm, direction: "positive", operation: "cut" });
    });
  }
  onStep("Checking the model", ["document.inspect measure"]);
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

/**
 * Exports the current body as binary STL. SolidCraft hands finished files to a blob
 * download anchor (outside embed mode), so the anchor click is intercepted to keep the bytes.
 */
export async function exportStl(frame: HTMLIFrameElement, api: SolidApi, name: string): Promise<Blob> {
  const win = frame.contentWindow as (Window & typeof globalThis) | null;
  if (!win) throw Error("The CAD editor is not loaded.");
  const anchor = win.HTMLAnchorElement.prototype, native = anchor.click;
  let captured: Promise<Blob> | null = null;
  anchor.click = function (this: HTMLAnchorElement) {
    if (this.download && this.href.startsWith("blob:")) captured = fetch(this.href).then(r => r.blob());
    else native.call(this);
  };
  try {
    await api.execute("file.export", { path: `/downloads/${name.replace(/[^a-z0-9_.-]/gi, "_")}.stl`, format: "stl" });
    const deadline = Date.now() + 15000;
    while (!captured && Date.now() < deadline) await sleep(50);
    if (!captured) throw Error("SolidCraft did not produce an STL file.");
    const blob: Blob = await captured;
    if (blob.size < 84) throw Error("The STL file is empty.");
    return new Blob([blob], { type: "model/stl" });
  } finally {
    anchor.click = native;
  }
}

/** Turns on SolidCraft's own agent pointer so viewers see the build being driven. */
export const showAgentCursor = (api: SolidApi) =>
  api.request("ui.agent_cursor", { show: true, follow_camera: true, speed: 3 }).catch(() => {});
