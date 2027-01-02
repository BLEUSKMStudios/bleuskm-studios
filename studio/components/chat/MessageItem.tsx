"use client";

import { useEffect, useRef, useState } from "react";
import { ROLE_LABEL, fileSize, isPicture, pieces, type Answer, type Message, type Response } from "@/lib/chat/rules";
import { chatGet, chatPost } from "./api";

export const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export function dayLabel(iso: string) {
  const d = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", ...(days > 300 ? { year: "numeric" } : {}) });
}
const dateLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });

export function Body({ m }: { m: Pick<Message, "body" | "mentions"> }) {
  return <>{pieces(m.body, m.mentions.map((x) => x.name)).map((p, i) =>
    p.t === "link" ? <a key={i} className="link" href={p.v} target="_blank" rel="noreferrer noopener">{p.v}</a>
      : p.t === "mention" ? <span key={i} className="at">{p.v}</span> : <span key={i}>{p.v}</span>)}</>;
}

export function Files({ files }: { files: Message["files"] }) {
  if (!files.length) return null;
  return (
    <div className="cm-files">
      {files.map((f) => isPicture(f.mime)
        // eslint-disable-next-line @next/next/no-img-element
        ? <a key={f.id} href={`/messages/file/${f.id}`} target="_blank" rel="noreferrer" className="cm-pic"><img src={`/messages/file/${f.id}`} alt={f.name} loading="lazy" /></a>
        : <a key={f.id} href={`/messages/file/${f.id}`} target="_blank" rel="noreferrer" className="cm-file"><strong>{f.name}</strong><span className="small">{fileSize(f.size)}</span></a>)}
    </div>
  );
}

/** Who has confirmed or answered: for the sender and the people who run the channel. */
function Responses({ m }: { m: Message }) {
  const [list, setList] = useState<Response[] | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => { let on = true; void chatGet<Response[]>("responses", { id: m.id }).then((r) => { if (on) setList(r.data ?? []); }); return () => { on = false; }; }, [m.id, m.ack_count, m.dates]);
  if (!list) return <p className="small">Loading…</p>;
  const waiting = list.filter((r) => !r.at);
  const mark: Record<Answer, string> = { yes: "Yes", maybe: "Maybe", no: "No" };
  return (
    <div className="cm-responses">
      {m.ack_required && (
        <>
          <p className="small"><strong>Confirmed:</strong> {list.filter((r) => r.at).map((r) => r.name).join(", ") || "nobody yet"}</p>
          <p className="small"><strong>Waiting for:</strong> {waiting.map((r) => r.name).join(", ") || "nobody"}</p>
          {waiting.length > 0 && <button type="button" className="chip" onClick={async () => { const r = await chatPost<number>("remind", { id: m.id }); setNote(r.error ?? `Reminder sent to ${r.data} ${r.data === 1 ? "person" : "people"}.`); }}>Send a reminder</button>}
          {note && <span className="small" role="status"> {note}</span>}
        </>
      )}
      {m.dates && (
        <div className="cm-grid-wrap"><table className="cm-grid">
          <thead><tr><th scope="col">Name</th>{m.dates.map((d) => <th key={d.day} scope="col">{dateLabel(d.day)}</th>)}</tr></thead>
          <tbody>{list.map((r) => <tr key={r.id}><th scope="row">{r.name}</th>{m.dates!.map((d) => { const a = r.answers?.[d.day]; return <td key={d.day} className={a ? `ans-${a}` : undefined}>{a ? mark[a] : "–"}</td>; })}</tr>)}</tbody>
        </table></div>
      )}
    </div>
  );
}

export function MessageItem({ m, compact, manage, canPin, inThread, onThread, onChanged, where }: {
  m: Message; compact?: boolean; manage?: boolean; canPin?: boolean; inThread?: boolean; where?: React.ReactNode;
  onThread?: (id: string) => void; onChanged: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.body);
  const [who, setWho] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.querySelector(".cm-menu")?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, [menu]);
  const act = async (op: string, extra: Record<string, unknown> = {}) => {
    setMenu(false); setBusy(true); setError("");
    const r = await chatPost(op, { id: m.id, ...extra });
    setBusy(false);
    if (r.error) setError(r.error); else onChanged();
    return !r.error;
  };
  if (m.deleted) return <li className="cm"><p className="small faint cm-gone">This message was deleted.{m.reply_count > 0 && onThread && <> <button type="button" className="cm-replies" onClick={() => onThread(m.id)}>{m.reply_count} {m.reply_count === 1 ? "reply" : "replies"}</button></>}</p></li>;
  const seesAnswers = (m.mine || manage) && (m.ack_required || m.dates);
  const canDelete = m.mine || manage;
  return (
    <li ref={box} id={`m-${m.id}`} className={`cm${compact ? " compact" : ""}${m.urgent ? " urgent" : ""}${m.ack_required && !m.acked && !m.mine ? " todo" : ""}`}>
      {where && <p className="small cm-where">{where}</p>}
      {!compact && (
        <p className="cm-head">
          <strong>{m.author}</strong>{m.author_role && <span className="cm-role">{ROLE_LABEL[m.author_role]}</span>}
          <time className="small" dateTime={m.created_at}>{clock(m.created_at)}</time>
          {m.pinned && <span className="cm-flag">Pinned</span>}
        </p>
      )}
      {m.urgent && <span className="tag tone-bad cm-urgent">Urgent</span>}
      {editing ? (
        <form className="cm-edit" onSubmit={async (e) => { e.preventDefault(); if (await act("edit", { body: draft })) setEditing(false); }}>
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Edit message" rows={3} maxLength={8000} autoFocus />
          <div className="row-actions"><button className="btn btn-inline" type="submit" disabled={busy || !draft.trim()}>Save</button><button className="btn btn-inline btn-quiet" type="button" onClick={() => { setEditing(false); setDraft(m.body); }}>Cancel</button></div>
        </form>
      ) : m.body && <div className="cm-body"><Body m={m} />{m.edited_at && <span className="small faint"> (edited)</span>}</div>}
      <Files files={m.files} />

      {m.dates && (
        <div className="cm-dates" role="group" aria-label="Your availability">
          {m.dates.map((d) => (
            <div key={d.day} className="cm-date">
              <span className="cm-day">{dateLabel(d.day)}</span>
              {!m.mine && <span className="seg">{(["yes", "maybe", "no"] as const).map((a) => (
                <button key={a} type="button" className={`chip ans-${a}${d.mine === a ? " on" : ""}`} aria-pressed={d.mine === a} disabled={busy} onClick={() => act("answer", { day: d.day, answer: a })}>{a === "yes" ? "Yes" : a === "maybe" ? "Maybe" : "No"}</button>
              ))}</span>}
              {(m.mine || manage) && <span className="small">{d.yes} yes · {d.maybe} maybe · {d.no} no</span>}
            </div>
          ))}
        </div>
      )}
      {m.ack_required && (
        <div className="cm-ack">
          {m.mine ? null : m.acked ? <span className="tag tone-good">You confirmed</span>
            : <button type="button" className="btn btn-inline" disabled={busy} onClick={() => act("ack")}>Got it, I confirm</button>}
          <span className="small">{m.ack_count} of {m.ack_total} confirmed</span>
        </div>
      )}
      {seesAnswers && <button type="button" className="cm-replies" aria-expanded={who} onClick={() => setWho(!who)}>{who ? "Hide answers" : m.ack_required ? "See who confirmed" : "See everyone's answers"}</button>}
      {seesAnswers && who && <Responses m={m} />}
      {m.reply_count > 0 && !inThread && onThread && <button type="button" className="cm-replies" onClick={() => onThread(m.id)}>{m.reply_count} {m.reply_count === 1 ? "reply" : "replies"}</button>}
      {error && <p className="msg error" role="alert">{error}</p>}

      <div className={`cm-tools${menu ? " open" : ""}`}>
        {onThread && !inThread && <button type="button" onClick={() => onThread(m.id)}>Reply</button>}
        {(canPin || canDelete) && <button type="button" aria-haspopup="menu" aria-expanded={menu} aria-label="More" onClick={() => setMenu(!menu)}>•••</button>}
        {menu && (
          <div className="cm-menu" role="menu">
            {canPin && <button type="button" role="menuitem" onClick={() => act("pin", { on: !m.pinned })}>{m.pinned ? "Unpin" : "Pin"}</button>}
            {m.mine && !m.ack_required && <button type="button" role="menuitem" onClick={() => { setMenu(false); setDraft(m.body); setEditing(true); }}>Edit</button>}
            {canDelete && <button type="button" role="menuitem" onClick={() => { if (window.confirm("Delete this message for everyone?")) void act("delete"); }}>Delete</button>}
          </div>
        )}
      </div>
    </li>
  );
}
