import test from "node:test";
import assert from "node:assert/strict";
import { validPush } from "../server/extras";
import { summary, moderate, line } from "../server/ai";
import { initial, play } from "../server/game";
test("Push endpoints restricted to known HTTPS services", () => {
  assert.ok(validPush("https://fcm.googleapis.com/fcm/send/example"));
  for (const url of [
    "http://localhost",
    "https://127.0.0.1",
    "https://fcm.googleapis.com.bad.org",
    "https://notify.windows.com:8080",
  ])
    assert.ok(!validPush(url));
});
test("Gemini decisions only use stored facts", async () => {
  const real = global.fetch;
  const d = play(initial(), 6);
  try {
    process.env.GEMINI_API_KEY = "test-only";
    let reply = "BLOCK";
    global.fetch = async () =>
      Response.json({
        candidates: [{ content: { parts: [{ text: reply }] } }],
      });
    assert.equal(await moderate("sample"), 422);
    reply = "[0,1,4]";
    const result = await summary(d.state);
    assert.ok(result.ai);
    assert.equal(result.highlights.length, 3);
    assert.match(result.highlights[0], /^6\/0/);
    reply = "[999,1,0]";
    assert.ok(!(await summary(d.state)).ai);
    reply = d.result + " Score now 6/0.";
    assert.equal(await line(d), reply);
  } finally {
    global.fetch = real;
  }
});
