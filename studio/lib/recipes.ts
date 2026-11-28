import { validateProfile, type Hole, type Point, type Profile } from "./profile";

export type BadgeParams = { badge_width_mm: number; badge_height_mm: number; thickness_mm: number };
export type StandParams = {
  device_thickness_mm: number;
  viewing_angle_deg: number;
  stand_width_mm: number;
  cable_channel: boolean;
};
export type CustomParams = {
  title: string;
  outline_mm: Point[];
  holes: Hole[];
  thickness_mm: number;
};
export type Design =
  | { recipe: "lanyard_badge"; params: BadgeParams }
  | { recipe: "phone_stand"; params: StandParams }
  | { recipe: "custom_part"; params: CustomParams };

export const badgeDefaults: BadgeParams = { badge_width_mm: 54, badge_height_mm: 86, thickness_mm: 3 };
export const standDefaults: StandParams = {
  device_thickness_mm: 9, viewing_angle_deg: 65, stand_width_mm: 54, cable_channel: true,
};

const clamp = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** Fills defaults and clamps every value to its printable range. */
export function normalize(design: { recipe: string; params?: Record<string, unknown> }): Design {
  const p = design.params ?? {};
  if (design.recipe === "lanyard_badge") return { recipe: "lanyard_badge", params: {
    badge_width_mm: clamp(p.badge_width_mm, 40, 80, badgeDefaults.badge_width_mm),
    badge_height_mm: clamp(p.badge_height_mm, 60, 110, badgeDefaults.badge_height_mm),
    thickness_mm: clamp(p.thickness_mm, 2, 5, badgeDefaults.thickness_mm),
  } };
  if (design.recipe === "phone_stand") return { recipe: "phone_stand", params: {
    device_thickness_mm: clamp(p.device_thickness_mm, 6, 16, standDefaults.device_thickness_mm),
    viewing_angle_deg: clamp(p.viewing_angle_deg, 55, 75, standDefaults.viewing_angle_deg),
    stand_width_mm: clamp(p.stand_width_mm, 40, 120, standDefaults.stand_width_mm),
    cable_channel: typeof p.cable_channel === "boolean" ? p.cable_channel : standDefaults.cable_channel,
  } };
  if (design.recipe === "custom_part") return { recipe: "custom_part", params: normalizeCustom(p) };
  throw Error(`Unknown recipe "${design.recipe}". Use lanyard_badge, phone_stand or custom_part.`);
}

const MAX_SIZE_MM = 250;

/**
 * Cleans up an outline an agent wrote: numbers coerced and rounded, repeated points dropped,
 * the shape moved so its lower-left corner is at 0,0. Throws one sentence the agent can act on.
 */
export function normalizeCustom(p: Record<string, unknown>): CustomParams {
  const title = typeof p.title === "string" && p.title.trim() ? p.title.trim().slice(0, 60) : "Custom part";
  if (!Array.isArray(p.outline_mm) || p.outline_mm.length < 3)
    throw Error("Send outline_mm as a list of at least 3 [x, y] points in millimetres.");
  const raw = p.outline_mm.map((q, i) => {
    const pair = Array.isArray(q) ? q : q && typeof q === "object" ? [(q as Record<string, unknown>).x, (q as Record<string, unknown>).y] : [];
    const [x, y] = pair.map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error(`Outline point ${i + 1} is not a pair of numbers like [10, 20].`);
    return [round(x), round(y)] as Point;
  });
  const outline: Point[] = [];
  for (const q of raw) {
    const last = outline[outline.length - 1];
    if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) >= 0.1) outline.push(q);
  }
  while (outline.length > 3 && Math.hypot(outline[0][0] - outline[outline.length - 1][0], outline[0][1] - outline[outline.length - 1][1]) < 0.1)
    outline.pop();
  if (outline.length > 32)
    throw Error(`The outline has ${outline.length} points; simplify it to 32 or fewer.`);
  const minX = Math.min(...outline.map(q => q[0])), minY = Math.min(...outline.map(q => q[1]));
  const shifted = outline.map(([x, y]) => [round(x - minX), round(y - minY)] as Point);
  const width = Math.max(...shifted.map(q => q[0])), height = Math.max(...shifted.map(q => q[1]));
  if (width > MAX_SIZE_MM || height > MAX_SIZE_MM)
    throw Error(`The part is ${Math.round(width)} × ${Math.round(height)} mm; keep it within ${MAX_SIZE_MM} × ${MAX_SIZE_MM} mm.`);
  const holesIn = Array.isArray(p.holes) ? p.holes : [];
  if (holesIn.length > 12) throw Error(`There are ${holesIn.length} holes; use 12 or fewer.`);
  const holes: Hole[] = holesIn.map((h, i) => {
    const o = (h ?? {}) as Record<string, unknown>;
    const x = Number(o.x_mm ?? o.x), y = Number(o.y_mm ?? o.y), d = Number(o.diameter_mm ?? o.diameter);
    if (![x, y, d].every(Number.isFinite)) throw Error(`Hole ${i + 1} needs x_mm, y_mm and diameter_mm as numbers.`);
    return { x_mm: round(x - minX), y_mm: round(y - minY), diameter_mm: round(d) };
  });
  const thickness = Number(p.thickness_mm);
  const thickness_mm = Number.isFinite(thickness) && thickness > 0 ? clamp(thickness, 1, 20, 3) : 3;
  const params = { title, outline_mm: shifted, holes, thickness_mm };
  validateProfile({ title, outline: shifted, holes, thickness_mm });
  return params;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Badge seen face on: rounded rectangle with a lanyard hole near the top. */
export function badgeProfile({ badge_width_mm: w, badge_height_mm: h, thickness_mm }: BadgeParams): Profile {
  const r = 6, steps = 3, outline: Point[] = [];
  const corners: [number, number, number][] = [[w - r, r, -90], [w - r, h - r, 0], [r, h - r, 90], [r, r, 180]];
  for (const [cx, cy, start] of corners)
    for (let i = 0; i <= steps; i++) {
      const a = ((start + (90 * i) / steps) * Math.PI) / 180;
      outline.push([round(cx + r * Math.cos(a)), round(cy + r * Math.sin(a))]);
    }
  return validateProfile({
    title: "X26 lanyard badge", outline, thickness_mm,
    holes: [{ x_mm: round(w / 2), y_mm: round(h - 9), diameter_mm: 6 }],
  });
}

/**
 * Stand seen from the side (x toward the front, y up), extruded across its width.
 * The back is the badge leaning at the viewing angle; the phone sits in the slot at the front.
 */
export function standProfile(p: StandParams, backLength = badgeDefaults.badge_height_mm): Profile {
  const t = 5, lip = 12, slot = p.device_thickness_mm + 1;
  const a = (p.viewing_angle_deg * Math.PI) / 180;
  // The foot grows so the leaning back always lands at least 4 mm inside the rear edge.
  const depth = Math.max(75, 4 + t + slot + backLength * Math.cos(a) + t * Math.sin(a));
  const up: Point = [-Math.cos(a), Math.sin(a)], back: Point = [-Math.sin(a), -Math.cos(a)];
  const F: Point = [depth - t - slot, t];
  const G: Point = [F[0] + backLength * up[0], F[1] + backLength * up[1]];
  const H: Point = [G[0] + t * back[0], G[1] + t * back[1]];
  const outline: Point[] = [
    [0, 0], [depth, 0], [depth, t + lip], [depth - t, t + lip], [depth - t, t], F, G, H, [H[0], t], [0, t],
  ].map(([x, y]) => [round(x), round(y)] as Point);
  const holes = [{
    // Lanyard channel along the top of the back support.
    x_mm: round((G[0] + H[0]) / 2 - 7 * up[0]), y_mm: round((G[1] + H[1]) / 2 - 7 * up[1]), diameter_mm: 3,
  }];
  if (p.cable_channel) {
    // Charging-cable channel through the solid wedge under the back support.
    const wx = (H[0] + F[0]) / 2;
    holes.push({ x_mm: round(wx), y_mm: round(t + 6), diameter_mm: 6 });
  }
  return validateProfile({ title: "X26 lanyard phone stand", outline, holes, thickness_mm: p.stand_width_mm });
}

export const profileFor = (design: Design): Profile =>
  design.recipe === "lanyard_badge" ? badgeProfile(design.params)
  : design.recipe === "phone_stand" ? standProfile(design.params)
  : validateProfile({ title: design.params.title, outline: design.params.outline_mm, holes: design.params.holes, thickness_mm: design.params.thickness_mm });

/** Display name for a design, used on the page, in cards and in file names. */
export const designTitle = (design: Design) =>
  design.recipe === "lanyard_badge" ? "X26 lanyard badge"
  : design.recipe === "phone_stand" ? "X26 lanyard phone stand"
  : design.params.title;
