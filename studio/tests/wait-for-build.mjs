import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// VoiceOS returns control after its turn deadline. The same CAD job continues in Studio.
export async function waitForBuild(base, command) {
  if (command.status === "built") return command;
  assert.equal(command.status, "still_building", JSON.stringify(command));
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    const response = await fetch(`${base}/api/session`);
    assert.ok(response.ok, `Session returned HTTP ${response.status}`);
    const session = await response.json();
    assert.equal(session.revision, command.revision, "Another design superseded the test revision");
    if (session.build?.revision === command.revision) {
      assert.ok(!session.build.error, session.build.error);
      return session.build;
    }
    await delay(250);
  }
  throw Error(`CAD did not finish revision ${command.revision} after the tool returned`);
}
