import Link from "next/link";
import { loadSession } from "@/lib/auth/session";
import { formatDay } from "@/lib/hub/dates";
import { formatStudioTime } from "@/lib/hub/casting-core";
import { SHAREABLE_DOCS, messagePath, type Channel, type Found } from "@/lib/chat/rules";
import { ShareForm } from "./ShareForm";

type Row = Record<string, unknown> & { id: string };
const clock = (t: unknown) => {
  const [h, m] = String(t).split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/** Posts this call sheet, date or document to a channel, and shows who has confirmed it. */
export async function SharePanel({ table, row }: { table: "call_sheets" | "schedule_events" | "documents"; row: Row }) {
  if (table === "documents" && (!SHAREABLE_DOCS.includes(String(row.category)) || row.source === "contract" || !(row.storage_path || row.drive_url))) return null;
  const { supabase } = await loadSession();
  const [home, shared] = await Promise.all([supabase.rpc("chat_home"), supabase.rpc("chat_shared", { p_table: table, p_id: row.id })]);
  if (home.error) return null; // messaging isn't switched on in this database yet
  const channels = ((home.data ?? []) as Channel[]).filter((c) => c.can_manage && c.kind !== "dm" && c.kind !== "group" && (!row.production_id || c.production_id === row.production_id));
  const posts = (shared.data ?? []) as Found[];
  const title = String(row.title ?? "");
  const day = row.starts_on ? `${formatDay(String(row.starts_on))}${row.ends_on ? ` to ${formatDay(String(row.ends_on))}` : ""}` : String(row.date_label ?? "date to be confirmed");
  const text = table === "call_sheets"
    ? `${posts.length ? "Updated call sheet" : "Call sheet"}${row.shoot_date ? ` for ${formatDay(String(row.shoot_date))}` : ""}. Please open it, check your call time and confirm.`
    : table === "schedule_events"
      ? `${row.status === "cancelled" ? "Cancelled" : posts.length ? "Schedule change" : "On the schedule"}: ${title}, ${day}${row.start_time ? ` at ${clock(row.start_time)}` : ""}.`
      : `${title}${row.storage_path ? "" : `\n${String(row.drive_url)}`}`;
  return (
    <section className="panel">
      <h2>Post to a channel</h2>
      {channels.length
        ? <ShareForm table={table} id={row.id} ack={table !== "documents"} text={text} key={posts.length}
            channels={channels.map((c) => ({ id: c.id, name: c.production ? `${c.production} · ${c.name}` : c.name }))} />
        : <p className="small">This production has no channels yet. Set them up in <Link className="link" href="/messages/channels">Messages</Link>.</p>}
      {posts.length > 0 && (
        <ul className="plain">
          {posts.map((p) => (
            <li key={p.id}>
              <Link className="link" href={messagePath(p.channel_id, p.id)}>{p.channel}</Link>{" "}
              <span className="small">· {formatStudioTime(p.created_at)}{p.ack_required ? ` · ${p.ack_count} of ${p.ack_total} confirmed` : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
