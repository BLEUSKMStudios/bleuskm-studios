"use client";

import { useEffect, useState } from "react";

/** Unread messages, next to Communications in the menu and on the phone's menu button. */
export function NavBadge({ dot }: { dot?: boolean }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const h = (e: Event) => setN((e as CustomEvent<number>).detail);
    window.addEventListener("studio-badge", h);
    return () => window.removeEventListener("studio-badge", h);
  }, []);
  if (!n) return null;
  return dot ? <span className="badge-dot" aria-hidden="true" /> : <span className="badge"><span className="sr-only">, unread: </span>{n > 99 ? "99+" : n}</span>;
}
