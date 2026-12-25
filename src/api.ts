import { useEffect, useState } from "react";
import type { Feed } from "../server/game";
export const base = "/api/matches/demo/";
export async function api(path: string, data?: unknown) {
  const r = await fetch(path, {
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + localStorage.token,
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(json.error || "Request failed (" + r.status + ")");
  return json;
}
type Chat = { id: number; user: { name: string }; text: string };
type Row = { id: string; name: string; points: number };
export function useMatch() {
  const [balls, set] = useState<Feed[]>(() =>
      JSON.parse(localStorage.score || "[]"),
    ),
    [status, connect] = useState("Connecting"),
    [chat, messages] = useState<Chat[]>([]),
    [rows, rank] = useState<Row[]>([]);
  useEffect(() => {
    let last = 0,
      ready = false,
      done = false,
      w: WebSocket,
      timer: number;
    const merge = (list: Chat[]) =>
      messages((old) =>
        Array.from(new Map([...old, ...list].map((m) => [m.id, m])).values())
          .sort((a, b) => a.id - b.id)
          .slice(-50),
      );
    function retry() {
      if (done) return;
      connect(navigator.onLine ? "Reconnecting" : "Offline");
      timer = window.setTimeout(open, 1500);
    }
    async function open() {
      try {
        if (!ready) {
          const { balls } = await api(base + "balls?recent=1");
          if (done) return;
          last = balls.at(-1)?.seq || 0;
          set(balls.reverse());
          ready = true;
        }
        w = new WebSocket(
          (location.protocol === "https:" ? "wss://" : "ws://") +
            location.host +
            "/ws?matchId=demo&since=" +
            last,
        );
        w.onopen = () => {
          connect("Connected");
          api(base + "chat")
            .then(merge)
            .catch(() => w.close());
          api(base + "leaderboard")
            .then(rank)
            .catch(() => w.close());
        };
        w.onclose = retry;
        w.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.type === "ball" && m.seq > last) {
            if (m.seq !== last + 1) return w.close();
            last = m.seq;
            set((old) => [m, ...old].slice(0, 60));
          }
          if (m.type === "chat") merge([m.message]);
          if (m.type === "leaderboard") rank(m.rows);
          if (m.type === "commentary")
            set((old) =>
              old.map((b) =>
                b.seq === m.seq ? { ...b, commentary: m.commentary } : b,
              ),
            );
        };
      } catch {
        retry();
      }
    }
    void open();
    return () => {
      done = true;
      clearTimeout(timer);
      w?.close();
    };
  }, []);
  useEffect(() => {
    if (balls.length) localStorage.score = JSON.stringify(balls.slice(0, 15));
  }, [balls]);
  return { balls, status, chat, rows };
}
