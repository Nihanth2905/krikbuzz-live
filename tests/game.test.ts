import test from "node:test";
import assert from "node:assert/strict";
import { play, initial, allowed, points } from "../server/game";
import { answer, line, moderate } from "../server/ai";
test("extras, strike, free hit, bowler, over and prediction lock", () => {
  let s = initial();
  for (const x of ["Wd", "Nb", "W", 1, 4, 0, 2]) s = play(s, x).state;
  assert.deepEqual(
    [
      s.runs,
      s.extras,
      s.wickets,
      s.legal,
      s.striker,
      s.bat[0].balls,
      s.bowl[0].runs,
    ],
    [9, 2, 0, 5, 1, 3, 9],
  );
  assert.ok(allowed(s, 1, 2));
  s = play(s, 1).state;
  assert.equal(s.rate, 10);
  assert.equal(s.striker, 1);
  assert.ok(allowed(s, 1, 2));
  const b = play(s, "Wd");
  assert.ok(!allowed(b.state, 1, 2));
  assert.equal(b.over, 2);
  assert.equal(b.legal, false);
  assert.equal(b.total, 1);
});
test("all out, chase and cycle rollover", () => {
  let s = initial();
  for (let i = 0; i < 10; i++) s = play(s, "W").state;
  assert.equal(s.wickets, 10);
  assert.ok(s.ended);
  s = play(s, "Wd").state;
  assert.equal(s.innings, 2);
  assert.ok(s.ended);
  s = play(s, 6).state;
  assert.equal(s.cycle, 2);
  assert.equal(s.runs, 6);
});
test("bucket thresholds and adjacency", () =>
  assert.deepEqual(
    [
      points("0-5", 5),
      points("6-10", 6),
      points("6-10", 10),
      points("11+", 11),
      points("0-5", 10),
      points("11+", 0),
    ],
    [10, 10, 10, 10, 3, 0],
  ));
test("unsupported queries refused, fabricated Gemini response discarded, fail closed moderation", async () => {
  const real = global.fetch;
  process.env.GEMINI_API_KEY = "test-only";
  try {
    global.fetch = async () =>
      Response.json({
        candidates: [{ content: { parts: [{ text: "999 runs" }] } }],
      });
    const d = play(initial(), 4);
    assert.match(await answer(d.state, "Score?"), /^4\/0/);
    assert.match(await answer(d.state, "Who will win?"), /only answer/);
    assert.equal(await line(d), null);
    global.fetch = async () => {
      throw Error();
    };
    assert.equal(await moderate("great"), 503);
    assert.equal(await answer(d.state, "wickets"), "0 wickets.");
  } finally {
    global.fetch = real;
  }
});
