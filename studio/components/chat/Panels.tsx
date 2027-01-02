"use client";

import { useCallback, useEffect, useState } from "react";
import { ROLE_LABEL, fileSize, groupChannels, type Channel, type Found, type Managed, type Message, type Person, type SharedFile } from "@/lib/chat/rules";
import { chatGet, chatPost, onChat } from "./api";
import { MessageItem, dayLabel } from "./MessageItem";

export type ProductionOption = { id: string; title: string; departments: string[] };

function useLoad<T>(v: string, q: Record<string, string | null | undefined> = {}, live = false): [T | null, () => void, string] {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const key = JSON.stringify(q);
  const load = useCallback(() => { void chatGet<T>(v, JSON.parse(key) as Record<string, string>).then((r) => { if (r.error) setError(r.error); else { setError(""); setData(r.data ?? null); } }); }, [v, key]);
  useEffect(load, [load]);
  useEffect(() => (live ? onChat(load) : undefined), [live, load]);
  return [data, load, error];
}

function PersonPicker({ people, picked, onPick, one }: { people: Person[]; picked: string[]; onPick: (ids: string[]) => void; one?: boolean }) {
  const [q, setQ] = useState("");
  const shown = people.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="pick">
      <label className="field"><span>{one ? "Who do you want to message?" : "People"}</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" autoComplete="off" /></label>
      <ul className="pick-list">
        {shown.map((p) => (
          <li key={p.id}>
            {one ? <button type="button" className="pick-row" onClick={() => onPick([p.id])}><span>{p.name}</span><span className="small">{p.role ? ROLE_LABEL[p.role] : ""}</span></button>
              : <label className="pick-row"><input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => onPick(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} /><span>{p.name}</span><span className="small">{p.role ? ROLE_LABEL[p.role] : ""}</span></label>}
          </li>
        ))}
        {shown.length === 0 && <li className="small">Nobody by that name.</li>}
      </ul>
    </div>
  );
}

/** Start a direct message, a private group or (for managers) a channel. */
export function NewConversation({ productions, studioManager, open }: { productions: ProductionOption[]; studioManager: boolean; open: (id: string) => void }) {
  const managesSomething = studioManager || productions.length > 0;
  const [what, setWhat] = useState<"dm" | "group" | "channel">("dm");
  const [contacts, , loadError] = useLoad<Person[]>("contacts");
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [production, setProduction] = useState(productions[0]?.id ?? "");
  const [type, setType] = useState(productions[0] ? "production" : "network");
  const [department, setDepartment] = useState("");
  const [managersOnly, setManagersOnly] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const finish = async (p: Promise<{ data?: string; error?: string }>) => {
    setBusy(true); setError("");
    const r = await p;
    setBusy(false);
    if (r.data) open(r.data); else setError(r.error ?? "That didn't work. Try again.");
  };
  const departments = productions.find((p) => p.id === production)?.departments ?? [];
  return (
    <div className="chat-page">
      <div className="seg" role="group" aria-label="What to start">
        <button type="button" className={`chip${what === "dm" ? " on" : ""}`} aria-pressed={what === "dm"} onClick={() => setWhat("dm")}>Direct message</button>
        <button type="button" className={`chip${what === "group" ? " on" : ""}`} aria-pressed={what === "group"} onClick={() => setWhat("group")}>Private group</button>
        {managesSomething && <button type="button" className={`chip${what === "channel" ? " on" : ""}`} aria-pressed={what === "channel"} onClick={() => setWhat("channel")}>Channel</button>}
      </div>
      {(error || loadError) && <p className="msg error" role="alert">{error || loadError}</p>}
      {what === "dm" && contacts && <PersonPicker one people={contacts} picked={[]} onPick={([id]) => finish(chatPost<string>("dm", { user: id }))} />}
      {what === "group" && contacts && (
        <form onSubmit={(e) => { e.preventDefault(); void finish(chatPost<string>("group", { name, users: picked })); }}>
          <label className="field"><span>Group name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></label>
          <PersonPicker people={contacts} picked={picked} onPick={setPicked} />
          <button className="btn btn-inline" type="submit" disabled={busy || !name.trim() || !picked.length}>{busy ? "Starting…" : "Start group"}</button>
        </form>
      )}
      {what === "channel" && (
        <form onSubmit={(e) => {
          e.preventDefault();
          void finish(chatPost<string>("channel", { type, name: name || department, topic, production: type === "network" || type === "team" || type === "admin" ? null : production, department, managersOnly }));
        }}>
          <label className="field"><span>Who is it for?</span>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              {productions.length > 0 && <><option value="production">Everyone on a production</option><option value="cast">The cast of a production</option><option value="crew">The crew of a production</option>
                <option value="department">A department of a production</option><option value="invited">Chosen people on a production</option></>}
              {studioManager && <><option value="team">The studio team (chosen people)</option><option value="network">The creative network (chosen people)</option><option value="admin">Private administration (chosen people)</option></>}
            </select></label>
          {!["network", "team", "admin"].includes(type) && (
            <label className="field"><span>Production</span><select value={production} onChange={(e) => setProduction(e.target.value)}>{productions.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
          )}
          {type === "department" && (
            <label className="field"><span>Department</span><input list="chat-departments" value={department} onChange={(e) => setDepartment(e.target.value)} maxLength={80} required />
              <datalist id="chat-departments">{departments.map((d) => <option key={d} value={d} />)}</datalist>
              <span className="hint">Crew with this department on the roster join automatically.</span></label>
          )}
          <label className="field"><span>Channel name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={department} required={type !== "department"} /></label>
          <label className="field"><span>What it&apos;s for (optional)</span><input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={300} /></label>
          <label className="check"><input type="checkbox" checked={managersOnly} onChange={(e) => setManagersOnly(e.target.checked)} /> Only the production office can post (others can reply)</label>
          <button className="btn btn-inline" type="submit" disabled={busy}>{busy ? "Creating…" : "Create channel"}</button>
        </form>
      )}
    </div>
  );
}

/** Everything waiting for this person: confirmations, availability and mentions. */
export function ForYou({ open }: { open: (channel: string, thread?: string) => void }) {
  const [list, load, error] = useLoad<Found[]>("me", {}, true);
  if (error) return <div className="chat-page"><p className="msg error">{error}</p></div>;
  if (!list) return <div className="chat-page"><p className="small">Loading…</p></div>;
  const todo = list.filter((m) => m.why === "todo");
  const at = list.filter((m) => m.why === "mention");
  const row = (m: Found) => <MessageItem key={m.id} m={m} onChanged={load} onThread={(id) => open(m.channel_id, m.parent_id ?? id)}
    where={<><button type="button" className="link-plain" onClick={() => open(m.channel_id)}>{m.production ? `${m.production} · ` : ""}{m.channel}</button> · {dayLabel(m.created_at)}</>} />;
  return (
    <div className="chat-page">
      <h2>Waiting for you</h2>
      {todo.length ? <ol className="cm-list boxed">{todo.map(row)}</ol> : <p className="small">Nothing to confirm. You&apos;re all caught up.</p>}
      <h2>Mentions</h2>
      {at.length ? <ol className="cm-list boxed">{at.map(row)}</ol> : <p className="small">When someone writes @ and your name, it shows here.</p>}
    </div>
  );
}

export function Search({ open }: { open: (channel: string, thread?: string) => void }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (q.trim().length < 2) { setFound(null); return; }
    let on = true;
    const t = setTimeout(async () => { const r = await chatGet<Found[]>("search", { q }); if (on) { setFound(r.data ?? []); setError(r.error ?? ""); } }, 300);
    return () => { on = false; clearTimeout(t); };
  }, [q]);
  return (
    <div className="chat-page">
      <label className="field"><span>Search your messages and files</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} autoFocus maxLength={100} placeholder="A word, a name or a file" /></label>
      {error && <p className="msg error">{error}</p>}
      {found && <p className="small" role="status">{found.length === 0 ? "Nothing found." : found.length === 50 ? "The 50 newest matches" : `${found.length} found`}</p>}
      <ol className="cm-list boxed">{found?.map((m) => <MessageItem key={m.id} m={m} onChanged={() => {}} onThread={(id) => open(m.channel_id, m.parent_id ?? id)} where={<>{m.production ? `${m.production} · ` : ""}{m.channel} · {dayLabel(m.created_at)}</>} />)}</ol>
    </div>
  );
}

/** About this conversation: people, pinned messages, files, notifications and settings. */
export function Details({ channel, meId, people, reloadPeople, onThread, onGone }: {
  channel: Channel; meId: string; people: Person[]; reloadPeople: () => void; onThread: (id: string) => void; onGone: () => void;
}) {
  const [pins] = useLoad<Message[]>("pins", { id: channel.id }, true);
  const [files] = useLoad<SharedFile[]>("files", { id: channel.id });
  const [notify, setNotify] = useState(channel.notify);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const isTalk = channel.kind === "dm";
  const remove = async (p: Person, leave = false) => {
    if (!window.confirm(leave ? `Leave ${channel.name}?` : `Remove ${p.name} from ${channel.name}? They stop seeing it straight away.`)) return;
    const r = await chatPost("remove", { id: channel.id, user: p.id });
    if (r.error) setError(r.error); else if (leave) onGone(); else reloadPeople();
  };
  return (
    <div className="cm-scroll details">
      {channel.topic && <p className="lead-line">{channel.topic}</p>}
      {error && <p className="msg error" role="alert">{error}</p>}
      <label className="field"><span>Notify me about</span>
        <select value={notify} onChange={async (e) => { const v = e.target.value as Channel["notify"]; setNotify(v); const r = await chatPost("notify", { id: channel.id, level: v }); if (r.error) setError(r.error); }}>
          <option value="all">All messages</option><option value="mentions">Only mentions and replies to me</option><option value="muted">Nothing (muted)</option>
        </select>
        <span className="hint">Urgent posts and requests to confirm always reach you.</span></label>

      <h3>Pinned</h3>
      {pins?.length ? <ul className="plain-list">{pins.map((m) => <li key={m.id}><button type="button" className="link-plain pin" onClick={() => onThread(m.id)}><strong>{m.author}</strong> {m.body.slice(0, 140) || m.files[0]?.name}</button></li>)}</ul> : <p className="small">No pinned messages.</p>}

      <h3>Files</h3>
      {files?.length ? <ul className="plain-list">{files.slice(0, 30).map((f) => <li key={f.id}><a className="link" href={`/messages/file/${f.id}`} target="_blank" rel="noreferrer">{f.name}</a> <span className="small">{fileSize(f.size)} · {f.by}</span></li>)}</ul> : <p className="small">No files yet.</p>}

      {!isTalk && (
        <>
          <div className="row-between"><h3>People ({people.length})</h3>{channel.can_manage && <button type="button" className="chip" onClick={() => setAdding(!adding)}>{adding ? "Done" : "Add people"}</button>}</div>
          {adding && <AddPeople channel={channel.id} onAdded={reloadPeople} />}
          <ul className="plain-list">{people.map((p) => (
            <li key={p.id} className="row-between"><span>{p.name}{p.id === meId ? " (you)" : ""}<span className="small block">{p.position ?? (p.role ? ROLE_LABEL[p.role] : "")}</span></span>
              {channel.can_manage && p.id !== meId && p.role !== "owner" && <button type="button" className="link-plain small" onClick={() => remove(p)}>Remove</button>}
              {channel.kind === "group" && p.id === meId && <button type="button" className="link-plain small" onClick={() => remove(p, true)}>Leave</button>}</li>
          ))}</ul>
        </>
      )}
      {channel.can_manage && <ChannelSettings c={{ ...channel, archived: false }} onSaved={(gone) => { if (gone) onGone(); }} />}
    </div>
  );
}

function AddPeople({ channel, onAdded }: { channel: string; onAdded: () => void }) {
  const [people, load, loadError] = useLoad<Person[]>("addable", { id: channel });
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState("");
  if (!people) return <p className="small">{loadError || "Loading…"}</p>;
  if (!people.length) return <p className="small">Everyone who may be in this channel already is. To bring in someone new, invite them to the production first.</p>;
  return (
    <div className="add-people">
      <PersonPicker people={people} picked={picked} onPick={setPicked} />
      {error && <p className="msg error">{error}</p>}
      <button type="button" className="btn btn-inline" disabled={!picked.length} onClick={async () => { const r = await chatPost<number>("add", { id: channel, users: picked }); if (r.error) setError(r.error); else { setPicked([]); load(); onAdded(); } }}>Add {picked.length || ""}</button>
    </div>
  );
}

function ChannelSettings({ c, onSaved }: { c: { id: string; name: string; topic: string | null; posting: string; archived: boolean; kind: string }; onSaved: (archived: boolean) => void }) {
  const [name, setName] = useState(c.name);
  const [topic, setTopic] = useState(c.topic ?? "");
  const [only, setOnly] = useState(c.posting === "managers");
  const [note, setNote] = useState<{ error?: string; done?: string }>({});
  const save = async (archived: boolean) => {
    const r = await chatPost("update", { id: c.id, name, topic, managersOnly: only, archived });
    setNote(r.error ? { error: r.error } : { done: archived ? "Archived." : "Saved." });
    if (!r.error) onSaved(archived);
  };
  return (
    <details className="settings-fold"><summary className="link">{c.kind === "group" ? "Group settings" : "Channel settings"}</summary>
      <form onSubmit={(e) => { e.preventDefault(); void save(false); }}>
        <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></label>
        <label className="field"><span>What it&apos;s for</span><input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={300} /></label>
        {c.kind !== "group" && <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Only the production office can post (others can reply)</label>}
        {note.error && <p className="msg error">{note.error}</p>}{note.done && <p className="msg" role="status">{note.done}</p>}
        <div className="row-actions"><button className="btn btn-inline" type="submit">{c.archived ? "Save and bring back" : "Save"}</button>
          {!c.archived && <button className="btn btn-inline btn-quiet" type="button" onClick={() => { if (window.confirm(`Archive ${c.name}? It disappears from everyone's list. Messages are kept, and you can bring it back from All channels.`)) void save(true); }}>Archive</button>}</div>
      </form>
    </details>
  );
}

/** Managers: every channel they run, by production, including archived ones. */
export function AllChannels({ open, productions }: { open: (id: string) => void; productions: ProductionOption[] }) {
  const [list, load, error] = useLoad<Managed[]>("managed", {}, true);
  const [note, setNote] = useState("");
  if (!list) return <div className="chat-page"><p className="small">{error || "Loading…"}</p></div>;
  const without = productions.filter((p) => !list.some((c) => c.production_id === p.id));
  const groups = [...new Set(list.map((c) => c.production ?? "Studio"))];
  return (
    <div className="chat-page">
      <p className="small">People join a production&apos;s channels automatically when they accept their invitation, and leave them when their access to the production ends.</p>
      {note && <p className="msg error">{note}</p>}
      {without.length > 0 && <p className="row-actions">{without.map((p) => <button key={p.id} type="button" className="chip" onClick={async () => { const r = await chatPost("setup", { production: p.id }); setNote(r.error ?? ""); load(); }}>Set up channels for {p.title}</button>)}</p>}
      {groups.map((g) => (
        <section key={g}><h2>{g}</h2>
          <ul className="plain-list">{list.filter((c) => (c.production ?? "Studio") === g).map((c) => (
            <li key={c.id}>
              <div className="row-between"><span><strong>{c.name}</strong>{c.archived && <span className="tag tag-sm">Archived</span>}<span className="small block">{c.members} {c.members === 1 ? "person" : "people"}{c.topic ? ` · ${c.topic}` : ""}</span></span>
                {c.joined && !c.archived && <button type="button" className="chip" onClick={() => open(c.id)}>Open</button>}</div>
              {(c.archived || !c.joined) && <ChannelSettings c={c} onSaved={load} />}
            </li>))}
          </ul></section>
      ))}
    </div>
  );
}

export function ChannelList({ channels, current, open }: { channels: Channel[]; current: string | null; open: (id: string) => void }) {
  return (
    <>
      {groupChannels(channels).map((g) => (
        <section key={g.key} className="ch-group" aria-label={g.label}>
          <h2>{g.label}</h2>
          <ul>{g.channels.map((c) => (
            <li key={c.id}>
              <a href={`/messages/c/${c.id}`} className={`ch${c.id === current ? " on" : ""}${c.unread ? " unread" : ""}${c.notify === "muted" ? " muted" : ""}`} aria-current={c.id === current ? "page" : undefined}
                onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); open(c.id); }}>
                <span className="ch-mark" aria-hidden="true">{c.kind === "dm" ? c.name.slice(0, 1).toUpperCase() : c.kind === "group" ? "◦" : c.posting === "managers" ? "!" : "#"}</span>
                <span className="ch-name">{c.name}</span>
                {c.unread > 0 && <span className={`badge${c.mentioned || c.kind === "dm" ? "" : " quiet"}`}><span className="sr-only">unread: </span>{c.unread > 99 ? "99+" : c.unread}</span>}
              </a>
            </li>))}
          </ul>
        </section>
      ))}
    </>
  );
}
