"use client";

import { useEffect, useRef, useState } from "react";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { CHAT_ACCEPT, CHAT_BUCKET, MAX_CHAT_FILE, MAX_FILES, chatFileType, fileSize, mentionedIn, type Channel, type Person } from "@/lib/chat/rules";
import { chatPost } from "./api";

type Up = { key: number; name: string; size: number; path?: string; error?: string };
const drafts = new Map<string, string>(); // what was typed, kept while moving between conversations

export function Composer({ channel, people, parent, meId, onSent }: { channel: Channel; people: Person[]; parent?: string; meId: string; onSent: () => void }) {
  const draftKey = parent ?? channel.id;
  const [body, setBody] = useState(() => drafts.get(draftKey) ?? "");
  const [files, setFiles] = useState<Up[]>([]);
  const [urgent, setUrgent] = useState(false);
  const [ack, setAck] = useState(false);
  const [asking, setAsking] = useState(false);
  const [dates, setDates] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [at, setAt] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  const count = useRef(0);
  const manages = channel.can_manage || (channel.kind === "dm" && people.find((p) => p.id === meId)?.role !== undefined && ["owner", "coordinator"].includes(people.find((p) => p.id === meId)?.role ?? ""));
  const others = people.filter((p) => p.id !== meId);

  useEffect(() => { drafts.set(draftKey, body); }, [draftKey, body]);
  useEffect(() => { const a = area.current; if (a) { a.style.height = "auto"; a.style.height = `${Math.min(a.scrollHeight + 2, 180)}px`; } }, [body]);

  const typed = (v: string) => {
    setBody(v);
    const upto = v.slice(0, area.current?.selectionStart ?? v.length);
    setAt(/(?:^|\s)@([^\s@][^@\n]{0,30}|)$/.exec(upto)?.[1] ?? null);
  };
  const options = at === null || channel.kind === "dm" ? [] : [
    ...(manages && "everyone".startsWith(at.toLowerCase()) ? [{ id: "all", name: "everyone", role: null }] : []),
    ...others.filter((p) => p.name.toLowerCase().split(" ").some((w) => w.startsWith(at.toLowerCase())) || p.name.toLowerCase().startsWith(at.toLowerCase())),
  ].slice(0, 6);
  const pick = (name: string) => {
    const a = area.current!;
    const pos = a.selectionStart;
    const start = body.slice(0, pos).lastIndexOf("@");
    const next = `${body.slice(0, start)}@${name} ${body.slice(pos)}`;
    setBody(next); setAt(null);
    requestAnimationFrame(() => { a.focus(); a.selectionStart = a.selectionEnd = start + name.length + 2; });
  };

  const addFiles = async (list: FileList | File[]) => {
    setError("");
    for (const f of Array.from(list).slice(0, MAX_FILES - files.length)) {
      const key = ++count.current;
      const fail = (e: string) => setFiles((x) => x.map((u) => (u.key === key ? { ...u, error: e } : u)));
      setFiles((x) => [...x, { key, name: f.name, size: f.size }]);
      if (!chatFileType(f.name)) { fail("This kind of file can't be sent."); continue; }
      if (f.size > MAX_CHAT_FILE) { fail("Over 25 MB. Share a Google Drive link instead."); continue; }
      const t = await chatPost<{ path: string; token: string }>("upload", { id: channel.id, name: f.name, size: f.size });
      if (!t.data) { fail(t.error ?? "The upload couldn't start."); continue; }
      const { error: e } = await createBrowserSupabase().storage.from(CHAT_BUCKET).uploadToSignedUrl(t.data.path, t.data.token, f, { contentType: chatFileType(f.name)! });
      if (e) fail("The upload failed. Try again."); else setFiles((x) => x.map((u) => (u.key === key ? { ...u, path: t.data!.path } : u)));
    }
  };

  const ready = files.filter((f) => f.path);
  const uploading = files.some((f) => !f.path && !f.error);
  const canSend = !busy && !uploading && (body.trim() !== "" || ready.length > 0) && (!asking || (dates.length > 0 && body.trim() !== ""));
  const send = async () => {
    if (!canSend || sending.current) return; // a double tap sends once
    sending.current = true; setBusy(true); setError("");
    const m = mentionedIn(body, others);
    const r = await chatPost("post", {
      id: channel.id, parent, body, mentions: m.ids, mentionAll: m.all && manages, urgent, ack,
      kind: asking ? "availability" : "text", dates: asking ? dates : [], files: ready.map((f) => ({ path: f.path, name: f.name })),
    });
    sending.current = false; setBusy(false);
    if (r.error) { setError(r.error); return; }
    setBody(""); setFiles([]); setUrgent(false); setAck(false); setAsking(false); setDates([]); setAt(null);
    onSent();
    area.current?.focus();
  };

  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(); }}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files); }}>
      {error && <p className="msg error" role="alert">{error}</p>}
      {options.length > 0 && (
        <ul className="at-list" role="listbox" aria-label="People">
          {options.map((p) => <li key={p.id}><button type="button" role="option" aria-selected="false" onPointerDown={(e) => { e.preventDefault(); pick(p.name); }}>@{p.name}</button></li>)}
        </ul>
      )}
      {files.length > 0 && (
        <ul className="up-list">
          {files.map((f) => <li key={f.key} className={f.error ? "bad" : undefined}><span>{f.name} <span className="small">{f.error ?? (f.path ? fileSize(f.size) : "Uploading…")}</span></span>
            <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((u) => u.key !== f.key))}>✕</button></li>)}
        </ul>
      )}
      {asking && (
        <div className="ask-dates">
          <label className="small">Add a date <input type="date" value="" onChange={(e) => { const v = e.target.value; if (v) setDates((d) => [...new Set([...d, v])].sort().slice(0, 31)); }} /></label>
          {dates.map((d) => <button key={d} type="button" className="chip on" aria-label={`Remove ${d}`} onClick={() => setDates((x) => x.filter((y) => y !== d))}>{new Date(`${d}T12:00:00`).toLocaleDateString([], { month: "short", day: "numeric" })} ✕</button>)}
          <p className="small">Everyone answers Yes, Maybe or No for each date.</p>
        </div>
      )}
      <div className="composer-row">
        <input ref={picker} type="file" multiple hidden accept={CHAT_ACCEPT} onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ""; }} />
        <button type="button" className="icon-btn" aria-label="Add a file" title="Add a file" onClick={() => picker.current?.click()}>
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
        <textarea ref={area} value={body} rows={1} maxLength={8000} enterKeyHint="enter"
          placeholder={asking ? "What is this for? For example: rehearsal dates" : parent ? "Write a reply" : `Message ${channel.kind === "dm" ? channel.name.split(" ")[0] : channel.name}`}
          aria-label={parent ? "Write a reply" : "Write a message"}
          onChange={(e) => typed(e.target.value)}
          onPaste={(e) => { const f = Array.from(e.clipboardData.files); if (f.length) { e.preventDefault(); void addFiles(f); } }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setAt(null);
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            if (options.length) { e.preventDefault(); pick(options[0].name); return; }
            if (window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); void send(); } // phones: Enter is a new line
          }} />
        <button type="submit" className="btn btn-inline send" disabled={!canSend}>{busy ? "Sending…" : "Send"}</button>
      </div>
      {manages && !parent && (
        <div className="composer-opts">
          <button type="button" className={`chip${urgent ? " on" : ""}`} aria-pressed={urgent} onClick={() => setUrgent(!urgent)}>Urgent</button>
          <button type="button" className={`chip${ack ? " on" : ""}`} aria-pressed={ack} onClick={() => setAck(!ack)}>Ask to confirm</button>
          <button type="button" className={`chip${asking ? " on" : ""}`} aria-pressed={asking} onClick={() => setAsking(!asking)}>Ask for availability</button>
        </div>
      )}
    </form>
  );
}
