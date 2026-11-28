import { inside, validateProfile, type Hole, type Point, type Profile } from "./profile";

/** Lettering and preview colours shared by every recipe; kept in params so revisions carry them. */
export type Decor = {
  text?: string; text_height_mm?: number; text_style?: "engraved"; body_color?: string; text_color?: string;
};

/** Named colours for voice. Terminal black and red are sampled from the Terminal logo. */
export const COLORS: Record<string, string> = {
  "terminal black": "#0B0B0D", "terminal red": "#E5243B", "vision blue": "#3D5EEB",
  black: "#111111", white: "#F4F4F2", red: "#D7263D", blue: "#2F6FEB", green: "#2EA043", yellow: "#F2C230",
  orange: "#F2853A", purple: "#8B4FD8", grey: "#8A8F98", gray: "#8A8F98",
  pink: "#E85D9A", navy: "#1B2A4A", silver: "#C0C4CC", gold: "#C9A227",
};
export const TEXT_MAX_CHARS = 24;
export const RAISE_MM = 1;
export const ENGRAVE_MM = 0.6;

/** "#E5243B" → "terminal red"; a colour without a name stays a hex code. */
export const colorLabel = (hex?: string) =>
  hex ? Object.entries(COLORS).find(([, v]) => v === hex)?.[0] ?? hex : undefined;

/** "Red", "terminal red", "#e5243b" or "e5243b" → "#E5243B". Throws a sentence the agent can act on. */
export function parseColor(value: unknown): string {
  const raw = String(value ?? "").trim().toLowerCase().replace(/^the\s+/, "").replace(/\s+/g, " ");
  if (COLORS[raw]) return COLORS[raw];
  const hex = raw.match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/)?.[1];
  if (hex) return `#${(hex.length === 3 ? [...hex].map(c => c + c).join("") : hex).toUpperCase()}`;
  throw Error(`"${String(value)}" is not a colour Vision knows. Use a name like black, white, red, blue, green, yellow, orange, purple, grey, terminal black, terminal red, or a hex code like #3D5EEB.`);
}

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/**
 * A two-part colour request for the whole design, or null for a single colour.
 * "x26 colours" or "terminal colours" → terminal black body, terminal red lettering.
 * "red and black" → the darker colour on the body, the other on the lettering, in either order.
 */
export function colorScheme(value: unknown): { body_color: string; text_color: string } | null {
  const raw = String(value ?? "").trim().toLowerCase().replace(/^the\s+/, "").replace(/\s+/g, " ");
  if (/^(x26|terminal|hackathon|x26 hackathon|terminal x26|brand)( (colou?rs?|colou?r scheme|scheme|style|theme|look))?$/.test(raw))
    return { body_color: COLORS["terminal black"], text_color: COLORS["terminal red"] };
  const pair = raw.split(/\s+(?:and|&|with|on)\s+|\s*\/\s*/);
  if (pair.length !== 2) return null;
  const [a, b] = pair.map(parseColor);
  return luminance(a) <= luminance(b) ? { body_color: a, text_color: b } : { body_color: b, text_color: a };
}

const blank = (v: unknown) => v === undefined || v === null || (typeof v === "string" && !v.trim());

/** Cleans text and colours. Terminal lettering defaults to the Terminal style: black body, red text. */
export function normalizeDecor(p: Record<string, unknown>): Decor {
  const decor: Decor = {};
  if (!blank(p.text) && !/^(none|remove|no text)$/i.test(String(p.text).trim())) {
    const text = String(p.text).trim().replace(/\s+/g, " ");
    if (text.length > TEXT_MAX_CHARS) throw Error(`The text is ${text.length} characters; keep it to ${TEXT_MAX_CHARS} or fewer.`);
    if (!/^[\x20-\x7E]+$/.test(text)) throw Error("Use plain letters, numbers and punctuation for the text.");
    decor.text = text;
    const h = Number(p.text_height_mm);
    if (!blank(p.text_height_mm) && Number.isFinite(h)) decor.text_height_mm = Math.min(20, Math.max(3, h));
    if (!blank(p.text_style)) {
      const style = String(p.text_style).trim().toLowerCase();
      if (/^(engrave|engraved|cut|debossed?|recessed|sunk(en)?)$/.test(style)) decor.text_style = "engraved";
      else if (!/^(raise|raised|embossed?|relief)$/.test(style))
        throw Error(`text_style "${String(p.text_style)}" is not raised or engraved.`);
    }
  }
  if (!blank(p.body_color)) decor.body_color = parseColor(p.body_color);
  // Engraved letters are cut into the body, so they show the body colour.
  if (!blank(p.text_color) && decor.text_style !== "engraved") decor.text_color = parseColor(p.text_color);
  if (decor.text && /terminal/i.test(decor.text)) {
    decor.body_color ??= COLORS["terminal black"];
    if (decor.text_style !== "engraved") decor.text_color ??= COLORS["terminal red"];
  }
  return decor;
}

export const decorOf = (design: Design): Decor => {
  const { text, text_height_mm, text_style, body_color, text_color } = design.params as Decor;
  return Object.fromEntries(Object.entries({ text, text_height_mm, text_style, body_color, text_color }).filter(([, v]) => v !== undefined));
};

/** Everything but the preview colours: two designs with the same key build the same geometry. */
export const shapeKey = (design: Design) => {
  const { body_color, text_color, ...rest } = design.params as Record<string, unknown>;
  void body_color; void text_color;
  return JSON.stringify([design.recipe, rest]);
};

/** "terminal black body, terminal red lettering", for chat lines, orders and quotes. */
export function colorWords(design: Design) {
  const { text, text_style, body_color, text_color } = decorOf(design);
  const parts = [body_color && `${colorLabel(body_color)} body`,
    text && text_style !== "engraved" && text_color && `${colorLabel(text_color)} lettering`].filter(Boolean);
  return parts.length ? parts.join(", ") : undefined;
}

export type TextPlacement = { at: Point; height: number; angle: number; center: Point; box: [number, number] };
// Glyph advance per mm of text height. Measured on the built-in font: "X26 HACKATHON" at 10 mm is ~120 mm wide.
// The build measures the real text and shrinks it to fit, so this only needs to be close.
const CHAR_W = 0.95;
export const TEXT_MARGIN_MM = 1.5;
const MARGIN = TEXT_MARGIN_MM;

function segmentsCross(a: Point, b: Point, c: Point, d: Point) {
  const cr = (p: Point, q: Point, r: Point) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return cr(a, b, c) * cr(a, b, d) < 0 && cr(c, d, a) * cr(c, d, b) < 0;
}

function boxFits(plan: Profile, [cx, cy]: Point, w: number, h: number) {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  const corners: Point[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  if (!corners.every(c => inside(c, plan.outline))) return false;
  if (plan.outline.some(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1)) return false;
  for (let i = 0; i < plan.outline.length; i++) {
    const a = plan.outline[i], b = plan.outline[(i + 1) % plan.outline.length];
    for (let k = 0; k < 4; k++) if (segmentsCross(a, b, corners[k], corners[(k + 1) % 4])) return false;
  }
  return plan.holes.every(hole => {
    const dx = Math.max(x0 - hole.x_mm, 0, hole.x_mm - x1), dy = Math.max(y0 - hole.y_mm, 0, hole.y_mm - y1);
    return Math.hypot(dx, dy) >= hole.diameter_mm / 2;
  });
}

function bestSpot(plan: Profile, w: number, h: number): Point | null {
  const xs = plan.outline.map(p => p[0]), ys = plan.outline.map(p => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const step = Math.max(0.5, Math.max(maxX - minX, maxY - minY) / 80);
  const mid: Point = [(minX + maxX) / 2, (minY + maxY) / 2];
  let best: Point | null = null, bestD = Infinity;
  for (let x = minX + w / 2; x <= maxX - w / 2 + 1e-9; x += step)
    for (let y = minY + h / 2; y <= maxY - h / 2 + 1e-9; y += step) {
      const d = Math.hypot(x - mid[0], (y - mid[1]) * 0.8);
      if (d < bestD && boxFits(plan, [x, y], w, h)) { best = [round(x), round(y)]; bestD = d; }
    }
  return best;
}

/**
 * Where lettering goes on the top face: the biggest text that fits inside the outline and clear of
 * holes, centred as near the middle as it can be. Horizontal unless upright text is much larger.
 */
export function placeText(plan: Profile, text: string, requested?: number): TextPlacement {
  const n = Math.max(1, text.length);
  const fit = (angle: number) => {
    for (let h = Math.min(requested ?? 12, 20); h >= 3; h -= 0.5) {
      const along = n * CHAR_W * h + 2 * MARGIN, across = h * 1.2 + 2 * MARGIN;
      const spot = angle === 0 ? bestSpot(plan, along, across) : bestSpot(plan, across, along);
      if (spot) return { h, spot, box: (angle === 0 ? [along, across] : [across, along]) as [number, number] };
    }
    return null;
  };
  const flat = fit(0), upright = fit(90);
  const pick = flat && (!upright || upright.h < flat.h * 1.5) ? { ...flat, angle: 0 } : upright ? { ...upright, angle: 90 } : null;
  if (!pick) throw Error(`"${text}" does not fit on this part; use shorter text or make the part bigger.`);
  // sketch.text anchors on the baseline, so drop the baseline below the centre by about half the cap height.
  const lift = 0.36 * pick.h, rad = (pick.angle * Math.PI) / 180;
  const at: Point = [round(pick.spot[0] + lift * Math.sin(rad)), round(pick.spot[1] - lift * Math.cos(rad))];
  return { at, height: pick.h, angle: pick.angle, center: pick.spot, box: pick.box };
}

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
  | { recipe: "lanyard_badge"; params: BadgeParams & Decor }
  | { recipe: "phone_stand"; params: StandParams & Decor }
  | { recipe: "custom_part"; params: CustomParams & Decor };

export const badgeDefaults: BadgeParams = { badge_width_mm: 54, badge_height_mm: 86, thickness_mm: 3 };
export const standDefaults: StandParams = {
  device_thickness_mm: 9, viewing_angle_deg: 65, stand_width_mm: 54, cable_channel: true,
};

const clamp = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** Fills defaults and clamps every value to its printable range. */
export function normalize(design: { recipe: string; params?: Record<string, unknown> }): Design {
  const base = normalizeShape(design);
  const decor = normalizeDecor(design.params ?? {});
  const result = { ...base, params: { ...base.params, ...decor } } as Design;
  if (decor.text) placeText(profileFor(result), decor.text, decor.text_height_mm);
  return result;
}

function normalizeShape(design: { recipe: string; params?: Record<string, unknown> }): Design {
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
