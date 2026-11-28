import { describe, expect, it } from "vitest";
import { inside } from "./profile";
import { COLORS, normalize, normalizeDecor, parseColor, placeText, profileFor, type Design } from "./recipes";

describe("colours", () => {
  it("reads names, presets and hex codes", () => {
    expect(parseColor("Red")).toBe(COLORS.red);
    expect(parseColor(" terminal  RED ")).toBe("#E5243B");
    expect(parseColor("terminal black")).toBe("#0B0B0D");
    expect(parseColor("the vision blue")).toBe("#3D5EEB");
    expect(parseColor("#e5243b")).toBe("#E5243B");
    expect(parseColor("fff")).toBe("#FFFFFF");
    expect(() => parseColor("sparkly")).toThrow(/not a colour/);
  });
});

describe("text and colour on a design", () => {
  it("limits text and defaults TERMINAL lettering to the Terminal colours", () => {
    expect(normalizeDecor({ text: "  TERMINAL   X26 " })).toEqual({ text: "TERMINAL X26", body_color: "#0B0B0D", text_color: "#E5243B" });
    expect(normalizeDecor({ text: "TERMINAL X26", text_color: "white" }).text_color).toBe(COLORS.white);
    expect(normalizeDecor({ text: "HELLO" })).toEqual({ text: "HELLO" });
    expect(normalizeDecor({ text: "none", body_color: "blue" })).toEqual({ body_color: COLORS.blue });
    expect(() => normalizeDecor({ text: "X".repeat(25) })).toThrow(/24 or fewer/);
  });

  it("keeps text and colours through normalize, so revisions carry them", () => {
    const first = normalize({ recipe: "phone_stand", params: { text: "TERMINAL X26" } });
    const revised = normalize({ recipe: "phone_stand", params: { ...first.params, viewing_angle_deg: 70, body_color: "white" } });
    expect(revised.params).toMatchObject({ text: "TERMINAL X26", viewing_angle_deg: 70, body_color: COLORS.white, text_color: "#E5243B" });
  });

  it("refuses text that cannot fit", () => {
    const tiny = { recipe: "custom_part", params: { outline_mm: [[0, 0], [12, 0], [12, 8], [0, 8]], text: "TERMINAL X26 HACKATHON" } };
    expect(() => normalize(tiny)).toThrow(/does not fit/);
  });

  for (const design of [
    normalize({ recipe: "lanyard_badge", params: {} }),
    normalize({ recipe: "phone_stand", params: {} }),
    normalize({ recipe: "phone_stand", params: { viewing_angle_deg: 75, device_thickness_mm: 16 } }),
    normalize({ recipe: "custom_part", params: { outline_mm: [[0, 0], [40, 0], [50, 10], [50, 20], [40, 30], [0, 30]], holes: [{ x_mm: 42, y_mm: 15, diameter_mm: 5 }] } }),
  ] as Design[]) {
    it(`places TERMINAL X26 inside the ${design.recipe} and clear of holes`, () => {
      const plan = profileFor(design);
      const spot = placeText(plan, "TERMINAL X26");
      expect(spot.height).toBeGreaterThanOrEqual(3);
      const [w, h] = spot.box, [cx, cy] = spot.center;
      for (const corner of [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]] as [number, number][])
        expect(inside(corner, plan.outline)).toBe(true);
      for (const hole of plan.holes) {
        const dx = Math.max(cx - w / 2 - hole.x_mm, 0, hole.x_mm - cx - w / 2), dy = Math.max(cy - h / 2 - hole.y_mm, 0, hole.y_mm - cy - h / 2);
        expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(hole.diameter_mm / 2);
      }
    });
  }
});
