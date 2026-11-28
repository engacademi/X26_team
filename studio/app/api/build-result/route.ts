import { CommandError, recordBuild, withBrowserSession, type Build } from "../_lib/store";

/** The Studio page reports each finished (or failed) build here. */
export async function POST(request: Request) {
  return withBrowserSession(request, () => report(request));
}

async function report(request: Request) {
  let build: Build;
  try { build = await request.json(); } catch { return Response.json({ error: "Send JSON." }, { status: 400 }); }
  if (!build || !Number.isSafeInteger(build.revision) || build.revision < 1)
    return Response.json({ error: "A positive revision is required." }, { status: 400 });
  if (!build.error && !(typeof build.volume_mm3 === "number" && Number.isFinite(build.volume_mm3) && build.volume_mm3 > 0))
    return Response.json({ error: "A finished build needs a positive measured volume." }, { status: 400 });
  try { recordBuild(build); } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: error instanceof CommandError ? error.status : 400 });
  }
  return Response.json({ ok: true });
}
