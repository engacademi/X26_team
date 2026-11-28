import { connection } from "next/server";
import { session, type FikEvent } from "../_lib/store";

/** Server-sent events for the Studio page. */
export async function GET(request: Request) {
  await connection(); // a live stream per request; never prerender it
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (event: FikEvent) => {
        try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)); } catch { cleanup(); }
      };
      const firstSubscriber = session.subscribers.size === 0;
      session.subscribers.add(send);
      session.lastSeen = Date.now();
      const ping = setInterval(() => {
        try { controller.enqueue(encoder.encode(": ping\n\n")); } catch { cleanup(); }
      }, 15000);
      cleanup = () => { clearInterval(ping); session.subscribers.delete(send); session.lastSeen = Date.now(); };
      request.signal.addEventListener("abort", () => { cleanup(); try { controller.close(); } catch {} });
      controller.enqueue(encoder.encode(": connected\n\n"));
      // A design requested while no page was listening gets built as soon as one connects.
      if (session.design && session.stage === "designing" && (firstSubscriber || session.deliveredRevision < session.revision)) {
        session.deliveredRevision = session.revision;
        send({ type: "design.requested", revision: session.revision, design: session.design });
      }
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", connection: "keep-alive" },
  });
}
