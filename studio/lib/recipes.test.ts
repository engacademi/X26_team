import { describe, expect, it } from "vitest";
import { badgeDefaults, normalize, profileFor, standDefaults, standProfile } from "./recipes";
import { expectedVolume, inside } from "./profile";

describe("lanyard badge", () => {
  it("builds a valid rounded badge with a lanyard hole near the top", () => {
    const p = profileFor(normalize({ recipe: "lanyard_badge" }));
    expect(p.thickness_mm).toBe(3);
    expect(p.holes).toHaveLength(1);
    expect(p.holes[0].y_mm).toBeGreaterThan(badgeDefaults.badge_height_mm - 15);
    const xs = p.outline.map(q => q[0]), ys = p.outline.map(q => q[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(54, 1);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(86, 1);
    expect(expectedVolume(p)).toBeGreaterThan(0);
  });

  it("clamps spoken values to printable ranges", () => {
    const d = normalize({ recipe: "lanyard_badge", params: { badge_width_mm: 500, thickness_mm: 0.1 } });
    expect(d.params).toMatchObject({ badge_width_mm: 80, thickness_mm: 2 });
  });
});

describe("phone stand", () => {
  it.each([55, 60, 65, 70, 75])("is valid at %i degrees", angle => {
    for (const device of [6, 9, 16]) for (const cable_channel of [true, false]) {
      const p = standProfile({ ...standDefaults, viewing_angle_deg: angle, device_thickness_mm: device, cable_channel });
      expect(p.holes).toHaveLength(cable_channel ? 2 : 1);
      p.holes.forEach(h => expect(inside([h.x_mm, h.y_mm], p.outline)).toBe(true));
      expect(Math.min(...p.outline.map(q => q[0]))).toBeGreaterThanOrEqual(0);
    }
  });

  it("widens the slot with the phone thickness plus clearance", () => {
    const p = standProfile({ ...standDefaults, device_thickness_mm: 9 });
    expect(p.outline[4][0] - p.outline[5][0]).toBeCloseTo(10, 5);
    expect(p.thickness_mm).toBe(54);
  });

  it("rejects an unknown recipe with a speakable reason", () => {
    expect(() => normalize({ recipe: "rocket" })).toThrow(/Unknown recipe/);
  });
});
