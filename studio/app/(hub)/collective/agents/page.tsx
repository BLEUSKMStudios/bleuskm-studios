import { agents, playbooks, settings } from "@/lib/collective/data";
import { saveAgent, savePlaybook, saveSettings } from "@/lib/collective/actions";
import { KIND_LABEL, LINE_LABEL } from "@/lib/collective/rules";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { PageHead } from "@/components/hub/Page";

export const metadata = { title: "Agents & limits · Agent HQ" };
export const dynamic = "force-dynamic";

// The registry: who the agents are, what each may do (set in the database and
// not editable here), and the switches and limits the director controls.
export default async function AgentsPage() {
  const [s, list, pbs] = await Promise.all([settings(), agents(), playbooks()]);
  if (!s) return <p className="small">The Collective tables aren&apos;t installed on this database yet.</p>;
  return (
    <>
      <PageHead title="Agents & limits" lead="Switch the Collective and each agent on or off, and set the spending limits. What each agent is allowed to read and write is fixed in the database: no setting here can give an agent a send, publish or approve tool." />

      <section className="panel" aria-labelledby="h-set">
        <h2 id="h-set">The Collective</h2>
        <HubForm action={saveSettings} className="form-grid">
          <label className="check wide"><input type="checkbox" name="enabled" defaultChecked={s.enabled} /> <span><strong>Collective on.</strong> When off, no task runs and nothing is spent. (The deployment also needs its own switch and keys.)</span></label>
          <label className="field"><span>Tasks at once</span><input name="max_concurrent" type="number" min={1} max={10} defaultValue={s.max_concurrent} /></label>
          <label className="field"><span>Ask before a plan costing more than ($)</span><input name="plan_threshold_usd" inputMode="decimal" defaultValue={s.plan_threshold_usd.toFixed(2)} /></label>
          <label className="field"><span>Most one task may spend ($)</span><input name="run_ceiling_usd" inputMode="decimal" defaultValue={s.run_ceiling_usd.toFixed(2)} /></label>
          <label className="field"><span>…with the deeper model ($)</span><input name="run_ceiling_opus_usd" inputMode="decimal" defaultValue={s.run_ceiling_opus_usd.toFixed(2)} /></label>
          <label className="check"><input type="checkbox" name="briefing_enabled" defaultChecked={s.briefing_enabled} /> <span>Daily briefing</span></label>
          <label className="field"><span>Briefing after (hour, Central)</span><input name="briefing_hour" type="number" min={0} max={23} defaultValue={s.briefing_hour} /></label>
          <label className="field"><span>Attempts before a task fails</span><input name="max_attempts" type="number" min={1} max={10} defaultValue={s.max_attempts} /></label>
          <label className="field"><span>Requests per minute</span><input name="requests_per_minute" type="number" min={1} max={120} defaultValue={s.requests_per_minute} /></label>
          <p className="small wide">The monthly cap for all AI work is the one in Marketing settings; each agent also has its own cap below.</p>
          <div className="wide form-actions"><Submit>Save</Submit></div>
        </HubForm>
      </section>

      {list.map((a) => (
        <section key={a.key} className="panel" aria-labelledby={`h-${a.key}`}>
          <div className="panel-head"><h2 id={`h-${a.key}`}>{a.name}</h2><span className="tag tag-sm tone-muted">{a.kind === "external" ? "External contributor" : `Phase ${a.phase}`}</span></div>
          <p>{a.role}</p>
          <p className="small">{a.responsibilities}</p>
          {a.tools.length > 0 && <p className="small"><strong>May use:</strong> {a.tools.join(", ")}. <strong>May propose:</strong> {a.output_kinds.map((k) => KIND_LABEL[k] ?? k).join(", ")}.</p>}
          {a.kind === "internal" && a.phase === "C1" ? (
            <HubForm action={saveAgent} className="inline-form">
              <input type="hidden" name="key" value={a.key} />
              <label className="check"><input type="checkbox" name="enabled" defaultChecked={a.enabled} /> <span>On</span></label>
              <label className="field"><span>Monthly cap ($)</span><input name="monthly_cap_usd" inputMode="decimal" defaultValue={a.monthly_cap_usd.toFixed(2)} /></label>
              <label className="field"><span>Tasks per day</span><input name="daily_task_cap" type="number" min={0} max={500} defaultValue={a.daily_task_cap} /></label>
              <Submit>Save</Submit>
            </HubForm>
          ) : (
            <p className="small">{a.kind === "external" ? "Not a runtime in Studio OS. Rocky's work arrives through the approval-gated ingest (a later phase) or as reference material in the library." : `Arrives in phase ${a.phase}. It can't be switched on yet.`}</p>
          )}
          {pbs.filter((p) => p.agent_key === a.key).length > 0 && (
            <details>
              <summary className="small">Playbooks ({pbs.filter((p) => p.agent_key === a.key).length})</summary>
              <ul className="plain-list">
                {pbs.filter((p) => p.agent_key === a.key).map((p) => (
                  <li key={p.key}>
                    <HubForm action={savePlaybook} className="inline-form">
                      <input type="hidden" name="key" value={p.key} />
                      <label className="check"><input type="checkbox" name="enabled" defaultChecked={p.enabled} /> <span><strong>{p.name}</strong> · {LINE_LABEL[p.line]}{p.needs_evidence ? " · research with sources" : ""}{p.opus_allowed ? " · deeper model allowed" : ""}</span></label>
                      <Submit quiet>Save</Submit>
                    </HubForm>
                    <span className="small block">{p.description}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      ))}
    </>
  );
}
