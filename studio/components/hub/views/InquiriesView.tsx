import Link from "next/link";
import { loadSession } from "@/lib/auth/session";
import { dbCheck } from "@/lib/hub/data";
import { formatStudioTime } from "@/lib/hub/casting-core";
import { setInquiryHandled } from "@/lib/hub/inquiry-actions";
import { ActionForm } from "@/components/hub/ActionForm";
import type { WorkspaceSearch } from "@/components/hub/WorkspaceView";

type Row = { id: string; kind: string; full_name: string | null; email: string | null; contact_id: string | null; payload: Record<string, unknown>; received_at: string; handled_at: string | null };

/** Project and client inquiries from the website: read, reply, mark handled. */
export async function InquiriesView({ search, listHref }: { search: WorkspaceSearch; listHref: string }) {
  const { supabase } = await loadSession();
  const done = search.status === "handled";
  let q = supabase.from("intake_submissions").select("id, kind, full_name, email, contact_id, payload, received_at, handled_at").in("kind", ["inquiry", "client_inquiry"]).neq("status", "spam");
  q = done ? q.not("handled_at", "is", null) : q.is("handled_at", null);
  const [{ data, error }, canEdit, canEmail] = await Promise.all([q.order("received_at", { ascending: false }).limit(200), dbCheck(null, "contacts", "edit"), dbCheck(null, "communications", "edit")]);
  if (error) return <p className="msg error" role="alert">Inquiries couldn&apos;t be loaded. Refresh to try again.</p>;
  const rows = (data ?? []) as Row[];
  return (
    <>
      <div className="seg" style={{ marginBottom: 12 }}>
        <Link className={`chip${done ? "" : " on"}`} href={listHref}>To handle</Link>
        <Link className={`chip${done ? " on" : ""}`} href={`${listHref}&status=handled`}>Handled</Link>
      </div>
      {rows.length === 0 && <div className="empty-state"><p className="small">{done ? "Nothing handled yet." : "No inquiries waiting. New ones from the website's contact form appear here."}</p></div>}
      {rows.map((r) => (
        <section key={r.id} className="panel" data-testid="inquiry">
          <div className="panel-head">
            <h2>{r.contact_id ? <Link href={`/contacts/${r.contact_id}`}>{r.full_name || r.email}</Link> : r.full_name || r.email}</h2>
            <span className="small">{r.kind === "client_inquiry" ? "Client inquiry" : "Project inquiry"} · {formatStudioTime(r.received_at)}</span>
          </div>
          <dl className="facts">
            <dt>Email</dt><dd>{r.email}</dd>
            {Object.entries(r.payload ?? {}).filter(([, v]) => v !== null && v !== "").slice(0, 20).map(([k, v]) => <FactRow key={k} k={k} v={v} />)}
          </dl>
          <div className="actions-row">
            {canEmail && r.contact_id && <Link className="btn btn-inline" href={`/communications/compose?contact=${r.contact_id}&from=clients&template=${done ? "inquiry_follow_up" : "inquiry_reply"}`}>{done ? "Follow up" : "Reply"}</Link>}
            {canEdit && <ActionForm action={setInquiryHandled} fields={{ id: r.id, handled: done ? "0" : "1" }} label={done ? "Open again" : "Mark handled"} busy="Saving…" quiet />}
          </div>
        </section>
      ))}
    </>
  );
}

function FactRow({ k, v }: { k: string; v: unknown }) {
  return <><dt>{k.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase())}</dt><dd style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{String(v)}</dd></>;
}
