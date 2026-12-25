import express, { RequestHandler } from "express";
import { createServer } from "node:http";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import {
  db,
  seed,
  lock,
  advance,
  packet,
  leaders,
  state,
  delivery,
} from "./db";
import { allowed, buckets, target } from "./game";
import { answer, line, moderate } from "./ai";
import { cursor, sockets } from "./socket";
const secret = process.env.JWT_SECRET!;
if (!secret || secret.length < 32)
  throw Error("Set JWT_SECRET (32+ characters)");
import { distribute, publicKey, validPush, wicket } from "./extras";
import { summary } from "./ai";
const app = express(),
  server = createServer(app),
  live = distribute(sockets(server));
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
app.use(
  helmet({
    strictTransportSecurity:
      process.env.NODE_ENV === "production" ? undefined : false,
    contentSecurityPolicy: {
      directives: { "upgrade-insecure-requests": null },
    },
  }),
  express.json({ limit: "8kb" }),
);
const fail = (status: number, message: string): never => {
  throw Object.assign(Error(message), { status });
};
const clean = (v: unknown, n: number) => {
  if (
    typeof v !== "string" ||
    !v.trim() ||
    v.length > n ||
    /[<>\x00-\x1f]/.test(v)
  )
    return fail(400, "Check input length and remove markup");
  return v.trim();
};
const fields = { id: true, email: true, name: true, role: true };
const auth: RequestHandler = async (req, res, next) => {
  let id;
  try {
    id = (
      jwt.verify(
        req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] || "",
        secret,
        { algorithms: ["HS256"] },
      ) as jwt.JwtPayload
    ).sub;
  } catch {}
  if (!id) fail(401, "Please sign in");
  res.locals.user = await db.user.findUnique({ where: { id }, select: fields });
  if (!res.locals.user) fail(401, "Session expired");
  next();
};
app.get("/api/health", (_, res) => {
  res.json({ status: "ok" });
});
app.use("/api/auth", rateLimit({ windowMs: 60000, limit: 25 }));
for (const action of ["signup", "login"])
  app.post("/api/auth/" + action, async (req, res) => {
    const email = clean(req.body?.email, 254).toLowerCase(),
      password = req.body.password;
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== "string" ||
      password.length < 6 ||
      Buffer.byteLength(password) > 72
    )
      fail(400, "Use a valid email and 6–72 byte password");
    let user;
    if (action === "signup")
      user = await db.user.create({
        data: {
          email,
          name: clean(req.body.name, 40),
          password: await bcrypt.hash(password, 12),
        },
        select: fields,
      });
    else {
      const row = await db.user.findUnique({ where: { email } });
      if (!row || !(await bcrypt.compare(password, row.password)))
        return fail(401, "Invalid credentials");
      user = { id: row.id, name: row.name, email, role: row.role };
    }
    res.json({
      token: jwt.sign({}, secret, { subject: user.id, expiresIn: "12h" }),
      user,
    });
  });
app.get("/api/matches", async (_, res) => {
  res.json(
    (await db.match.findMany()).map((m) => ({
      ...m,
      ...state(m.state),
      target: target(state(m.state)),
    })),
  );
});
const base = "/api/matches/:id";
app.use(base, (req, res, next) => {
  if (req.params.id !== "demo") fail(404, "Unknown match");
  next();
});
app.get(base + "/balls", async (req, res) => {
  const since = cursor(req.query.since);
  if (since < 0) fail(400, "Invalid cursor");
  const recent = req.query.recent === "1";
  const rows = await db.ball.findMany({
    where: { matchId: "demo", seq: { gt: since } },
    orderBy: { seq: recent ? "desc" : "asc" },
    take: recent ? 40 : undefined,
  });
  res.json({ balls: (recent ? rows.reverse() : rows).map(packet) });
});
app.get(base + "/leaderboard", async (_, res) => {
  res.json(await leaders());
});
app.post(base + "/predictions", auth, async (req, res) => {
  const { innings, over, bucket, cycle } = req.body || {};
  if (!buckets.includes(bucket)) fail(400, "Unknown bucket");
  res.json(
    await db.$transaction(async (tx) => {
      const s = state((await lock(tx)).state);
      if (
        !allowed(s, innings, over) ||
        (cycle !== undefined && cycle !== s.cycle) ||
        s.ended
      )
        fail(409, "Prediction locked");
      return tx.prediction.create({
        data: {
          matchId: "demo",
          userId: res.locals.user.id,
          cycle: s.cycle,
          innings,
          over,
          bucket,
        },
      });
    }),
  );
});
app.get(base + "/predictions", auth, async (_, res) => {
  res.json(
    await db.prediction.findMany({
      where: { matchId: "demo", userId: res.locals.user.id, points: null },
    }),
  );
});
const chatSelect = {
  id: true,
  text: true,
  createdAt: true,
  user: { select: { name: true } },
};
app.get(base + "/chat", async (_, res) => {
  res.json(
    (
      await db.chat.findMany({
        where: { matchId: "demo" },
        take: 50,
        orderBy: { id: "desc" },
        select: chatSelect,
      })
    ).reverse(),
  );
});
app.post(
  base + "/chat",
  auth,
  rateLimit({
    windowMs: 10000,
    limit: 20,
    keyGenerator: (_, res) => res.locals.user.id,
  }),
  async (req, res) => {
    const text = clean(req.body?.text, 280),
      userId = res.locals.user.id;
    const verdict = await moderate(text);
    if (verdict !== 200)
      fail(
        verdict,
        verdict === 422
          ? "Keep chat respectful"
          : "Moderation temporarily unavailable",
      );
    const message = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
      if (
        (await tx.chat.count({
          where: { userId, createdAt: { gt: new Date(Date.now() - 10000) } },
        })) >= 5
      )
        fail(429, "Wait ten seconds before posting again");
      return tx.chat.create({
        data: { text, userId, matchId: "demo", createdAt: new Date() },
        select: chatSelect,
      });
    });
    live.emit({ type: "chat", message });
    res.json(message);
  },
);
app.post(
  base + "/ask",
  rateLimit({ windowMs: 60000, limit: 30 }),
  async (req, res) => {
    const m = await db.match.findUniqueOrThrow({ where: { id: "demo" } });
    res.json({
      answer: await answer(state(m.state), clean(req.body?.question, 200)),
    });
  },
);
app.get(
  base + "/summary",
  rateLimit({ windowMs: 60000, limit: 15 }),
  async (_, res) => {
    const m = await db.match.findUniqueOrThrow({ where: { id: "demo" } });
    res.json(await summary(state(m.state)));
  },
);
app.get("/api/push", (_, res) => {
  res.json({ publicKey });
});
app.post(
  "/api/push",
  auth,
  rateLimit({ windowMs: 60000, limit: 10 }),
  async (req, res) => {
    const endpoint = clean(req.body?.endpoint, 2000),
      keys = req.body.keys,
      userId = res.locals.user.id;
    if (
      !publicKey ||
      !validPush(endpoint) ||
      !/^[-_a-zA-Z0-9]{87}$/.test(keys?.p256dh) ||
      !/^[-_a-zA-Z0-9]{22}$/.test(keys?.auth)
    )
      fail(400, "Unsupported subscription");
    await db.subscription.upsert({
      where: { endpoint },
      create: { endpoint, keys, userId },
      update: { keys, userId },
    });
    res.json({ ok: true });
  },
);
async function tick(force = false) {
  const b = await advance(force);
  if (!b) return;
  live.ball(b);
  const d = delivery(b);
  void wicket(d).catch(() => console.error("Push delivery unavailable"));
  if (d.complete)
    void leaders()
      .then((rows) => live.emit({ type: "leaderboard", rows }))
      .catch(console.error);
  void line(d)
    .then(async (commentary) => {
      if (!commentary) return;
      await db.ball.update({
        where: { matchId_seq: { matchId: b.matchId, seq: b.seq } },
        data: { commentary },
      });
      live.emit({ type: "commentary", seq: b.seq, commentary });
    })
    .catch(console.error);
  return packet(b);
}
app.post(base + "/simulate", auth, async (_, res) => {
  if (res.locals.user.role !== "admin") fail(403, "Admin required");
  res.json(await tick(true));
});
app.use(express.static("dist"));
app.use(((err, req, res, next) => {
  if (err.code === "P2002")
    return res.status(409).json({ error: "Already registered or predicted" });
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res
    .status(status)
    .json({ error: status === 500 ? "Internal error" : err.message });
}) as express.ErrorRequestHandler);
await seed();
server.listen(Number(process.env.PORT || 3000), process.env.HOST || "127.0.0.1", () =>
  console.log("Krikbuzz listening", server.address()),
);
const timer = setInterval(() => tick().catch(console.error), 2000);
export { server };
export function stop() {
  live.close();
  clearInterval(timer);
  for (const w of live.hub.clients) w.terminate();
  server.close();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
