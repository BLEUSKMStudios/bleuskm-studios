import Link from "next/link";
import { notFound } from "next/navigation";
import { task } from "@/lib/collective/data";
import { taskAction } from "@/lib/collective/actions";
import { KIND_LABEL, LINE_LABEL, OUTPUT_STATUS, statusOf, TASK_STATUS } from "@/lib/collective/rules";
import { usd } from "@/lib/collective/pricing";
import { isUuid } from "@/lib/sections";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { LocalTime } from "@/components/hub/LocalTime";
import { PageHead } from "@/components/hub/Page";

export const metadata = { title: "Task · Agent HQ" };
export const dynamic = "force-dynamic";

// One task: its brief, every run and step (the audit trail), its cost, what
// it proposed, and the director's actions.
export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ asked?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!isUuid(id)) notFound();
  const r = await task(id);
  if (!r) notFound();
  const { task: t, runs, steps, outputs, children } = r;
  const st = statusOf(TASK_STATUS, t.status);
  const cost = runs.reduce((s, x) => s + x.cost_usd, 0);
  const flagged = runs.some((x) => x.security_flag);

  return (
    <>
      <PageHead title={t.title} lead={<><span className={`tag tag-sm tone-${st.tone}`}>{st.label}</span> · {t.playbook_key.replace(/_/g, " ")}{t.line ? ` · ${LINE_LABEL[t.line]}` : ""}</>}>
        <Link className="link small" href="/collective">Agent HQ</Link>
      </PageHead>
      {sp.asked && <p className="msg" role="status">Request saved. {t.status === "queued" ? "It runs at the next worker pass." : ""}</p>}
      {flagged && <p className="notice tone-bad">An agent tried a tool it isn&apos;t allowed. The database refused it and logged it below.</p>}

      <section className="panel">
        <dl className="facts">
          <div className="fact"><dt>Brief</dt><dd className="pre">{t.brief}</dd></div>
          {t.handoff_note && <div className="fact"><dt>Handoff note</dt><dd>{t.handoff_note}</dd></div>}
          {t.question && <div className="fact"><dt>Question</dt><dd>{t.question}</dd></div>}
          {t.answer && <div className="fact"><dt>Your answer</dt><dd>{t.answer}</dd></div>}
          {t.last_error && <div className="fact"><dt>Last problem</dt><dd>{t.last_error}</dd></div>}
          <div className="fact"><dt>Attempts</dt><dd>{t.attempts} of {t.max_attempts}</dd></div>
          <div className="fact"><dt>Cost</dt><dd>{usd(cost)}{t.estimate_usd ? ` (planned up to ${usd(Number(t.estimate_usd))})` : ""}</dd></div>
          <div className="fact"><dt>Deeper model allowed</dt><dd>{t.allow_opus ? "Yes" : "No"}</dd></div>
          <div className="fact"><dt>Created</dt><dd><LocalTime iso={t.created_at} /></dd></div>
        </dl>

        {t.status === "waiting" && (
          <HubForm action={taskAction} className="form-grid">
            <input type="hidden" name="id" value={t.id} /><input type="hidden" name="action" value="answer" />
            <label className="field wide"><span>Your answer</span><textarea name="answer" rows={3} maxLength={4000} required /></label>
            <div className="wide form-actions"><Submit busy="Sending…">Send answer</Submit></div>
          </HubForm>
        )}
        <div className="row-actions">
          {t.status === "awaiting_approval" && (
            <HubForm action={taskAction} className="inline-form"><input type="hidden" name="id" value={t.id} /><input type="hidden" name="action" value="approve_plan" /><Submit busy="Approving…">Approve the plan</Submit></HubForm>
          )}
          {(t.status === "failed" || t.status === "paused_budget") && (
            <HubForm action={taskAction} className="inline-form"><input type="hidden" name="id" value={t.id} /><input type="hidden" name="action" value="retry" /><Submit busy="Queuing…">Try again</Submit></HubForm>
          )}
          {["queued", "waiting", "blocked", "awaiting_approval", "paused_budget", "failed"].includes(t.status) && (
            <HubForm action={taskAction} className="inline-form" confirm="Cancel this task?"><input type="hidden" name="id" value={t.id} /><input type="hidden" name="action" value="cancel" /><Submit busy="Cancelling…" quiet>Cancel</Submit></HubForm>
          )}
        </div>
      </section>

      {outputs.length > 0 && (
        <section className="panel" aria-labelledby="h-out">
          <h2 id="h-out">Proposals</h2>
          <ul className="plain-list">
            {outputs.map((o) => { const s = statusOf(OUTPUT_STATUS, o.status); return <li key={o.id}><span className={`tag tag-sm tone-${s.tone}`}>{s.label}</span> <Link className="link" href={`/collective/outputs/${o.id}`}>{o.title}</Link> <span className="small">· {KIND_LABEL[o.kind] ?? o.kind}</span></li>; })}
          </ul>
        </section>
      )}

      {children.length > 0 && (
        <section className="panel" aria-labelledby="h-kids">
          <h2 id="h-kids">Follow-on tasks</h2>
          <ul className="plain-list">
            {children.map((c) => { const s = statusOf(TASK_STATUS, c.status); return <li key={c.id}><span className={`tag tag-sm tone-${s.tone}`}>{s.label}</span> <Link className="link" href={`/collective/tasks/${c.id}`}>{c.title}</Link> <span className="small">· {c.agent_key.replace(/_/g, " ")}</span></li>; })}
          </ul>
        </section>
      )}

      <section className="panel" aria-labelledby="h-runs">
        <h2 id="h-runs">Runs and steps</h2>
        {runs.length === 0 ? <p className="small">Not run yet.</p> : runs.map((run) => (
          <details key={run.id} open={runs.length === 1}>
            <summary>Attempt {run.attempt} · {run.outcome ?? "running"} · {usd(run.cost_usd)} · <LocalTime iso={run.started_at} />{run.security_flag ? " · refused tool logged" : ""}</summary>
            {run.error_message && <p className="small">{run.error_message}</p>}
            <ol className="small">
              {steps.filter((s) => s.run_id === run.id).map((s) => <li key={s.id}>{s.ok ? "✓" : "✕"} {s.tool}: {s.summary}</li>)}
            </ol>
          </details>
        ))}
      </section>
    </>
  );
}
