import { randomBytes } from "node:crypto";
import { Studio } from "./studio.mjs";
import { check } from "./validation.mjs";

// All route bundles in the single Railway process must see the same sessions.
const visitors = (globalThis.__fikVisitors ??= new Map());
const idleLimit = 60 * 60 * 1000;
const cookieName = "__Host-fik_visitor";

export function visitorSession(req, bootstrap) {
  const site = req.headers.get("sec-fetch-site");
  check(!site || site === "same-origin" || site === "none", "Open Studio directly.", 403);
  const origin = req.headers.get("origin");
  // Behind Vercel the request Host belongs to Railway. The browser's fetch
  // metadata still identifies same-origin requests made from the public UI.
  if (origin && site !== "same-origin")
    check(origin === new URL(req.url).origin, "Cross-origin Studio request.", 403);

  const now = Date.now();
  for (const [id, visitor] of visitors) {
    if (now - visitor.lastAccess >= idleLimit && visitor.studio.bus.listenerCount("event") === 0) {
      visitors.delete(id);
    }
  }
  const id = /(?:^|;\s*)__Host-fik_visitor=([a-f0-9]{64})(?:;|$)/.exec(req.headers.get("cookie") ?? "")?.[1];
  const existing = visitors.get(id);
  if (existing) {
    existing.lastAccess = now;
    return { studio: existing.studio };
  }
  check(bootstrap, "Your session has expired. Reload Studio to start a new design.", 401);
  check(visitors.size < 128, "Studio is at capacity. Try again later.", 503);
  const newId = randomBytes(32).toString("hex");
  const studio = new Studio();
  visitors.set(newId, { studio, lastAccess: now });
  return { studio, cookie: cookieName + "=" + newId + "; Secure; HttpOnly; SameSite=Strict; Path=/" };
}
