import { validateProfile, type Point, type Profile } from "./profile";

export type BadgeParams = { badge_width_mm: number; badge_height_mm: number; thickness_mm: number };
export type StandParams = {
  device_thickness_mm: number;
  viewing_angle_deg: number;
  stand_width_mm: number;
  cable_channel: boolean;
};
export type Design =
  | { recipe: "lanyard_badge"; params: BadgeParams }
  | { recipe: "phone_stand"; params: StandParams };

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
  throw Error(`Unknown recipe "${design.recipe}". Use lanyard_badge or phone_stand.`);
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
  design.recipe === "lanyard_badge" ? badgeProfile(design.params) : standProfile(design.params);
