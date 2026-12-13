import Link from "next/link";
import { agents, outputs, playbooks, productionsForPicker, settings, spend, tasks } from "@/lib/collective/data";
import { askCollective } from "@/lib/collective/actions";
import { readiness, workerBlockReason } from "@/lib/collective/guard";
import { KIND_LABEL, LINE_LABEL, statusOf, TASK_STATUS } from "@/lib/collective/rules";
import { usd } from "@/lib/collective/pricing";
import { ProposalBody } from "@/components/collective/Proposal";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { LocalTime } from "@/components/hub/LocalTime";
import { PageHead } from "@/components/hub/Page";
import { ConnectionChecks } from "./ConnectionChecks";
import { RunNow } from "./RunNow";

export const metadata = { title: "Agent HQ · BLEUSKM Studio OS" };
export const dynamic = "force-dynamic";

// Agent HQ: today's briefing, a box to ask the Collective for work, what is
// waiting on the director, the queue, the agents and this month's spend.
export default async function AgentHQ() {
  const [s, agentList, pbs, queue, pending, briefings, money, prods] = await Promise.all([
    settings(), agents(), playbooks(), tasks({ limit: 15 }),
    outputs({ status: ["pending", "duplicate"], limit: 200 }),
    outputs({ kind: ["briefing"], limit: 1 }),
    spend(), productionsForPicker(),
  ]);
  const blocked = workerBlockReason();
  const ready = readiness();
  const waiting = queue.filter((t) => t.status === "waiting" || t.status === "awaiting_approval");
  const briefing = briefings[0];
  const enabledAgents = agentList.filter((a) => a.enabled);
  const routable = pbs.filter((p) => p.routable && p.enabled && agentList.find((a) => a.key === p.agent_key)?.enabled);
  const capPct = money.cap ? Math.min(100, Math.round((money.total / money.cap) * 100)) : 0;

  return (
    <>
      <PageHead title="Agent HQ" lead="The BLEUSKM Collective. Agents write proposals only. Nothing is published, sent, scheduled or approved until you accept it, and accepted work arrives as a draft in the module it belongs to.">
        {!blocked && <RunNow />}
      </PageHead>

      {(!s?.enabled || blocked) && (
        <p className="banner" role="status">
          {!s?.enabled ? "The Collective is switched off. " : ""}
          {blocked ?? ""}{" "}
          {!s?.enabled && <Link className="link" href="/collective/agents">Turn it on in Agents & limits</Link>}
        </p>
      )}

      <div className="stats">
        <div className="stat"><span className="stat-n">{pending.length}</span><span className="stat-l">Proposals waiting for you</span></div>
        <div className="stat"><span className="stat-n">{waiting.length}</span><span className="stat-l">Questions and plans for you</span></div>
        <div className="stat"><span className="stat-n">{queue.filter((t) => ["queued", "running", "blocked"].includes(t.status)).length}</span><span className="stat-l">In the queue</span></div>
        <div className="stat"><span className="stat-n">{usd(money.total)}</span><span className="stat-l">AI spend this month{money.cap ? ` of ${usd(money.cap)} (${capPct}%)` : ""}</span></div>
      </div>

      <div className="split">
        <section className="panel" aria-labelledby="h-brief">
          <div className="panel-head"><h2 id="h-brief">Today&apos;s briefing</h2>{briefing && <Link className="link small" href={`/collective/outputs/${briefing.id}`}>Open</Link>}</div>
          {briefing ? (
            <>
              <p className="small">From the Chief of Staff · <LocalTime iso={briefing.created_at} /></p>
              <ProposalBody kind="briefing" body={briefing.body} />
            </>
          ) : (
            <div className="empty-state"><p className="small">No briefing yet. Once the Collective is on, the Chief of Staff writes one each morning after {s?.briefing_hour ?? 7}:00 Central.</p></div>
          )}
        </section>

        <section className="panel" aria-labelledby="h-ask">
          <div className="panel-head"><h2 id="h-ask">Ask the Collective</h2></div>
          {enabledAgents.length === 0 ? (
            <div className="empty-state"><p className="small">No agents are switched on yet. <Link className="link" href="/collective/agents">Choose agents</Link>.</p></div>
          ) : (
            <HubForm action={askCollective} className="form-grid">
              <label className="field wide"><span>What do you need?</span>
                <textarea name="request" rows={5} maxLength={8000} required placeholder="e.g. A THE ARCHIVE study on doorway framing in Black American cinema, then a carousel from it." />
              </label>
              <label className="field"><span>Who should do it</span>
                <select name="playbook" defaultValue="">
                  <option value="">Let the Chief of Staff route it</option>
                  {routable.map((p) => <option key={p.key} value={p.key}>{p.name} ({agentList.find((a) => a.key === p.agent_key)?.name})</option>)}
                </select>
              </label>
              <label className="field"><span>Production (optional)</span>
                <select name="production_id" defaultValue="">
                  <option value="">None</option>
                  {prods.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </label>
              <label className="check wide"><input type="checkbox" name="allow_opus" /> <span>Allow the deeper (Opus) model where the playbook permits it. Costs more; each run is capped at {usd(s?.run_ceiling_opus_usd ?? 1.5)}.</span></label>
              <div className="wide form-actions"><Submit busy="Sending…">Ask</Submit></div>
            </HubForm>
          )}
        </section>
      </div>

      <section className="panel" aria-labelledby="h-queue">
        <div className="panel-head"><h2 id="h-queue">Recent work</h2><Link className="link small" href="/collective/inbox">Approval Inbox</Link></div>
        {queue.length === 0 ? (
          <div className="empty-state"><p className="small">Nothing yet.</p></div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Task</th><th>Agent</th><th>Status</th><th>Line</th><th>Started</th></tr></thead>
              <tbody>
                {queue.map((t) => {
                  const st = statusOf(TASK_STATUS, t.status);
                  return (
                    <tr key={t.id}>
                      <th scope="row"><Link href={`/collective/tasks/${t.id}`}>{t.title}</Link><span className="small block">{pbs.find((p) => p.key === t.playbook_key)?.name ?? t.playbook_key}</span></th>
                      <td className="small">{agentList.find((a) => a.key === t.agent_key)?.name ?? t.agent_key}</td>
                      <td><span className={`tag tag-sm tone-${st.tone}`}>{st.label}</span></td>
                      <td className="small">{t.line ? LINE_LABEL[t.line] : "—"}</td>
                      <td className="small nowrap"><LocalTime iso={t.created_at} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="split">
        <section className="panel" aria-labelledby="h-agents">
          <div className="panel-head"><h2 id="h-agents">Agents</h2><Link className="link small" href="/collective/agents">Manage</Link></div>
          <ul className="plain-list">
            {agentList.map((a) => (
              <li key={a.key}>
                <strong>{a.name}</strong>{" "}
                <span className={`tag tag-sm tone-${a.enabled ? "good" : "muted"}`}>{a.enabled ? "On" : a.kind === "external" ? "External" : a.phase === "C1" ? "Off" : `Arrives in ${a.phase}`}</span>
                <span className="small block">{a.role} · {usd(money.byAgent[a.key] ?? 0)} of {usd(a.monthly_cap_usd)} this month</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel" aria-labelledby="h-spend">
          <div className="panel-head"><h2 id="h-spend">Spend and connection</h2></div>
          <p className="small">{money.calls} AI calls and {money.searches} web searches this month. Every call reserves its worst-case cost before it runs, against the {money.cap ? usd(money.cap) : "monthly"} cap, the agent&apos;s cap and the per-run ceiling.</p>
          <ul className="plain-list">
            {ready.map((r) => <li key={r.key}><span className={`tag tag-sm tone-${r.set ? "good" : "muted"}`}>{r.set ? "Set" : "Not set"}</span> <code>{r.key}</code></li>)}
          </ul>
          <ConnectionChecks />
          <p className="small">Recent proposal kinds: {[...new Set(pending.map((o) => KIND_LABEL[o.kind] ?? o.kind))].join(", ") || "none"}.</p>
        </section>
      </div>
    </>
  );
}
