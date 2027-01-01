"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { follows, mergeHistory, type Channel, type Message, type Person } from "@/lib/chat/rules";
import { chatGet, chatPost, onChat } from "./api";
import { Composer } from "./Composer";
import { MessageItem, dayLabel } from "./MessageItem";

const PAGE = 50;

/** One channel's messages, or one message with its replies. */
export function Conversation({ channel, people, meId, thread, onThread, onRead }: {
  channel: Channel; people: Person[]; meId: string; thread?: string; onThread?: (id: string) => void; onRead?: () => void;
}) {
  const [list, setList] = useState<Message[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [since] = useState(channel.last_read_at); // where "New" starts, fixed while this is open
  const scroller = useRef<HTMLDivElement>(null);
  const bottom = useRef(true);
  const busy = useRef(false);
  const again = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    const r = await chatGet<Message[]>("history", { id: channel.id, t: thread });
    busy.current = false;
    if (r.error) setError(r.error);
    else if (r.data) {
      const data = r.data;
      setError("");
      setList((old) => mergeHistory(old ?? [], data, thread ? 200 : PAGE));
      setMore((was) => was || (!thread && data.length === PAGE));
      if (document.visibilityState === "visible") { await chatPost("read", { id: channel.id }); window.dispatchEvent(new Event("studio-read")); onRead?.(); }
    }
    if (again.current) { again.current = false; void load(); }
  }, [channel.id, thread, onRead]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => onChat((e) => { if (e.t === "wake" || (e.t === "message" && e.c === channel.id)) void load(); }), [channel.id, load]);

  useLayoutEffect(() => { const s = scroller.current; if (s && bottom.current) s.scrollTop = s.scrollHeight; }, [list]);
  const earlier = async () => {
    const s = scroller.current!;
    const r = await chatGet<Message[]>("history", { id: channel.id, before: list![0].created_at });
    if (!r.data) return;
    const from = s.scrollHeight - s.scrollTop;
    bottom.current = false;
    setList((old) => [...[...r.data!].reverse(), ...(old ?? [])]);
    setMore(r.data.length === PAGE);
    requestAnimationFrame(() => { s.scrollTop = s.scrollHeight - from; });
  };

  const firstNew = list?.find((m) => !thread && !m.mine && m.created_at > since)?.id;
  const canPin = channel.can_manage || channel.kind === "dm" || channel.kind === "group";
  return (
    <>
      <div className="cm-scroll" ref={scroller} onScroll={(e) => { const s = e.currentTarget; bottom.current = s.scrollHeight - s.scrollTop - s.clientHeight < 80; }}
        onLoadCapture={() => { const s = scroller.current; if (s && bottom.current) s.scrollTop = s.scrollHeight; }}>
        {error && <p className="msg error" role="alert">{error}</p>}
        {!list && !error && <div className="skeleton" aria-busy="true" aria-label="Loading messages"><div /><div /><div /></div>}
        {more && list && <p className="cm-more"><button type="button" className="chip" onClick={earlier}>Earlier messages</button></p>}
        {list?.length === 0 && (
          <div className="empty-state"><h3>{channel.kind === "dm" ? `Say hello to ${channel.name.split(" ")[0]}` : "No messages yet"}</h3>
            <p className="small">{channel.can_post ? "Messages here are private to the people in this conversation." : "Updates from the production office will appear here."}</p></div>
        )}
        <ol className="cm-list" aria-live="polite" aria-relevant="additions">
          {list?.map((m, i) => {
            const prev = list[i - 1];
            const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
            return (
              <Fragment key={m.id}>
                {newDay && <li className="cm-day-line"><span>{dayLabel(m.created_at)}</span></li>}
                {m.id === firstNew && <li className="cm-new-line"><span>New</span></li>}
                <MessageItem m={m} compact={!newDay && m.id !== firstNew && follows(prev, m)} manage={channel.can_manage} canPin={canPin && !thread} inThread={!!thread} onThread={onThread} onChanged={load} />
                {thread && i === 0 && list.length > 1 && <li className="cm-day-line"><span>{list.length - 1} {list.length === 2 ? "reply" : "replies"}</span></li>}
              </Fragment>
            );
          })}
        </ol>
      </div>
      {channel.can_post || (thread && channel.kind !== "dm")
        ? <Composer key={thread ?? channel.id} channel={channel} people={people} parent={thread} meId={meId} onSent={() => { bottom.current = true; void load(); }} />
        : <p className="composer-off small">{channel.kind === "dm" ? "You can't write to this person any more." : "Only the production office posts here. You can reply to any message."}</p>}
    </>
  );
}
