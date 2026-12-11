import Link from "next/link";
import { agents, outputs, tasks } from "@/lib/collective/data";
import { KIND_LABEL, LINE_LABEL, OUTPUT_STATUS, statusOf, TASK_STATUS } from "@/lib/collective/rules";
import { LocalTime } from "@/components/hub/LocalTime";
import { PageHead } from "@/components/hub/Page";

export const metadata = { title: "Approval Inbox · Agent HQ" };
export const dynamic = "force-dynamic";

// One owner-only inbox for everything the Collective needs from the director:
// proposals to accept or reject, questions, and plans over the cost threshold.
export default async function Inbox() {
  const [pending, decided, asks, agentList] = await Promise.all([
    outputs({ status: ["pending", "duplicate"], limit: 200 }),
    outputs({ status: ["accepted", "edited_accepted", "rejected", "expired"], limit: 30 }),
    tasks({ status: ["waiting", "awaiting_approval", "paused_budget", "failed"], limit: 50 }),
    agents(),
  ]);
  const agentName = (k: string) => agentList.find((a) => a.key === k)?.name ?? k;
  const proposals = pending.filter((o) => o.kind !== "briefing");

  return (
    <>
      <PageHead title="Approval Inbox" lead="Accept to create a draft in the right module (Idea Bank, Campaigns or Content). Reject to discard. Nothing here is ever published or sent." />

      {asks.length > 0 && (
        <section className="panel" aria-labelledby="h-asks">
          <h2 id="h-asks">Needs your answer or OK</h2>
          <ul className="plain-list">
            {asks.map((t) => {
              const st = statusOf(TASK_STATUS, t.status);
              return (
                <li key={t.id}>
                  <span className={`tag tag-sm tone-${st.tone}`}>{st.label}</span>{" "}
                  <Link className="link" href={`/collective/tasks/${t.id}`}>{t.title}</Link>
                  <span className="small block">{agentName(t.agent_key)}{t.question ? ` asks: ${t.question}` : t.last_error ? ` · ${t.last_error}` : t.estimate_usd ? ` · estimated up to $${Number(t.estimate_usd).toFixed(2)}` : ""}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="panel" aria-labelledby="h-props">
        <h2 id="h-props">Proposals ({proposals.length})</h2>
        {proposals.length === 0 ? (
          <div className="empty-state"><p className="small">Nothing waiting. Ask for work from <Link className="link" href="/collective">Agent HQ</Link>.</p></div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Proposal</th><th>Kind</th><th>Line</th><th>From</th><th>Status</th><th>Created</th></tr></thead>
              <tbody>
                {proposals.map((o) => {
                  const st = statusOf(OUTPUT_STATUS, o.status);
                  return (
                    <tr key={o.id}>
                      <th scope="row"><Link href={`/collective/outputs/${o.id}`}>{o.title}</Link>{o.summary && <span className="small block clamp-4">{o.summary}</span>}</th>
                      <td className="small">{KIND_LABEL[o.kind] ?? o.kind}</td>
                      <td className="small">{o.line ? LINE_LABEL[o.line] : "—"}</td>
                      <td className="small">{agentName(o.agent_key)}</td>
                      <td><span className={`tag tag-sm tone-${st.tone}`}>{st.label}</span></td>
                      <td className="small nowrap"><LocalTime iso={o.created_at} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {decided.length > 0 && (
        <section className="panel" aria-labelledby="h-done">
          <h2 id="h-done">Recently decided</h2>
          <ul className="plain-list">
            {decided.map((o) => {
              const st = statusOf(OUTPUT_STATUS, o.status);
              return <li key={o.id}><span className={`tag tag-sm tone-${st.tone}`}>{st.label}</span> <Link className="link" href={`/collective/outputs/${o.id}`}>{o.title}</Link> <span className="small">· {KIND_LABEL[o.kind] ?? o.kind}</span></li>;
            })}
          </ul>
        </section>
      )}
    </>
  );
}
