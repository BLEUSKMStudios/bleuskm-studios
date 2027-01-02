import Link from "next/link";
import { loadSession } from "@/lib/auth/session";
import { hubContext } from "@/lib/hub/data";
import { holdsSection } from "@/lib/hub/nav";
import { formatStudioTime } from "@/lib/hub/casting-core";
import { NoAccess, PageHead } from "@/components/hub/Page";

export const metadata = { title: "Onboarding materials · BLEUSKM Studio OS" };

const LABEL: Record<string, [string, string]> = { draft: ["Not sent", "muted"], sent: ["Sent", "info"], opened: ["Opened", "warn"], acknowledged: ["Confirmed", "good"], cancelled: ["Cancelled", "muted"] };

// Every package of materials sent, so outstanding confirmations can be followed up.
export default async function OnboardingList() {
  const { me, grants, productions } = await hubContext();
  if (!me.isOwner && !holdsSection(grants, "documents")) return <NoAccess what="onboarding materials" />;
  const { supabase } = await loadSession();
  const { data } = await supabase.from("onboarding_packages").select("id, production_id, recipient_name, recipient_email, subject, status, sent_at, opened_at, acknowledged_at, require_ack").neq("status", "cancelled").order("created_at", { ascending: false }).limit(300);
  const title = new Map(productions.map((p) => [p.id, p.title]));
  const waiting = (r: { status: string; require_ack: boolean }) => r.require_ack && ["sent", "opened"].includes(r.status);
  const rows = [...(data ?? [])].sort((a, b) => Number(waiting(b as never)) - Number(waiting(a as never)));
  return (
    <>
      <PageHead title="Onboarding materials" lead="Scripts, guides and schedules sent to cast and crew. People who still need to confirm are first." />
      <section className="panel">
        {rows.length === 0 ? <div className="empty-state"><p className="small">Nothing sent yet. Open an applicant or a roster member and choose Send materials.</p></div> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Person</th><th>Production</th><th>Materials</th><th>Status</th><th>Sent</th></tr></thead>
            <tbody>{rows.map((r) => {
              const [label, tone] = LABEL[r.status as string] ?? [r.status as string, "muted"];
              return (
                <tr key={r.id as string}>
                  <th scope="row"><Link href={`/onboarding/${r.id}`}>{r.recipient_name as string}</Link><span className="small block">{r.recipient_email as string}</span></th>
                  <td>{title.get(r.production_id as string) ?? ""}</td><td>{r.subject as string}</td>
                  <td><span className={`tag tone-${tone}`}>{label}</span></td><td className="nowrap small">{formatStudioTime(r.sent_at as string | null)}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
