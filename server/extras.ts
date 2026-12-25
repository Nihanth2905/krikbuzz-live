import { Redis } from "ioredis";
import * as push from "web-push";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import type { Ball } from "@prisma/client";
import type { Delivery } from "./game";
import type { sockets } from "./socket";
type Live = ReturnType<typeof sockets>;
export function distribute(local: Live) {
  const url = process.env.REDIS_URL;
  if (!url) return { ...local, close() {} };
  const pub = new Redis(url, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    }),
    sub = pub.duplicate(),
    id = randomUUID();
  const channel = process.env.REDIS_CHANNEL || "krikbuzz:demo";
  sub.on("message", (_, raw) => {
    try {
      const msg = JSON.parse(raw);
      if (msg.id !== id) {
        if (msg.ball) local.ball(msg.ball);
        else local.emit(msg.event);
      }
    } catch {
      console.warn("Invalid Redis event");
    }
  });
  void sub
    .subscribe(channel)
    .catch(() => console.error("Redis subscription unavailable"));
  function send(data: object) {
    void pub
      .publish(channel, JSON.stringify({ id, ...data }))
      .catch(() => console.warn("Redis unavailable"));
  }
  // Recover even when a publisher crashes between commit and publish.
  const timer = setInterval(async () => {
    try {
      const b = await db.ball.findFirst({
        where: { matchId: "demo" },
        orderBy: { seq: "desc" },
      });
      if (b) local.ball(b);
    } catch {
      console.warn("Ball catch-up failed");
    }
  }, 700);
  return {
    hub: local.hub,
    ball(b: Ball) {
      local.ball(b);
      send({ ball: b });
    },
    emit(event: unknown) {
      local.emit(event);
      send({ event });
    },
    close() {
      clearInterval(timer);
      pub.disconnect();
      sub.disconnect();
    },
  };
}
const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
export const publicKey =
  VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT
    ? VAPID_PUBLIC_KEY
    : "";
if (publicKey)
  push.setVapidDetails(VAPID_SUBJECT!, publicKey, VAPID_PRIVATE_KEY!);
export function validPush(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return (
      u.protocol === "https:" &&
      !u.port &&
      !u.username &&
      !u.password &&
      /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com|([a-z0-9-]+\.)*push\.apple\.com)$/.test(
        u.hostname,
      )
    );
  } catch {
    return false;
  }
}
export async function wicket(d: Delivery) {
  if (!publicKey || d.label !== "W") return;
  const rows = await db.subscription.findMany();
  const payload = JSON.stringify({
    body:
      d.batter +
      " bowled by " +
      d.bowler +
      " · " +
      d.state.runs +
      "/" +
      d.state.wickets,
  });
  for (let i = 0; i < rows.length; i += 20)
    await Promise.all(
      rows.slice(i, i + 20).map(async (row) => {
        try {
          await push.sendNotification(
            {
              endpoint: row.endpoint,
              keys: row.keys as { auth: string; p256dh: string },
            },
            payload,
            { TTL: 60, timeout: 5000 },
          );
        } catch (e: any) {
          if ([404, 410].includes(e.statusCode))
            await db.subscription.deleteMany({
              where: { endpoint: row.endpoint },
            });
        }
      }),
    );
}
