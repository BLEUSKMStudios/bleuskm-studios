"use client";

import { useEffect } from "react";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { chatGet, tellChat, type ChatEvent } from "./api";

/** Sets the number shown on the menu and, for the installed app, on its icon. */
export function showBadge(n: number) {
  window.dispatchEvent(new CustomEvent("studio-badge", { detail: n }));
  const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  (n > 0 ? nav.setAppBadge?.(n) : nav.clearAppBadge?.())?.catch(() => {});
}

/**
 * One live connection for the whole hub. It listens on this person's own
 * private topic; if it drops, the app checks by itself until it's back.
 */
export function ChatLive({ userId }: { userId: string }) {
  useEffect(() => {
    const supabase = createBrowserSupabase();
    let live = false;
    let stopped = false;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const badge = () => { clearTimeout(wait); wait = setTimeout(async () => { const r = await chatGet<number>("badge"); if (!stopped && typeof r.data === "number") showBadge(r.data); }, 400); };
    const wake = () => { if (document.visibilityState === "visible") { tellChat({ t: "wake" }); badge(); } };

    const channel = supabase.channel(`chat:${userId}`, { config: { private: true } })
      .on("broadcast", { event: "change" }, ({ payload }) => { tellChat(payload as ChatEvent); badge(); });
    void supabase.realtime.setAuth().then(() => {
      if (stopped) return;
      channel.subscribe((status) => {
        const was = live;
        live = status === "SUBSCRIBED";
        if (live && !was) wake();
      });
    });
    const poll = setInterval(() => { if (!live) wake(); }, 10_000);
    const slow = setInterval(wake, 120_000); // a safety net even when live
    const read = () => badge();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("studio-read", read);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    badge();
    return () => {
      stopped = true;
      clearInterval(poll); clearInterval(slow); clearTimeout(wait);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("studio-read", read);
      void supabase.removeChannel(channel);
    };
  }, [userId]);
  return null;
}
