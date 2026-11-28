// One flat profile: a closed polygon with circular through holes, extruded.
// Geometry checks follow EngAcademi Leaf's ea.leaf.cad-profile.v1 rules.
export type Point = [number, number];
export type Hole = { x_mm: number; y_mm: number; diameter_mm: number };
export type Profile = {
  title: string;
  outline: Point[];
  holes: Hole[];
  thickness_mm: number;
};

const cross = (a: Point, b: Point, c: Point) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

export const area = (points: Point[]) =>
  Math.abs(points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0)) / 2;

function intersects(a: Point, b: Point, c: Point, d: Point) {
  return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
}

export function inside(p: Point, outline: Point[]) {
  let contains = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[i], b = outline[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) &&
        p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) contains = !contains;
  }
  return contains;
}

function edgeDistance(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Throws with a speakable reason when the profile cannot be built. */
export function validateProfile(plan: Profile): Profile {
  const { outline, holes, thickness_mm } = plan;
  if (outline.length < 3 || outline.length > 32) throw Error("The outline needs 3 to 32 corners.");
  if (!(thickness_mm >= 0.5 && thickness_mm <= 500)) throw Error("Thickness must be 0.5 to 500 mm.");
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    if (!a.every(Number.isFinite)) throw Error("The outline has an invalid point.");
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.1) throw Error("The outline has a very short edge.");
    for (let j = i + 2; j < outline.length; j++) {
      if (i === 0 && j === outline.length - 1) continue;
      if (intersects(a, b, outline[j], outline[(j + 1) % outline.length]))
        throw Error("The outline crosses itself.");
    }
  }
  if (area(outline) < 1) throw Error("The outline has no usable area.");
  for (const hole of holes) {
    const center: Point = [hole.x_mm, hole.y_mm], r = hole.diameter_mm / 2;
    if (!(hole.diameter_mm >= 0.5)) throw Error("A hole is too small to print.");
    if (!inside(center, outline) ||
        outline.some((p, i) => edgeDistance(center, p, outline[(i + 1) % outline.length]) < r + 0.25))
      throw Error("A hole breaks through the edge of the part.");
  }
  for (let i = 0; i < holes.length; i++) for (let j = i + 1; j < holes.length; j++) {
    const a = holes[i], b = holes[j];
    if (Math.hypot(a.x_mm - b.x_mm, a.y_mm - b.y_mm) < (a.diameter_mm + b.diameter_mm) / 2 + 0.25)
      throw Error("Two holes overlap.");
  }
  return plan;
}

export const expectedVolume = (plan: Profile) =>
  (area(plan.outline) - plan.holes.reduce((s, h) => s + Math.PI * (h.diameter_mm / 2) ** 2, 0)) *
  plan.thickness_mm;
