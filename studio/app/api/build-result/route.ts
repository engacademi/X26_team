import { recordBuild, type Build } from "../_lib/store";

/** The Studio page reports each finished (or failed) build here. */
export async function POST(request: Request) {
  let build: Build;
  try { build = await request.json(); } catch { return Response.json({ error: "Send JSON." }, { status: 400 }); }
  if (!Number.isInteger(build.revision)) return Response.json({ error: "revision is required." }, { status: 400 });
  try { recordBuild(build); } catch (error) { return Response.json({ error: (error as Error).message }, { status: 400 }); }
  return Response.json({ ok: true });
}
