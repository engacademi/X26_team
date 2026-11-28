import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { studio as localStudio } from "./studio.mjs";
import { visitorSession } from "./visitor.mjs";
import { check, only, Problem } from "./validation.mjs";

const hosts = new Set(["127.0.0.1", "localhost", "[::1]"]);
function equal(a, b) {
  const hash = (x) => createHash("sha256").update(x).digest();
  return timingSafeEqual(hash(a), hash(b));
}
function browserSession(req) {
  const host = req.headers.get("host");
  if (!host || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host))
    return false;
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== host) return false;
    } catch {
      return false;
    }
  }
  return (
    hosts.has(new URL(req.url).hostname) &&
    !["cross-site", "same-site"].includes(req.headers.get("sec-fetch-site"))
  );
}
function cookieValue(key) {
  return createHmac("sha256", key).update("fik-local-browser-v1").digest("hex");
}
function authorize(req, bootstrap = false) {
  const key = process.env.FIK_DEV_TOKEN;
  check(key, "Run npm start or npm run dev to configure the demo key.", 503);
  if (equal(req.headers.get("authorization") ?? "", "Bearer " + key)) return;
  check(
    browserSession(req),
    "Local demo access or a valid bearer token is required.",
    401,
  );
  if (bootstrap) return;
  const cookie = /(?:^|;\s*)fik_session=([a-f0-9]+)(?:;|$)/.exec(
    req.headers.get("cookie") ?? "",
  );
  check(
    cookie && equal(cookie[1], cookieValue(key)),
    "Open the local session before using the studio.",
    401,
  );
}
const json = (body, status = 200, headers = {}) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
function guarded(fn, bootstrap = false) {
  return async (req, ctx) => {
    try {
      let access;
      if (process.env.FIK_HOSTED === "1") {
        access = visitorSession(req, bootstrap);
      } else {
        authorize(req, bootstrap);
        access = { studio: localStudio };
        if (bootstrap && browserSession(req))
          access.cookie = "fik_session=" + cookieValue(process.env.FIK_DEV_TOKEN) + "; Path=/; HttpOnly; SameSite=Strict";
      }
      const response = await fn(req, ctx, access.studio);
      if (access.cookie) response.headers.set("Set-Cookie", access.cookie);
      return response;
    } catch (error) {
      if (error instanceof Problem)
        return json({ error: error.message }, error.status);
      console.error("Fik request failed", error.name);
      return json({ error: "Studio request failed." }, 500);
    }
  };
}
async function read(req, limit) {
  check(
    req.headers.get("content-type")?.split(";")[0] === "application/json",
    "Send application/json.",
    415,
  );
  check(
    Number(req.headers.get("content-length") ?? 0) <= limit,
    "Payload too large.",
    413,
  );
  const reader = req.body?.getReader();
  check(reader, "Missing JSON body.");
  let length = 0;
  const chunks = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      throw new Problem(413, "Payload too large.");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Problem(400, "Invalid JSON.");
  }
}
export const session = guarded(
  (_req, _ctx, studio) => json(studio.snapshot()),
  true,
);
export const commands = guarded(async (req, _ctx, studio) => {
  const input = await read(req, 16384);
  only(input, ["type", "args"]);
  let state = studio.command(input.type, input.args);
  if (["design_object", "revise_design"].includes(input.type)) {
    if (process.env.FIK_HOSTED === "1") {
      studio.files.clear();
      studio.pendingFile = undefined;
    }
    const wait = /^wait=(\d+)$/.exec(req.headers.get("prefer") ?? "");
    if (wait) {
      await studio.waitForBuild(
        state.revision,
        Math.min(Number(wait[1]), 20) * 1000,
        req.signal,
      );
      studio.current(state.revision);
      state = studio.snapshot();
    }
    if (state.stage === "building") return json(state, 202);
  }
  return json(state);
});
export const buildResult = guarded(async (req, _ctx, studio) =>
  json(studio.report(await read(req, 6_010_000))),
);
export const artifact = guarded(async (_req, ctx, studio) => {
  const { key } = await ctx.params;
  const file = studio.files.get(key);
  check(file, "Artifact is unavailable.", 404);
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": "model/stl",
      "Content-Disposition": 'attachment; filename="' + file.filename + '"',
      "Content-Length": String(file.bytes.length),
      "Cache-Control": "no-store",
    },
  });
});
export const events = guarded((req, _ctx, studio) => {
  const cursor =
    req.headers.get("last-event-id") ??
    new URL(req.url).searchParams.get("since");
  check(cursor === null || /^\d+$/.test(cursor), "Invalid event cursor.");
  const after = cursor === null ? studio.seq : Number(cursor);
  const enc = new TextEncoder();
  let cleanup;
  const stream = new ReadableStream({
    start(controller) {
      const write = (s) => controller.enqueue(enc.encode(s));
      const send = (e) =>
        write("id: " + e.seq + "\ndata: " + JSON.stringify(e) + "\n\n");
      const close = () => {
        cleanup();
        try {
          controller.close();
        } catch {}
      };
      const heartbeat = setInterval(() => write(": heartbeat\n\n"), 15000);
      cleanup = () => {
        clearInterval(heartbeat);
        studio.bus.off("event", send);
        req.signal.removeEventListener("abort", close);
      };
      write("retry: 1000\n\n");
      if (after < (studio.events[0]?.seq ?? 1) - 1 || after > studio.seq)
        write(
          "id: " +
            studio.seq +
            "\nevent: reset\ndata: " +
            JSON.stringify(studio.snapshot()) +
            "\n\n",
        );
      else for (const e of studio.events) if (e.seq > after) send(e);
      studio.bus.on("event", send);
      req.signal.addEventListener("abort", close, { once: true });
      if (req.signal.aborted) close();
    },
    cancel() {
      cleanup?.();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      "Content-Encoding": "identity",
    },
  });
});
