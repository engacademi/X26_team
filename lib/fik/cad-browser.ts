import {
  exportStl,
  playProfile,
  showAgentCursor,
  waitForSolid,
  type SolidApi,
} from "../../studio/lib/playback";
import { standProfile } from "../../studio/lib/recipes";

type Params = {
  device_thickness_mm: number;
  viewing_angle_deg: number;
  stand_width_mm: number;
  cable_slot: boolean;
};
export { waitForSolid };

export async function buildCad(
  frame: HTMLIFrameElement,
  engine: SolidApi,
  p: Params,
  revision: number,
  step: (caption: string) => void,
  exportFile: boolean,
) {
  const profile = standProfile({ ...p, cable_channel: p.cable_slot });
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reducedMotion) await showAgentCursor(engine);
  const built = await playProfile(
    engine,
    profile,
    step,
    { pauseMs: reducedMotion ? 0 : 500 },
  );
  if (!exportFile) return;
  step("Measuring the exported STL");
  const blob = await exportStl(frame, engine, "fik-stand-r" + revision);
  const stlBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("Could not read the STL."));
    reader.readAsDataURL(blob);
  });
  return { stlBase64, volumeMm3: built.volume_mm3 };
}
