import { describe, expect, it } from "vitest";
import { inside } from "./profile";
import { colorLabel, colorScheme, colorWords, COLORS, normalize, normalizeDecor, parseColor, placeText, profileFor, shapeKey, type Design } from "./recipes";
import { styleArgs } from "./style-words";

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

  it("engraves on request, and engraved letters take the body colour", () => {
    expect(normalizeDecor({ text: "HI", text_style: "engrave", text_color: "red" })).toEqual({ text: "HI", text_style: "engraved" });
    expect(normalizeDecor({ text: "TERMINAL X26", text_style: "engraved" })).toEqual({ text: "TERMINAL X26", text_style: "engraved", body_color: "#0B0B0D" });
    expect(normalizeDecor({ text: "HI", text_style: "raised" })).toEqual({ text: "HI" });
    expect(() => normalizeDecor({ text: "HI", text_style: "glowing" })).toThrow(/raised or engraved/);
  });

  it("names colours for the card and the order, and ignores colour when comparing shapes", () => {
    const terminal = normalize({ recipe: "lanyard_badge", params: { text: "TERMINAL X26" } });
    expect(colorLabel("#E5243B")).toBe("terminal red");
    expect(colorLabel("#123456")).toBe("#123456");
    expect(colorWords(terminal)).toBe("terminal black body, terminal red lettering");
    const white = normalize({ recipe: "lanyard_badge", params: { ...terminal.params, body_color: "white" } });
    expect(shapeKey(white)).toBe(shapeKey(terminal));
    expect(shapeKey(normalize({ recipe: "lanyard_badge", params: { ...terminal.params, text: "X26" } }))).not.toBe(shapeKey(terminal));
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

describe("typed lettering and colour requests", () => {
  it("reads text, colours and their targets", () => {
    expect(styleArgs("Put TERMINAL X26 on it")).toEqual({ text: "TERMINAL X26" });
    expect(styleArgs("add TERMINAL X26")).toEqual({ text: "TERMINAL X26" });
    expect(styleArgs("Change the text to HELLO")).toEqual({ text: "HELLO" });
    expect(styleArgs("put RED TEAM on the badge")).toEqual({ text: "RED TEAM" });
    expect(styleArgs("make it black")).toEqual({ color: "black" });
    expect(styleArgs("change the colour to terminal red")).toEqual({ color: "terminal red" });
    expect(styleArgs("make the text red")).toEqual({ text_color: "red" });
    expect(styleArgs("change the text to red")).toEqual({ text_color: "red" });
    expect(styleArgs("colour the base black and the lettering red")).toEqual({ body_color: "black", text_color: "red" });
    expect(styleArgs("make it terminal black with terminal red text")).toEqual({ color: "terminal black", text_color: "terminal red" });
    expect(styleArgs("make the base #3d5eeb")).toEqual({ body_color: "#3d5eeb" });
    expect(styleArgs("engrave the text instead")).toEqual({ text_style: "engraved" });
    expect(styleArgs("remove the text")).toEqual({ text: "none" });
    expect(styleArgs("make the text 8 mm tall")).toEqual({ text_height_mm: 8 });
    expect(styleArgs("Turn it into a phone stand")).toEqual({});
    expect(styleArgs("Make an X26 keychain tag")).toEqual({});
  });
});

describe("x26 colours and colour pairs", () => {
  const terminal = { body_color: COLORS["terminal black"], text_color: COLORS["terminal red"] };
  it("reads brand schemes and pairs, darker colour on the body", () => {
    expect(colorScheme("x26 colours")).toEqual(terminal);
    expect(colorScheme("the X26 colors")).toEqual(terminal);
    expect(colorScheme("terminal colours")).toEqual(terminal);
    expect(colorScheme("red and black")).toEqual({ body_color: COLORS.black, text_color: COLORS.red });
    expect(colorScheme("black and red")).toEqual({ body_color: COLORS.black, text_color: COLORS.red });
    expect(colorScheme("white & navy")).toEqual({ body_color: COLORS.navy, text_color: COLORS.white });
    expect(colorScheme("red")).toBeNull();
    expect(() => colorScheme("red and sparkly")).toThrow(/not a colour/);
  });
  it("parses typed requests for them", () => {
    expect(styleArgs("change the colours to the x26 colours")).toEqual({ color: "x26 colours" });
    expect(styleArgs("make it terminal colours")).toEqual({ color: "x26 colours" });
    expect(styleArgs("change the colours to red and black")).toEqual({ color: "red and black" });
    expect(styleArgs("make it black with red text")).toEqual({ color: "black", text_color: "red" });
  });
  it("plans long text no wider than the real font draws it", () => {
    // "X26 HACKATHON" at 10 mm measures ~120 mm in SolidCraft's built-in font.
    const plan = profileFor(normalize({ recipe: "lanyard_badge" }));
    const spot = placeText(plan, "X26 HACKATHON");
    const along = Math.max(...spot.box);
    expect(along - 3).toBeGreaterThanOrEqual(13 * 0.92 * spot.height);
  });
});

