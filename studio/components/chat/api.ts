"use client";

export type Result<T> = { data?: T; error?: string };

async function read<T>(r: Response): Promise<Result<T>> {
  if (r.status === 401) { window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`); return { error: "Sign in again." }; }
  return (await r.json().catch(() => ({ error: "That didn't work. Try again." }))) as Result<T>;
}
const offline = { error: "You seem to be offline. Check your connection and try again." };

export async function chatGet<T>(v: string, q: Record<string, string | null | undefined> = {}): Promise<Result<T>> {
  const p = new URLSearchParams({ v });
  for (const [k, x] of Object.entries(q)) if (x) p.set(k, x);
  try { return await read<T>(await fetch(`/api/chat?${p}`, { cache: "no-store" })); } catch { return offline; }
}

export async function chatPost<T = true>(op: string, body: Record<string, unknown> = {}): Promise<Result<T>> {
  try {
    return await read<T>(await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, ...body }) }));
  } catch { return offline; }
}

/** What the live connection announces: something changed, and where. Ids only. */
export type ChatEvent = { t: "message" | "channels" | "wake"; c?: string; m?: string; p?: string | null };
export function onChat(fn: (e: ChatEvent) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<ChatEvent>).detail);
  window.addEventListener("studio-chat", h);
  return () => window.removeEventListener("studio-chat", h);
}
export function tellChat(e: ChatEvent) { window.dispatchEvent(new CustomEvent("studio-chat", { detail: e })); }

/** Changes the address without loading a new page (Next keeps usePathname in step). */
export function go(url: string, replace = false) {
  if (replace) window.history.replaceState(null, "", url); else window.history.pushState(null, "", url);
}
