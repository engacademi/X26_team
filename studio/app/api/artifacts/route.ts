import { CommandError, recordArtifact, withBrowserSession } from "../_lib/store";

/** The Studio page uploads the binary STL it exported for the approved revision: POST ?revision=N with the bytes. */
export async function POST(request: Request) {
  return withBrowserSession(request, () => upload(request));
}

async function upload(request: Request) {
  const revision = Number(new URL(request.url).searchParams.get("revision"));
  if (!Number.isSafeInteger(revision) || revision < 1) return Response.json({ error: "A positive revision is required." }, { status: 400 });
  try {
    return Response.json(await recordArtifact(revision, new Uint8Array(await request.arrayBuffer())));
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: error instanceof CommandError ? error.status : 400 });
  }
}
