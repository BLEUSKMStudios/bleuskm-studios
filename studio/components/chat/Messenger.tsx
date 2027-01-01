"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Channel, Person } from "@/lib/chat/rules";
import { messagePath } from "@/lib/chat/rules";
import { chatGet, go, onChat } from "./api";
import { Conversation } from "./Conversation";
import { AllChannels, ChannelList, Details, ForYou, NewConversation, Search, type ProductionOption } from "./Panels";
import { PhoneSetup, pushState } from "./PhoneSetup";

const PAGES: Record<string, string> = { "for-you": "For you", search: "Search", new: "New message", channels: "All channels", setup: "Phone and notifications" };
const Back = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <button type="button" className="icon-btn back" aria-label={label} onClick={onClick}>
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M12.5 4 6.5 10l6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </button>
);

export function Messenger({ meId, initial, productions, studioManager, emailHref, inviteHref }: {
  meId: string; initial: Channel[]; productions: ProductionOption[]; studioManager: boolean; emailHref: string | null; inviteHref: string | null;
}) {
  const path = usePathname();
  const query = useSearchParams();
  const [channels, setChannels] = useState(initial);
  const [people, setPeople] = useState<{ channel: string; list: Person[] }>({ channel: "", list: [] });
  const [todo, setTodo] = useState(0);
  const [nudge, setNudge] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  const [, , section, id] = path.split("/"); // /messages/c/<id> or /messages/<page>
  const channelId = section === "c" ? id ?? null : null;
  const page = section && section !== "c" && PAGES[section] ? section : null;
  const channel = channels.find((c) => c.id === channelId) ?? null;
  const thread = query.get("t");
  const details = query.get("d") === "1";

  const loadHome = useCallback(async () => {
    const [h, m] = await Promise.all([chatGet<Channel[]>("home"), chatGet<{ why: string }[]>("me")]);
    if (h.data) setChannels(h.data);
    if (m.data) setTodo(m.data.filter((x) => x.why === "todo").length);
  }, []);
  const loadPeople = useCallback(async () => {
    if (!channelId) return;
    const r = await chatGet<Person[]>("people", { id: channelId });
    if (r.data) setPeople({ channel: channelId, list: r.data });
  }, [channelId]);
  useEffect(() => { void loadHome(); void pushState().then((s) => setNudge((s === "off" || s === "install-first") && sessionStorage.getItem("chat-nudge") !== "0")); }, [loadHome]);
  useEffect(() => { void loadPeople(); }, [loadPeople]);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onChat((e) => { clearTimeout(t); t = setTimeout(() => { void loadHome(); if (e.t === "channels") void loadPeople(); }, 250); });
    return () => { off(); clearTimeout(t); };
  }, [loadHome, loadPeople]);
  // On phones the keyboard covers part of the screen: fit what's left.
  useEffect(() => {
    const v = window.visualViewport;
    if (!v) return;
    const fit = () => { root.current?.style.setProperty("--chat-vh", `${v.height}px`); if (v.scale === 1 && v.offsetTop > 0) window.scrollTo(0, 0); };
    fit(); v.addEventListener("resize", fit);
    return () => v.removeEventListener("resize", fit);
  }, []);

  const open = useCallback((c: string, t?: string) => { go(messagePath(c, t)); void loadHome(); }, [loadHome]);
  const listed = channelId !== null || page !== null;
  const here = people.channel === channelId ? people.list : [];
  const sub = channel && (channel.kind === "dm" ? "Direct message" : `${channel.production ? `${channel.production} · ` : ""}${here.length ? `${here.length} ${here.length === 1 ? "person" : "people"}` : ""}`);

  return (
    <div ref={root} className={`chat${listed ? " has-page" : ""}${channel && (thread || details) ? " has-side" : ""}`}>
      <div className="chat-list">
        <header className="chat-top">
          <h1>Messages</h1>
          <button type="button" className="btn btn-inline" onClick={() => go("/messages/new")}>New</button>
        </header>
        {emailHref && <nav className="subtabs" aria-label="Communications"><Link href="/messages" className="on" aria-current="page">Messages</Link><Link href={emailHref}>Email</Link></nav>}
        <nav className="chat-links" aria-label="Messages">
          <button type="button" className={`ch${page === "for-you" ? " on" : ""}`} onClick={() => go("/messages/for-you")}><span className="ch-name">For you</span>{todo > 0 && <span className="badge"><span className="sr-only">waiting: </span>{todo}</span>}</button>
          <button type="button" className={`ch${page === "search" ? " on" : ""}`} onClick={() => go("/messages/search")}><span className="ch-name">Search</span></button>
          {(studioManager || productions.length > 0) && <button type="button" className={`ch${page === "channels" ? " on" : ""}`} onClick={() => go("/messages/channels")}><span className="ch-name">All channels</span></button>}
          {inviteHref && <Link className="ch" href={inviteHref}><span className="ch-name">Invite people</span></Link>}
          <button type="button" className={`ch${page === "setup" ? " on" : ""}`} onClick={() => go("/messages/setup")}><span className="ch-name">Phone and notifications</span></button>
        </nav>
        {nudge && page !== "setup" && (
          <div className="nudge"><p>Get call times and messages on this device.</p>
            <div className="row-actions"><button type="button" className="btn btn-inline" onClick={() => go("/messages/setup")}>Set it up</button><button type="button" className="link-plain small" onClick={() => { sessionStorage.setItem("chat-nudge", "0"); setNudge(false); }}>Not now</button></div></div>
        )}
        <ChannelList channels={channels} current={channelId} open={open} />
        {channels.length === 0 && <p className="small" style={{ padding: "0 12px" }}>You aren&apos;t in any channels yet. You&apos;ll be added when you join a production.</p>}
      </div>

      <div className="chat-main">
        {page ? (
          <>
            <header className="chat-top"><Back label="Back to all messages" onClick={() => go("/messages")} /><h2>{PAGES[page]}</h2></header>
            <div className="cm-scroll">
              {page === "for-you" && <ForYou open={open} />}
              {page === "search" && <Search open={open} />}
              {page === "new" && <NewConversation productions={productions} studioManager={studioManager} open={open} />}
              {page === "channels" && <AllChannels open={open} productions={productions} />}
              {page === "setup" && <PhoneSetup />}
            </div>
          </>
        ) : channel ? (
          <>
            <header className="chat-top">
              <Back label="Back to all messages" onClick={() => go("/messages")} />
              <div className="chat-title"><h2>{channel.name}</h2><p className="small">{sub}</p></div>
              <button type="button" className="chip" aria-pressed={details} onClick={() => go(details ? messagePath(channel.id) : `${messagePath(channel.id)}?d=1`)}>Details</button>
            </header>
            <Conversation key={channel.id} channel={channel} people={here} meId={meId} onThread={(t) => go(messagePath(channel.id, t))} onRead={loadHome} />
          </>
        ) : channelId ? (
          <div className="empty-state"><h3>This conversation isn&apos;t available</h3><p className="small">You may have been removed from it, or it was archived.</p><p><button type="button" className="chip" onClick={() => go("/messages")}>Back to all messages</button></p></div>
        ) : (
          <div className="empty-state chat-hello"><h3>Choose a conversation</h3><p className="small">Channels, production updates and direct messages are on the left.</p></div>
        )}
      </div>

      {channel && (thread || details) && (
        <aside className="chat-side" aria-label={thread ? "Replies" : "Details"}>
          <header className="chat-top"><Back label={`Back to ${channel.name}`} onClick={() => go(messagePath(channel.id))} /><div className="chat-title"><h2>{thread ? "Replies" : "Details"}</h2><p className="small">{channel.name}</p></div>
            <button type="button" className="icon-btn side-close" aria-label="Close" onClick={() => go(messagePath(channel.id))}>✕</button></header>
          {thread ? <Conversation key={thread} channel={channel} people={here} meId={meId} thread={thread} onRead={loadHome} />
            : <Details key={channel.id} channel={channel} meId={meId} people={here} reloadPeople={loadPeople} onThread={(t) => go(messagePath(channel.id, t))} onGone={() => { go("/messages"); void loadHome(); }} />}
        </aside>
      )}
    </div>
  );
}
