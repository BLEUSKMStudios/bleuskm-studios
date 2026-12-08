"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { rescheduleContent } from "@/lib/marketing/content-actions";

export type BoardItem = {
  id: string; title: string; day: string | null; time: string | null; status: string; statusLabel: string; tone: string;
  platforms: string; movable: boolean;
};
export type BoardCell = { day: string; label: string; long?: string; sub?: string; inMonth: boolean; today: boolean; marks: { text: string; tone: string }[] };

/**
 * The month grid and the week board. Content can be dragged to another day,
 * or to "Not scheduled" to take it off the calendar. Only the date changes,
 * so an approval stays in place. Without a mouse, change the planned date on
 * the content's own page.
 */
export function CalendarBoard({ cells, items, mode, canEdit }: { cells: BoardCell[]; items: BoardItem[]; mode: "month" | "week"; canEdit: boolean }) {
  const [shown, move] = useOptimistic(items, (list, m: { id: string; day: string | null }) => list.map((i) => (i.id === m.id ? { ...i, day: m.day } : i)));
  const [, start] = useTransition();
  const [msg, setMsg] = useState<{ error?: string; done?: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const drop = (day: string | null, id: string) => {
    setOver(null);
    const item = shown.find((i) => i.id === id);
    if (!item || !item.movable || item.day === day) return;
    start(async () => {
      move({ id, day });
      const fd = new FormData();
      fd.set("id", id);
      fd.set("day", day ?? "");
      const res = await rescheduleContent(undefined, fd);
      setMsg(res ?? null);
    });
  };

  const zone = (key: string, day: string | null) => canEdit ? {
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== key) setOver(key); },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain"); if (id) drop(day, id); },
  } : {};

  const chip = (i: BoardItem) => (
    <li key={i.id} className={`cal-chip tone-${i.tone}${i.movable && canEdit ? " movable" : ""}`}
      draggable={i.movable && canEdit}
      onDragStart={(e) => { e.dataTransfer.setData("text/plain", i.id); e.dataTransfer.effectAllowed = "move"; }}
      title={i.movable ? undefined : `${i.statusLabel}: its date stays as it is`}>
      <Link href={`/marketing/content/${i.id}`}>
        {i.time && <span className="cal-time">{i.time}</span>}
        <span className="cal-title">{i.title}</span>
      </Link>
      <span className="cal-meta">{i.statusLabel}{i.platforms ? ` · ${i.platforms}` : ""}</span>
    </li>
  );

  const unscheduled = shown.filter((i) => !i.day);

  return (
    <>
      <div aria-live="polite">
        {msg?.error && <p className="msg error" role="alert">{msg.error}</p>}
        {msg?.done && <p className="msg" role="status">{msg.done}</p>}
      </div>
      {canEdit && <p className="small cal-hint">Drag content to another day to move it; it keeps its time of day and its approval. Published content stays where it is. On a phone, change the date on the content&apos;s own page.</p>}
      <div className={mode === "month" ? "cal-grid" : "cal-week"} role="grid" aria-label={mode === "month" ? "Month" : "Week"}>
        {mode === "month" && ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="cal-dow" role="columnheader">{d}</div>)}
        {cells.map((c) => {
          const list = shown.filter((i) => i.day === c.day).sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
          return (
            <div key={c.day} role="gridcell" aria-label={c.long ?? c.label} data-day={c.day}
              className={`cal-cell${c.inMonth ? "" : " out"}${c.today ? " today" : ""}${over === c.day ? " over" : ""}${list.length === 0 ? " empty" : ""}`}
              {...zone(c.day, c.day)}>
              <div className="cal-date"><span>{c.label}</span>{c.long && <span className="cal-long">{c.long}</span>}{c.sub && <span className="small">{c.sub}</span>}</div>
              {c.marks.map((m, k) => <span key={k} className={`cal-mark tone-${m.tone}`}>{m.text}</span>)}
              {list.length > 0 && <ul className="cal-items">{list.map(chip)}</ul>}
            </div>
          );
        })}
      </div>
      <section className={`panel cal-tray${over === "tray" ? " over" : ""}`} {...zone("tray", null)}>
        <h2>Not scheduled ({unscheduled.length})</h2>
        {unscheduled.length === 0 ? <p className="small">Everything open has a date.{canEdit ? " Drag something here to take it off the calendar." : ""}</p>
          : <ul className="cal-items cal-tray-list">{unscheduled.map(chip)}</ul>}
      </section>
    </>
  );
}
