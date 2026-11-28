import { connection } from "next/server";
import { snapshot } from "../_lib/store";

export async function GET() {
  await connection(); // the session changes per request; never prerender it
  return Response.json(snapshot(), { headers: { "cache-control": "no-store" } });
}
