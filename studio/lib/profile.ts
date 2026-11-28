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
  const sideC = cross(a, b, c), sideD = cross(a, b, d);
  const sideA = cross(c, d, a), sideB = cross(c, d, b);
  if (sideC * sideD < 0 && sideA * sideB < 0) return true;
  // A nonadjacent vertex on an edge also makes an invalid CAD wire.
  const onEdge = (side: number, p: Point, start: Point, end: Point) =>
    Math.abs(side) < 1e-8 &&
    p[0] >= Math.min(start[0], end[0]) && p[0] <= Math.max(start[0], end[0]) &&
    p[1] >= Math.min(start[1], end[1]) && p[1] <= Math.max(start[1], end[1]);
  return onEdge(sideC, c, a, b) || onEdge(sideD, d, a, b) ||
    onEdge(sideA, a, c, d) || onEdge(sideB, b, c, d);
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
  if (outline.length < 3 || outline.length > 32)
    throw Error(`The outline has ${outline.length} points; use 3 to 32 points.`);
  if (!(thickness_mm >= 0.5 && thickness_mm <= 500)) throw Error("Thickness must be between 0.5 and 500 mm.");
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    if (!a.every(Number.isFinite)) throw Error(`Outline point ${i + 1} is not a pair of numbers.`);
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.1)
      throw Error(`Outline points ${i + 1} and ${(i + 1) % outline.length + 1} are almost the same point; remove one.`);
    for (let j = i + 2; j < outline.length; j++) {
      if (i === 0 && j === outline.length - 1) continue;
      if (intersects(a, b, outline[j], outline[(j + 1) % outline.length]))
        throw Error(`The outline crosses itself: edge ${i + 1} crosses edge ${j + 1}. List the points in order around the shape.`);
    }
  }
  if (area(outline) < 1) throw Error("The outline encloses no area; check the points.");
  holes.forEach((hole, i) => {
    const center: Point = [hole.x_mm, hole.y_mm], r = hole.diameter_mm / 2;
    if (!(hole.diameter_mm >= 0.5)) throw Error(`Hole ${i + 1} is smaller than 0.5 mm; make it larger or remove it.`);
    if (!inside(center, outline)) throw Error(`Hole ${i + 1} is outside the outline; move it inside the part.`);
    const gap = Math.min(...outline.map((p, k) => edgeDistance(center, p, outline[(k + 1) % outline.length]))) - r;
    if (gap < 0.25)
      throw Error(`Hole ${i + 1} is ${Math.max(0, gap).toFixed(1)} mm from the edge; move it inward or make it smaller.`);
  });
  for (let i = 0; i < holes.length; i++) for (let j = i + 1; j < holes.length; j++) {
    const a = holes[i], b = holes[j];
    if (Math.hypot(a.x_mm - b.x_mm, a.y_mm - b.y_mm) < (a.diameter_mm + b.diameter_mm) / 2 + 0.25)
      throw Error(`Holes ${i + 1} and ${j + 1} overlap; move them apart or make them smaller.`);
  }
  return plan;
}

export const expectedVolume = (plan: Profile) =>
  (area(plan.outline) - plan.holes.reduce((s, h) => s + Math.PI * (h.diameter_mm / 2) ** 2, 0)) *
  plan.thickness_mm;
