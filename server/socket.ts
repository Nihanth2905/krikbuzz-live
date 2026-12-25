import { WebSocket, WebSocketServer } from "ws";
import type { Server } from "node:http";
import { db, packet } from "./db";
import type { Ball } from "@prisma/client";
export function cursor(value: unknown) {
  if (value == null) return 0;
  return typeof value === "string" &&
    /^\d+$/.test(value) &&
    Number(value) <= 2147483647
    ? Number(value)
    : -1;
}
export function sockets(server: Server) {
  const hub = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });
  const clients = new Map<
    WebSocket,
    { seq: number; busy: boolean; high: number }
  >();
  const alive = new WeakSet<WebSocket>();
  function send(w: WebSocket, data: string) {
    if (w.bufferedAmount > 4000000) return w.terminate();
    if (w.readyState === WebSocket.OPEN) w.send(data);
  }
  async function replay(
    w: WebSocket,
    c: { seq: number; busy: boolean; high: number },
  ) {
    c.busy = true;
    try {
      do {
        const rows = await db.ball.findMany({
          where: { matchId: "demo", seq: { gt: c.seq } },
          orderBy: { seq: "asc" },
          take: 100,
        });
        if (!clients.has(w)) return;
        for (const b of rows) {
          send(w, JSON.stringify(packet(b)));
          c.seq = b.seq;
        }
        if (rows.length < 100 && c.seq >= c.high) break;
        if (!rows.length) throw Error("Missing delivery");
      } while (true);
      c.busy = false;
    } catch {
      w.close(1011);
    }
  }
  hub.on("connection", (w, r) => {
    const q = new URL(r.url!, "http://localhost").searchParams,
      seq = cursor(q.get("since"));
    if (seq < 0 || q.get("matchId") !== "demo") return w.close(1008);
    const c = { seq, busy: true, high: seq };
    clients.set(w, c);
    alive.add(w);
    w.on("pong", () => alive.add(w));
    w.on("error", () => w.terminate());
    w.on("close", () => clients.delete(w));
    void replay(w, c);
  });
  const timer = setInterval(() => {
    for (const w of clients.keys()) {
      if (!alive.has(w)) {
        w.terminate();
        continue;
      }
      alive.delete(w);
      w.ping();
    }
  }, 30000);
  server.on("close", () => clearInterval(timer));
  return {
    ball(b: Ball) {
      const data = JSON.stringify(packet(b));
      for (const [w, c] of clients) {
        if (b.seq <= c.seq) continue;
        c.high = Math.max(c.high, b.seq);
        if (c.busy) continue;
        if (b.seq !== c.seq + 1) {
          void replay(w, c);
          continue;
        }
        send(w, data);
        c.seq = b.seq;
      }
    },
    emit(event: unknown) {
      const data = JSON.stringify(event);
      for (const w of clients.keys()) send(w, data);
    },
    hub,
  };
}
