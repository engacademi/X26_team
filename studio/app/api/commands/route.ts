import { CommandError, handle, inSession, pairedSession } from "../_lib/store";

/** Tool calls from the VoiceOS integration: { type, args }. */
export async function POST(request: Request) {
  const token = process.env.FIK_DEV_TOKEN;
  if (!token) return Response.json({ error: "Configure FIK_DEV_TOKEN to enable VoiceOS commands." }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${token}`)
    return Response.json({ error: "Missing or wrong Fik dev token." }, { status: 401 });
  let body: { type?: unknown; args?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: "Send JSON: { type, args }." }, { status: 400 }); }
  if (!body || typeof body.type !== "string") return Response.json({ error: "Send JSON: { type, args }." }, { status: 400 });
  try {
    const args = body.args && typeof body.args === "object" ? (body.args as Record<string, unknown>) : {};
    const type = body.type;
    const result = await inSession(pairedSession(request), () => handle(type, args, "voiceos"));
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const status = error instanceof CommandError ? error.status : 500;
    return Response.json({ error: (error as Error).message }, { status });
  }
}
