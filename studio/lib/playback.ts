import { expectedVolume, type Profile } from "./profile";
import { ENGRAVE_MM, RAISE_MM, TEXT_MARGIN_MM, type TextPlacement } from "./recipes";

export const LETTERING = "Lettering";
export type Styling = {
  text?: string; text_style?: "engraved"; placement?: TextPlacement; body_color?: string; text_color?: string;
};

export type SolidApi = {
  request: (method: string, params?: Record<string, unknown>) => Promise<unknown>;
  execute: (command: string, params?: Record<string, unknown>) => Promise<unknown>;
};
export type Inspection = {
  active_sketch: number | null;
  timeline: { id: number; type: string; error?: string | null }[];
  bodies: { name: string; volume_mm3?: number; bbox?: { min: number[]; max: number[] } }[];
};
export type BuildResult = {
  volume_mm3: number; expected_volume_mm3: number; bbox?: { min: number[]; max: number[] }; lettering_mm3?: number;
};

/** The drawn text's extent in the sketch being edited, from every curve point SolidCraft reports. */
async function textBounds(api: SolidApi) {
  const sketch = (await api.execute("sketch.inspect", {})) as { curves: Record<string, unknown>[] };
  const xs: number[] = [], ys: number[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v) && v.length === 2 && v.every(n => typeof n === "number")) { xs.push(v[0]); ys.push(v[1]); }
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  sketch.curves.forEach(walk);
  if (!xs.length) throw Error("The lettering sketch has no curves.");
  const link = sketch.curves.find(c => typeof c.link === "string")?.link as string | undefined;
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), link };
}

/**
 * Glyph widths vary by font, so the planned size is only an estimate. Measure the real text, then shrink and
 * re-centre it inside the space the plan cleared for it, so it never spills off the part or onto a hole.
 */
export async function fitText(api: SolidApi, text: string, placement: TextPlacement) {
  const [cx, cy] = placement.center;
  const room = { w: placement.box[0] - 2 * TEXT_MARGIN_MM, h: placement.box[1] - 2 * TEXT_MARGIN_MM };
  let b = await textBounds(api);
  const w = b.x1 - b.x0, h = b.y1 - b.y0;
  const scale = Math.min(1, room.w / w, room.h / h) * 0.97;
  const height = Math.floor(placement.height * scale * 10) / 10;
  if (height < 3) throw Error(`"${text}" does not fit on this part; use shorter text or make the part bigger.`);
  // Text scales about its anchor, so move the anchor to put the scaled middle on the planned centre.
  const mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2, k = height / placement.height;
  const at = [cx - k * (mx - placement.at[0]), cy - k * (my - placement.at[1])];
  await api.execute("sketch.edit_text", { ...(b.link ? { link: b.link } : { entity: "l1" }), height, at });
  b = await textBounds(api);
  const slack = 0.3;
  if (b.x1 - b.x0 > room.w + slack || b.y1 - b.y0 > room.h + slack
    || Math.abs((b.x0 + b.x1) / 2 - cx) > 0.5 || Math.abs((b.y0 + b.y1) / 2 - cy) > 0.5)
    throw Error(`"${text}" does not fit on this part; use shorter text or make the part bigger.`);
  return height;
}

/** Colours the base and lettering bodies in the preview. Runs again on its own for a colour-only change. */
export async function applyColors(api: SolidApi, title: string, { body_color, text_color }: Styling) {
  if (body_color) await api.execute("appearance.assign", { bodies: [title], color: body_color });
  if (!text_color) return;
  // SolidCraft makes one body per glyph: Lettering, Lettering (2), and so on.
  const { bodies } = (await api.request("document.inspect", {})) as Inspection;
  const letters = bodies.map(b => b.name).filter(isLettering);
  if (letters.length) await api.execute("appearance.assign", { bodies: letters, color: text_color });
}

const isLettering = (name: string) => name === LETTERING || name.startsWith(`${LETTERING} (`);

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
  { pauseMs = 900, holeCaption, styling = {} }: { pauseMs?: number; holeCaption?: string; styling?: Styling } = {},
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
  let lettering_mm3: number | undefined, volume = body.volume_mm3;
  const { text, placement } = styling;
  if (text && placement && styling.text_style === "engraved") {
    // Engraved: cut the letters into the top face. The base was checked above, so the cut must only remove material.
    await step(`Engraving "${text}" ${ENGRAVE_MM} mm deep`, ["sketch.create top face", `sketch.text "${text}" ${placement.height} mm`,
      "sketch.finish", `solid.extrude ${ENGRAVE_MM} mm, cut`], async () => {
      await api.execute("sketch.create", {
        plane: { origin: [0, 0, plan.thickness_mm], x_dir: [1, 0, 0], y_dir: [0, 1, 0] }, name: "Lettering sketch",
      });
      await api.execute("sketch.text", { text, at: placement.at, height: placement.height, align: "center", angle: placement.angle });
      await fitText(api, text, placement);
      await api.execute("sketch.finish", {});
      await api.execute("solid.extrude", { distance: ENGRAVE_MM, direction: "negative", operation: "cut" });
    });
    const after = (await api.request("document.inspect", { measure: true })) as Inspection;
    const engraved = after.bodies[0]?.volume_mm3 ?? 0;
    if (after.bodies.length !== 1 || after.timeline.some(f => f.error) || !(engraved < expected - 0.5) || !(engraved > expected * 0.5))
      throw Error("The engraving did not cut cleanly into one solid.");
    lettering_mm3 = engraved - expected;
    volume = engraved;
  } else if (text && placement) {
    // The base is checked against the design first; the lettering is its own raised body on the top face.
    await step(`Raising "${text}" ${RAISE_MM} mm`, ["sketch.create top face", `sketch.text "${text}" ${placement.height} mm`, "sketch.finish",
      `solid.extrude ${RAISE_MM} mm, new body ${LETTERING}`], async () => {
      await api.execute("sketch.create", {
        plane: { origin: [0, 0, plan.thickness_mm], x_dir: [1, 0, 0], y_dir: [0, 1, 0] }, name: "Lettering sketch",
      });
      await api.execute("sketch.text", { text, at: placement.at, height: placement.height, align: "center", angle: placement.angle });
      await fitText(api, text, placement);
      await api.execute("sketch.finish", {});
      await api.execute("solid.extrude", { distance: RAISE_MM, direction: "positive", operation: "new_body", body_name: LETTERING });
    });
    const after = (await api.request("document.inspect", { measure: true })) as Inspection;
    const base = after.bodies.find(b => b.name === plan.title), letters = after.bodies.filter(b => isLettering(b.name));
    lettering_mm3 = letters.reduce((sum, b) => sum + (b.volume_mm3 ?? 0), 0);
    if (after.timeline.some(f => f.error) || !base || !letters.length || after.bodies.length !== letters.length + 1 || !(lettering_mm3 > 0))
      throw Error("The lettering did not build as clean raised letters on the part.");
    if (Math.abs((base.volume_mm3 ?? 0) - expected) > Math.max(1, expected * 0.002))
      throw Error("Adding the lettering changed the base part.");
  }
  await applyColors(api, plan.title, styling);
  await fit(api);
  return { volume_mm3: volume, expected_volume_mm3: expected, bbox: body.bbox, lettering_mm3 } satisfies BuildResult;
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
