import { styleArgs } from "@/lib/style-words";
import { CommandError, handle, say, session, withBrowserSession } from "../_lib/store";

type Args = Record<string, unknown>;
const keychain = {
  title: "X26 keychain tag", thickness_mm: 3,
  outline_mm: [[0, 0], [40, 0], [50, 10], [50, 20], [40, 30], [0, 30]],
  holes: [{ x_mm: 42, y_mm: 15, diameter_mm: 5 }],
};

/** Typed requests without an LLM: the demo's vocabulary maps to the same commands VoiceOS calls. */
function parse(text: string): { type: string; args: Args } | null {
  const t = text.toLowerCase();
  const angle = t.match(/(\d{2})\s*(°|deg|degree)/)?.[1];
  const mm = t.match(/(\d+(?:\.\d+)?)\s*(mm|millimet)/)?.[1];
  if (/\b(approve|looks good|ship it)\b/.test(t)) return { type: "approve_design", args: {} };
  if (/manufactur|quote|factory/.test(t)) return { type: "fabricate", args: { route: "manufacture" } };
  if (/\bprint\b/.test(t)) {
    const quantity = Number(t.match(/\b(\d{1,3})\b(?!\s*(?:mm|millimet|°|deg))/)?.[1]) || 1;
    const material = /petg/.test(t) ? "PETG" : /resin/.test(t) ? "Resin" : /\bpla\b/.test(t) ? "PLA" : undefined;
    return { type: "fabricate", args: { route: "3d_print", quantity, ...(material ? { material } : {}) } };
  }
  // Lettering and colour on the current design: "make the text red", "put TERMINAL X26 on the badge".
  const style = styleArgs(text), styled = Object.keys(style).length > 0, current = session.design?.recipe;
  const names = /stand/.test(t) ? "phone_stand" : /badge|lanyard/.test(t) ? "lanyard_badge" : /keychain|key tag/.test(t) ? "custom_part" : null;
  if (styled && current && (!names || names === current) && !angle && !(mm && !style.text_height_mm))
    return { type: "revise_design", args: { brief: text, ...style } };
  if (/stand/.test(t))
    return { type: "revise_design", args: { brief: text, recipe: "phone_stand", ...style, ...(mm ? { device_thickness_mm: Number(mm) } : {}), ...(angle ? { viewing_angle_deg: Number(angle) } : {}) } };
  if (angle && session.design?.recipe === "phone_stand") return { type: "revise_design", args: { brief: text, ...style, viewing_angle_deg: Number(angle) } };
  if (/keychain|key tag/.test(t)) return { type: "design_custom_part", args: { brief: text, ...keychain, ...style } };
  if (/badge|lanyard/.test(t)) return { type: "design_object", args: { brief: text, recipe: "lanyard_badge", ...style } };
  if (styled) return { type: "revise_design", args: { brief: text, ...style } };
  return null;
}

/** The Studio page's own input: typed text or a card button. Same-origin only. */
export async function POST(request: Request) {
  return withBrowserSession(request, () => chat(request));
}

async function chat(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return Response.json({ error: "Open Studio directly." }, { status: 403 });
  let body: { text?: unknown; type?: unknown; args?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: "Send JSON." }, { status: 400 }); }
  let command: { type: string; args: Args } | null = null;
  let via: "typed" | "button" = "button";
  if (typeof body.text === "string" && body.text.trim()) {
    via = "typed";
    command = parse(body.text.trim().slice(0, 500));
    if (!command) {
      say({ role: "user", text: body.text.trim().slice(0, 500), via });
      say({ role: "fik", text: "I can make an X26 lanyard badge, turn it into a phone stand, or a flat part like a keychain, and put lettering or colour on it (\"put TERMINAL X26 on it\", \"make the text red\"). For anything else, describe it to VoiceOS: hold Option + Control and speak." });
      return Response.json({ ok: true, understood: false });
    }
  } else if (typeof body.type === "string") {
    command = { type: body.type, args: body.args && typeof body.args === "object" ? (body.args as Args) : {} };
  }
  if (!command) return Response.json({ error: "Send { text } or { type, args }." }, { status: 400 });
  try {
    return Response.json({ ok: true, result: await handle(command.type, command.args, via) });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: error instanceof CommandError ? error.status : 500 });
  }
}
