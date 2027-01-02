"use client";

import { chatPost } from "./api";

/** Signs out, and first stops this device's notifications so the next person using it doesn't get them. */
export function SignOut() {
  return (
    <form action="/auth/signout" method="post" onSubmit={async (e) => {
      const form = e.currentTarget;
      if (form.dataset.ready || !("serviceWorker" in navigator)) return;
      e.preventDefault();
      form.dataset.ready = "1";
      const off = (async () => {
        const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription();
        if (sub) { await chatPost("unsubscribe", { endpoint: sub.endpoint }); await sub.unsubscribe(); }
      })().catch(() => {});
      await Promise.race([off, new Promise((r) => setTimeout(r, 2500))]);
      form.submit();
    }}>
      <button className="link-button" type="submit">Sign out</button>
    </form>
  );
}
