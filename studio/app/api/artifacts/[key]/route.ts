import { artifactBytes } from "../../_lib/store";

/** Downloads the approved STL. The key is an unguessable per-export id. */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }) {
  const artifact = artifactBytes((await params).key);
  if (!artifact) return Response.json({ error: "That STL is no longer available." }, { status: 404 });
  return new Response(Buffer.from(artifact.data), { headers: {
    "content-type": "model/stl", "content-disposition": `attachment; filename="${artifact.filename}"`,
    "x-content-sha256": artifact.sha256, "cache-control": "no-store" } });
}
