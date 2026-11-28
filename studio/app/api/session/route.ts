import { connection } from "next/server";
import { snapshot, withBrowserSession } from "../_lib/store";

export async function GET(request: Request) {
  await connection(); // the session changes per request; never prerender it
  return withBrowserSession(request, () => Response.json(snapshot(), { headers: { "cache-control": "no-store" } }));
}
