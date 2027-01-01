"use client";

import { useEffect, useState } from "react";
import { chatGet, chatPost } from "./api";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let saved: InstallPrompt | null = null;
if (typeof window !== "undefined") window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); saved = e as InstallPrompt; window.dispatchEvent(new Event("studio-install")); });

type State = "loading" | "on" | "off" | "denied" | "install-first" | "unsupported";
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const bytes = (b64: string) => Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(b64.length / 4) * 4, "=")), (c) => c.charCodeAt(0));

export async function pushState(): Promise<State> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return isApple() && !installed() ? "install-first" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration();
  return Notification.permission === "granted" && (await reg?.pushManager.getSubscription()) ? "on" : "off";
}

async function turnOn(): Promise<string | null> {
  if ((await Notification.requestPermission()) !== "granted") return "Notifications weren't allowed.";
  const key = await chatGet<string>("push-key");
  if (!key.data) return key.error ?? "Notifications aren't available right now.";
  try {
    await navigator.serviceWorker.register("/sw.js");
    const reg = await navigator.serviceWorker.ready;
    await (await reg.pushManager.getSubscription())?.unsubscribe();
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key.data) });
    const r = await chatPost("subscribe", { subscription: sub.toJSON(), device: navigator.userAgent.slice(0, 120) });
    return r.error ?? null;
  } catch { return "This device didn't accept notifications. Close the app, open it again and retry."; }
}

export function PhoneSetup() {
  const [state, setState] = useState<State>("loading");
  const [apple, setApple] = useState(false);
  const [app, setApp] = useState(true);
  const [canInstall, setCanInstall] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const look = () => { void pushState().then(setState); setApple(isApple()); setApp(installed()); setCanInstall(!!saved); };
    look();
    window.addEventListener("studio-install", look);
    return () => window.removeEventListener("studio-install", look);
  }, []);
  return (
    <div className="chat-page setup">
      <section className="panel">
        <h2>1. Put the app on your phone or computer</h2>
        {app ? <p>Done. You&apos;re using the installed app.</p> : canInstall ? (
          <button type="button" className="btn btn-inline" onClick={async () => { await saved?.prompt(); saved = null; setCanInstall(false); }}>Install BLEUSKM</button>
        ) : null}
        {!app && (
          <>
            <h3>iPhone or iPad</h3>
            <ol><li>Open this page in <strong>Safari</strong>.</li><li>Tap the <strong>Share</strong> button (the square with an arrow). On newer iPhones it may be behind the <strong>•••</strong> button.</li><li>Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li><li>Open <strong>BLEUSKM</strong> from your Home Screen and sign in once more.</li></ol>
            <h3>Android</h3>
            <ol><li>Open this page in <strong>Chrome</strong>.</li><li>Tap the <strong>⋮</strong> menu, then <strong>Add to Home screen</strong> or <strong>Install app</strong>.</li><li>Open <strong>BLEUSKM</strong> from your Home screen.</li></ol>
            <h3>Computer</h3>
            <p>In Chrome or Edge, click the install icon at the right of the address bar. On a Mac in Safari, choose File, then Add to Dock. It also works in any browser tab.</p>
          </>
        )}
      </section>
      <section className="panel">
        <h2>2. Turn on notifications</h2>
        {error && <p className="msg error" role="alert">{error}</p>}
        {state === "loading" && <p className="small">Checking this device…</p>}
        {state === "off" && <><p>Get a notification for new messages, call times and schedule changes on this device.</p>
          <button type="button" className="btn btn-inline" disabled={busy} onClick={async () => { setBusy(true); setError((await turnOn()) ?? ""); setState(await pushState()); setBusy(false); }}>{busy ? "Turning on…" : "Turn on notifications"}</button></>}
        {state === "on" && <><p><span className="tag tone-good">On</span> This device gets notifications.</p>
          <button type="button" className="btn btn-inline btn-quiet" onClick={async () => {
            const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
            if (sub) { await chatPost("unsubscribe", { endpoint: sub.endpoint }); await sub.unsubscribe(); }
            setState(await pushState());
          }}>Turn off on this device</button></>}
        {state === "install-first" && <p>On an iPhone or iPad, first add the app to your Home Screen (step 1). Then open it from there and come back to this page.</p>}
        {state === "denied" && <p>Notifications are blocked for BLEUSKM on this device. {apple ? "Open the Settings app, tap Notifications, then BLEUSKM, and allow them." : "Open your browser's site settings for this page, allow notifications, then reload."}</p>}
        {state === "unsupported" && <p>This browser can&apos;t show notifications. Use an up-to-date Chrome, Edge, Firefox or Safari.</p>}
        <p className="small">Do this on each phone and computer you use. In any channel, open Details to choose what you&apos;re notified about.</p>
      </section>
    </div>
  );
}
