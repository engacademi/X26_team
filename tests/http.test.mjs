import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { commands, events, session } from "../lib/fik/http.mjs";

test("loopback browser bootstrap, credential checks, structured errors and resumable SSE", async () => {
  const key = randomBytes(24).toString("hex");
  process.env.FIK_DEV_TOKEN = key;
  const host = "127.0.0.1:3000",
    base = "http://" + host + "/api/";
  const snap = await session(
    new Request(base + "session", { headers: { host } }),
  );
  assert.equal(snap.status, 200);
  const cookie = snap.headers.get("set-cookie").split(";")[0];
  const body = JSON.stringify({
    type: "design_object",
    args: { brief: "Studio test" },
  });
  const post = (headers, text = body) =>
    commands(
      new Request(base + "commands", {
        method: "POST",
        headers: { host, "content-type": "application/json", ...headers },
        body: text,
      }),
    );
  assert.equal((await post({})).status, 401);
  assert.equal(
    (await post({ cookie, origin: "https://example.invalid" })).status,
    401,
  );
  assert.equal(
    (await post({ cookie, "content-type": "text/plain" })).status,
    415,
  );
  assert.equal((await post({ cookie }, "{")).status, 400);
  assert.equal((await post({ cookie, origin: "http://" + host })).status, 202);
  const res = await post(
    { authorization: "Bearer " + key },
    JSON.stringify({
      type: "revise_design",
      args: { revision: 1, viewing_angle_deg: 70 },
    }),
  );
  assert.equal((await res.json()).revision, 2);
  const stream = await events(
    new Request(base + "events?since=0", {
      headers: { host, cookie, "Last-Event-ID": "1" },
    }),
  );
  const reader = stream.body.getReader();
  const decode = (b) => new TextDecoder().decode(b.value);
  assert.match(decode(await reader.read()), /retry/);
  const event = decode(await reader.read());
  assert.match(event, /id: 2/);
  assert.match(event, /design.revised/);
  await reader.cancel();
  const stale = await events(
    new Request(base + "events?since=999", { headers: { host, cookie } }),
  );
  const reset = stale.body.getReader();
  await reset.read();
  assert.match(decode(await reset.read()), /event: reset/);
  await reset.cancel();
});
