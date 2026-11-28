import { describe, expect, it } from "vitest";
import { normalize, profileFor } from "./recipes";
import { expectedVolume } from "./profile";

const custom = (params: Record<string, unknown>) => normalize({ recipe: "custom_part", params });

// Outlines in the shape an agent tends to write: millimetres, lower-left origin, curves as short segments.
const keychain = {
  title: "X26 keychain tag",
  outline_mm: [[0, 0], [40, 0], [50, 10], [50, 20], [40, 30], [0, 30]],
  holes: [{ x_mm: 42, y_mm: 15, diameter_mm: 5 }],
  thickness_mm: 3,
};
const hexagon = Array.from({ length: 6 }, (_, i) => {
  const a = (Math.PI / 3) * i;
  return [45 + 45 * Math.cos(a), 45 + 45 * Math.sin(a)];
});
const lBracket = {
  title: "L bracket",
  outline_mm: [[0, 0], [60, 0], [60, 15], [15, 15], [15, 60], [0, 60]],
  holes: [{ x_mm: 45, y_mm: 7.5, diameter_mm: 5 }, { x_mm: 7.5, y_mm: 45, diameter_mm: 5 }],
  thickness_mm: 4,
};
const pick = {
  title: "Guitar pick",
  outline_mm: [[15, 0], [22, 6], [28, 16], [30, 24], [26, 30], [15, 32], [4, 30], [0, 24], [2, 16], [8, 6]],
  holes: [],
};

describe("custom flat parts", () => {
  it("accepts a keychain tag with a ring hole", () => {
    const d = custom(keychain);
    expect(d.recipe).toBe("custom_part");
    expect(expectedVolume(profileFor(d))).toBeCloseTo((50 * 30 - 2 * 50 - Math.PI * 6.25) * 3, 0);
  });

  it("accepts a hexagon coaster and moves it to the origin", () => {
    const d = custom({ title: "Hex coaster", outline_mm: hexagon, holes: [], thickness_mm: 4 });
    if (d.recipe !== "custom_part") throw Error("wrong recipe");
    expect(Math.min(...d.params.outline_mm.map(p => p[0]))).toBe(0);
    expect(Math.min(...d.params.outline_mm.map(p => p[1]))).toBe(0);
  });

  it("accepts an L bracket with two mounting holes", () => {
    const d = custom(lBracket);
    if (d.recipe !== "custom_part") throw Error("wrong recipe");
    expect(d.params.holes).toHaveLength(2);
    expect(d.params.thickness_mm).toBe(4);
  });

  it("accepts a guitar pick and defaults the thickness to 3 mm", () => {
    const d = custom(pick);
    if (d.recipe !== "custom_part") throw Error("wrong recipe");
    expect(d.params.thickness_mm).toBe(3);
  });

  it("drops a repeated closing point", () => {
    const d = custom({ ...keychain, outline_mm: [...keychain.outline_mm, [0, 0]] });
    if (d.recipe !== "custom_part") throw Error("wrong recipe");
    expect(d.params.outline_mm).toHaveLength(6);
  });

  it("accepts {x, y} points and string numbers", () => {
    const d = custom({ title: "Square", outline_mm: [{ x: "0", y: "0" }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }] });
    expect(d.recipe).toBe("custom_part");
  });

  it("rejects a self-crossing star with the crossing edges named", () => {
    const star = [0, 2, 4, 1, 3].map(i => {
      const a = (Math.PI * 2 * i) / 5 + Math.PI / 2;
      return [40 + 40 * Math.cos(a), 40 + 40 * Math.sin(a)];
    });
    expect(() => custom({ title: "Star", outline_mm: star })).toThrow(/crosses itself: edge \d+ crosses edge \d+/);
  });

  it("rejects a hole through the edge with a fix the agent can make", () => {
    expect(() => custom({ ...keychain, holes: [{ x_mm: 48, y_mm: 15, diameter_mm: 6 }] }))
      .toThrow(/^Hole 1 is \d+\.\d mm from the edge; move it inward or make it smaller\.$/);
  });

  it("rejects a part bigger than the print bed", () => {
    expect(() => custom({ title: "Huge", outline_mm: [[0, 0], [400, 0], [400, 50], [0, 50]] })).toThrow(/keep it within 250/);
  });

  it("rejects an outline that touches a nonadjacent edge without crossing it", () => {
    expect(() => custom({ outline_mm: [[0, 0], [20, 0], [20, 15], [10, 0], [0, 15]] }))
      .toThrow(/crosses itself/);
  });

  it("rejects a missing outline", () => {
    expect(() => custom({ title: "Nothing" })).toThrow(/outline_mm/);
  });
});
