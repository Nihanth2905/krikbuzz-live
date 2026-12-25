import "dotenv/config";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { once } from "node:events";
import assert from "node:assert/strict";
import test from "node:test";
import WebSocket from "ws";
import jwt from "jsonwebtoken";
import { points, initial } from "../server/game";
const schema = "test_" + randomUUID().replaceAll("-", "");
const url = new URL(process.env.DATABASE_URL!);
url.searchParams.set("schema", schema);
Object.assign(process.env, {
  DATABASE_URL: url.toString(),
  PORT: "0",
  GEMINI_API_KEY: "",
  JWT_SECRET: randomUUID(),
});
const { db } = await import("../server/db");
test("PostgreSQL match centre", { timeout: 60000 }, async (t) => {
  await db.$executeRawUnsafe('CREATE SCHEMA "' + schema + '"');
  t.after(async () => {
    await db.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE');
    await db.$disconnect();
  });
  for (const migration of ["001_init", "002_push"])
    for (const sql of readFileSync(
      "prisma/migrations/" + migration + "/migration.sql",
      "utf8",
    ).split(";"))
      if (sql.trim()) await db.$executeRawUnsafe(sql);
  process.env.REDIS_URL = "";
  process.env.VAPID_SUBJECT = "";
  const { server, stop } = await import("../server/main");
  if (!server.listening) await once(server, "listening");
  const port = (server.address() as { port: number }).port;
  const root = "http://127.0.0.1:" + port + "/api/",
    base = "matches/demo/";
  const request = (path: string, body?: unknown, token = "") =>
    fetch(root + path, {
      method: body ? "POST" : "GET",
      headers: {
        "content-type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  const admin = await db.user.create({
    data: {
      email: "a@example.org",
      role: "admin",
      password: "disabled",
      name: "Admin",
    },
  });
  const token = jwt.sign({ sub: admin.id }, process.env.JWT_SECRET!);
  const simulate = async () => {
    const r = await request(base + "simulate", {}, token);
    assert.equal(r.status, 200);
    return r.json();
  };
  let fan = "";
  const clients: WebSocket[] = [];
  try {
    await t.test("health, signup, login, privilege checks", async () => {
      assert.deepEqual(await (await request("health")).json(), {
        status: "ok",
      });
      const data = {
        name: "Fan",
        email: "fan@example.org",
        password: randomUUID(),
        role: "admin",
      };
      const u = await (await request("auth/signup", data)).json();
      assert.equal(u.user.role, "fan");
      assert.ok(!u.user.password);
      fan = (await (await request("auth/login", data)).json()).token;
      assert.equal((await request(base + "simulate", {})).status, 401);
      assert.equal((await request(base + "simulate", {}, fan)).status, 403);
      assert.equal((await request("matches")).status, 200);
    });
    await t.test(
      "concurrent duplicate predictions, scoring once and lock",
      async () => {
        const predict = () =>
          request(
            base + "predictions",
            { innings: 1, over: 2, bucket: "6-10" },
            fan,
          );
        assert.deepEqual(
          (await Promise.all([predict(), predict()]))
            .map((x) => x.status)
            .sort(),
          [200, 409],
        );
        let b = await simulate();
        while (b.over < 2 || !b.complete) b = await simulate();
        assert.equal((await predict()).status, 409);
        await simulate();
        const rows = await (await request(base + "leaderboard")).json();
        assert.equal(rows[0].points, points("6-10", b.total));
        assert.equal(
          (await (await request(base + "balls?since=1")).json()).balls[0].seq,
          2,
        );
        assert.ok(
          (
            await (await request(base + "ask", { question: "Score?" })).json()
          ).answer.includes("/"),
        );
      },
    );
    await t.test(
      "abuse, XSS rejection, concurrent sliding window",
      async () => {
        const chat = (text: string) => request(base + "chat", { text }, fan);
        assert.equal((await chat("you idiot")).status, 422);
        assert.equal((await chat("<script>")).status, 400);
        const res = await Promise.all(
          Array.from({ length: 6 }, () => chat("Great shot!")),
        );
        assert.deepEqual(
          res.map((r) => r.status).sort(),
          [200, 200, 200, 200, 200, 429],
        );
      },
    );
    await t.test(
      "sequence persists and same user can predict in a fresh cycle",
      async () => {
        const before = await db.match.findFirstOrThrow();
        await db.match.update({
          where: { id: "demo" },
          data: { state: { ...initial(1, 2, 99), legal: 120, ended: true } },
        });
        const ball = await simulate();
        assert.ok(ball.seq > before.seq);
        assert.equal(ball.cycle, 2);
        assert.equal(
          (
            await request(
              base + "predictions",
              { cycle: 1, innings: 1, over: 2, bucket: "11+" },
              fan,
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await request(
              base + "predictions",
              { cycle: 2, innings: 1, over: 2, bucket: "11+" },
              fan,
            )
          ).status,
          200,
        );
        assert.equal(await db.prediction.count(), 2);
      },
    );
    function watch(since: number) {
      const w = new WebSocket(
        "ws://127.0.0.1:" + port + "/ws?matchId=demo&since=" + since,
      );
      clients.push(w);
      const seq: number[] = [],
        latency: number[] = [];
      w.on("message", (raw) => {
        const m = JSON.parse(raw.toString());
        if (m.type === "ball") {
          seq.push(m.seq);
          latency.push(Date.now() - Date.parse(m.createdAt));
        }
      });
      return { w, seq, latency, opened: once(w, "open") };
    }
    await t.test(
      "disconnect and ordered replay across live boundary",
      async () => {
        const first = watch(0);
        await first.opened;
        await sleep(150);
        first.w.terminate();
        const since = first.seq.at(-1)!;
        assert.ok(since > 0);
        await simulate();
        await simulate();
        const next = watch(since);
        await next.opened;
        const b = await simulate();
        await sleep(200);
        assert.deepEqual(
          next.seq.filter((n) => n <= b.seq),
          Array.from({ length: b.seq - since }, (_, i) => since + i + 1),
        );
      },
    );
    await t.test("50 sockets, timer deliveries and latency", async () => {
      const since = (await db.match.findFirstOrThrow()).seq;
      const fans = Array.from({ length: 50 }, () => watch(since));
      await Promise.all(fans.map((f) => f.opened));
      await sleep(6500);
      const end = (await db.match.findFirstOrThrow()).seq;
      await sleep(200);
      const expected = Array.from(
        { length: end - since },
        (_, i) => since + i + 1,
      );
      assert.ok(expected.length >= 2);
      for (const f of fans)
        assert.deepEqual(
          f.seq.filter((n) => n <= end),
          expected,
        );
      const ms = fans.flatMap((f) => f.latency).sort((a, b) => a - b);
      console.log({
        clients: 50,
        events: ms.length,
        missing: 0,
        p95: ms[Math.floor(ms.length * 0.95)],
        max: ms.at(-1),
      });
      assert.ok(ms.at(-1)! < 1000);
    });
  } finally {
    for (const w of clients) w.terminate();
    stop();
    await once(server, "close");
  }
});
