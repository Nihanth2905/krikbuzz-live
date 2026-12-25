import React, { useState } from "react";
import { api, base } from "./api";
import { Bell, Mic } from "lucide-react";
if ("serviceWorker" in navigator && import.meta.env.PROD)
  navigator.serviceWorker.register("/sw.js").catch(console.warn);
export function Extras({ requireUser }: { requireUser: () => boolean }) {
  const [notice, set] = useState(""),
    [data, save] = useState<{ ai: boolean; highlights: string[] }>();
  async function subscribe() {
    if (!requireUser()) return;
    try {
      if (!("PushManager" in window) || !("serviceWorker" in navigator))
        throw Error("Push unavailable in this browser");
      const { publicKey } = await api("/api/push");
      if (!publicKey || !(await navigator.serviceWorker.getRegistration()))
        throw Error(
          "Push requires the production build and configured VAPID keys",
        );
      const sw = await navigator.serviceWorker.ready;
      const existing = await sw.pushManager.getSubscription();
      if (existing) {
        await existing.unsubscribe();
        set("Wicket alerts off");
        return;
      }
      const subscription = await sw.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: publicKey,
      });
      try {
        await api("/api/push", subscription.toJSON());
      } catch (e) {
        await subscription.unsubscribe();
        throw e;
      }
      set("Wicket alerts on");
    } catch (e) {
      set((e as Error).message);
    }
  }
  return (
    <section>
      <h2>Innings highlights</h2>
      {data && (
        <>
          <small>{data.ai ? "AI SELECTED" : "SCORECARD"} · SNAPSHOT</small>
          {data.highlights.map((h) => (
            <p key={h}>{h}</p>
          ))}
        </>
      )}
      <button
        onClick={() =>
          api(base + "summary")
            .then(save)
            .catch(() => set("Summary unavailable"))
        }
      >
        {data ? "Refresh" : "Show"} highlights
      </button>
      <button onClick={subscribe}>
        <Bell />
        Toggle wicket alerts
      </button>
      <p role="status">{notice}</p>
    </section>
  );
}
export function Voice() {
  const Speech =
    (window as any).SpeechRecognition ||
    (window as any).webkitSpeechRecognition;
  const [active, set] = useState(false);
  if (!Speech) return null;
  return (
    <button
      type="button"
      aria-label="Speak question"
      onClick={(e) => {
        const input = e.currentTarget.form!.question;
        const mic = new Speech();
        mic.lang = "en-IN";
        mic.onresult = (event: any) => {
          input.value = event.results[0][0].transcript;
        };
        mic.onend = () => set(false);
        mic.onerror = () => {
          input.placeholder = "Voice unavailable. Type here.";
        };
        mic.start();
        set(true);
      }}
    >
      {active ? "…" : <Mic />}
    </button>
  );
}
