import { test } from "node:test";
import assert from "node:assert/strict";
import { artifact, buildResult, commands, events, session } from "../lib/fik/http.mjs";
import { standMesh, stlBytes } from "../public/rehearsal/mesh.mjs";

test("hosted visitors cannot read or change each other's designs, events or STLs", async () => {
  process.env.FIK_HOSTED = "1";
  const base = "https://studio.example/api/";
  const request = (path, cookie, body, headers = {}) => new Request(base + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, "content-type": "application/json", ...headers },
    body: body && JSON.stringify(body),
  });
  const enter = async () => {
    const res = await session(request("session", ""));
    assert.equal(res.status, 200);
    const cookie = res.headers.get("set-cookie");
    assert.match(cookie, /Secure; HttpOnly; SameSite=Strict; Path=\//);
    return cookie.split(";")[0];
  };
  const a = await enter();
  const b = await enter();
  assert.notEqual(a, b);
  const command = (cookie, type, args) => commands(request("commands", cookie, { type, args }));
  const design = await (await command(a, "design_object", { brief: "A private stand" })).json();
  assert.equal(design.revision, 1);
  const completed = await buildResult(request("build-result", a, {
    revision: 1, stlBase64: Buffer.from(stlBytes(standMesh(design.parameters))).toString("base64"),
  }));
  assert.equal(completed.status, 200);
  assert.equal((await command(b, "approve_design", { revision: 1 })).status, 409);
  const approved = await (await command(a, "approve_design", { revision: 1 })).json();
  const key = approved.artifact.url.split("/").at(-1);
  const download = (cookie) => artifact(request("artifacts/" + key, cookie), { params: { key } });
  assert.equal((await download(a)).status, 200);
  assert.equal((await download(b)).status, 404);
  assert.equal((await download("")).status, 401);
  assert.equal((await (await session(request("session", b))).json()).seq, 0);
  const feed = await events(request("events?since=99", b));
  const reader = feed.body.getReader();
  await reader.read();
  const reset = new TextDecoder().decode((await reader.read()).value);
  assert.match(reset, /"revision":0/);
  await reader.cancel();
  assert.equal((await session(request("session", a, undefined, { "sec-fetch-site": "cross-site" }))).status, 403);
});
