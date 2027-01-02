import Link from "next/link";
import { loadSession } from "@/lib/auth/session";
import { dbCheck } from "@/lib/hub/data";
import { STATUS_LABEL, STATUS_TONE, effectiveStatus } from "@/lib/contracts/data";
import { formatStudioTime } from "@/lib/hub/casting-core";
import type { Row } from "@/lib/hub/module-data";

const NONE = "00000000-0000-0000-0000-000000000000";

/** On a roster entry: the next steps for this person, and the agreements and materials already sent. */
export async function RosterPanels({ row }: { row: Row }) {
  const { supabase, me } = await loadSession();
  const { data: entry } = await supabase.from("production_team").select("application_id").eq("id", row.id).maybeSingle();
  const app = (entry?.application_id as string | null) ?? NONE;
  // Agreements and packages show only to people with Documents access (the database decides).
  const [{ data: agreements }, { data: packages }, canSend, canEmail] = await Promise.all([
    supabase.from("contract_requests").select("id, template_key, status, expires_at, signed_at, sent_at, created_at").or(`team_id.eq.${row.id},application_id.eq.${app}`).order("created_at", { ascending: false }).limit(50),
    supabase.from("onboarding_packages").select("id, subject, status, sent_at, acknowledged_at, created_at").or(`team_id.eq.${row.id},application_id.eq.${app}`).order("created_at", { ascending: false }).limit(50),
    dbCheck(row.production_id, "documents", "edit"),
    dbCheck(row.production_id, "communications", "edit"),
  ]);
  const manager = !!me && (me.role === "owner" || me.role === "coordinator");
  const list = [...(agreements ?? []), ...(packages ?? [])];
  if (!canSend && !canEmail && !manager && !list.length) return null;
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Agreements and onboarding</h2>
        <span className="row-actions">
          {canSend && <Link className="btn btn-inline" href={`/contracts/new?team=${row.id}`}>Send agreement</Link>}
          {canSend && <Link className="btn btn-inline btn-quiet" href={`/onboarding/new?team=${row.id}`}>Send materials</Link>}
          {canEmail && <Link className="btn btn-inline btn-quiet" href={`/communications/team?production=${row.production_id}&person=${row.id}`}>Email</Link>}
          {manager && <Link className="btn btn-inline btn-quiet" href={`/people/invite?team=${row.id}`}>Invite to Studio OS</Link>}
        </span>
      </div>
      {list.length === 0 && <p className="small">Nothing sent yet.</p>}
      <ul className="plain">
        {(agreements ?? []).map((g) => {
          const st = effectiveStatus(g as never);
          return (
            <li key={g.id as string}>Agreement: <Link className="link" href={`/contracts/${g.id}`}>{String(g.template_key).replace(/_/g, " ")}</Link>{" "}
              <span className={`tag tag-sm tone-${STATUS_TONE[st]}`}>{STATUS_LABEL[st]}</span>{" "}
              <span className="small">{formatStudioTime((g.signed_at ?? g.sent_at ?? g.created_at) as string)}</span></li>
          );
        })}
        {(packages ?? []).map((k) => (
          <li key={k.id as string}>Materials: <Link className="link" href={`/onboarding/${k.id}`}>{k.subject as string}</Link>{" "}
            <span className="tag tag-sm">{k.status === "acknowledged" ? "confirmed received" : k.status as string}</span>{" "}
            <span className="small">{formatStudioTime((k.acknowledged_at ?? k.sent_at ?? k.created_at) as string)}</span></li>
        ))}
      </ul>
    </section>
  );
}
