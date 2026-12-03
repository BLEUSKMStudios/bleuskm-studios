import Link from "next/link";
import { hubContext } from "@/lib/hub/data";
import { aiConfigured, marketingSettings } from "@/lib/marketing/data";
import { AI_ROLES, MODEL_CHOICES } from "@/lib/marketing/rules";
import { saveMarketingSettings } from "@/lib/marketing/actions";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { LocalTime } from "@/components/hub/LocalTime";

export const metadata = { title: "Marketing settings · BLEUSKM Studio OS" };

// Owner only. The limits the Marketing & Publicity features obey: posting
// targets, the monthly AI cap and which model does what, and the research
// limits that keep scheduled research inside the budget. The database
// enforces the same limits.
export default async function MarketingSettingsPage() {
  const { me } = await hubContext();
  if (!me.isOwner) return <NoAccess what="Marketing settings" />;
  const s = await marketingSettings();
  if (!s) return <NoAccess what="Marketing settings" />;
  const ai = aiConfigured();

  return (
    <>
      <PageHead title="Marketing settings" lead={<><Link className="link" href="/settings">Settings</Link> · targets, the AI budget and research limits for Marketing &amp; Publicity. Only you can change these.</>} />
      <HubForm action={saveMarketingSettings} className="settings-stack">
        <section className="panel">
          <h2>Content targets</h2>
          <div className="form-grid">
            <label className="field"><span>Posts per week, fewest</span><input type="number" name="posting_target_min" min={0} max={50} defaultValue={s.posting_target_min} required /></label>
            <label className="field"><span>Posts per week, most</span><input type="number" name="posting_target_max" min={0} max={50} defaultValue={s.posting_target_max} required /></label>
            <label className="field wide"><span>Idea bank minimum</span><input type="number" name="idea_bank_threshold" min={0} max={500} defaultValue={s.idea_bank_threshold} required />
              <span className="hint">When fewer unused ideas than this are saved, the Creative Lab suggests new ones.</span></label>
          </div>
        </section>

        <section className="panel">
          <h2>AI budget and models</h2>
          <p className="small">
            {ai ? <span className="tag tone-good">AI key connected</span> : <span className="tag tone-muted">AI not connected</span>}{" "}
            AI drafting arrives with the Creative Lab (PR 1F). These limits are saved now, so it starts inside them. Set the same spending limit in your Anthropic Console account as a second lock.
          </p>
          <div className="form-grid">
            <label className="field wide"><span>Monthly AI cap (US dollars)</span><input name="ai_monthly_cap_usd" inputMode="decimal" defaultValue={s.ai_monthly_cap_usd} required />
              <span className="hint">AI requests stop for the rest of the month when estimated spending reaches this amount.</span></label>
            {AI_ROLES.map((r) => (
              <label key={r.key} className="field wide"><span>{r.label}</span>
                <select name={r.key} defaultValue={s[r.key]}>
                  {MODEL_CHOICES.map((m) => <option key={m.id} value={m.id}>{m.label} · {m.use} · {m.price} per million tokens</option>)}
                </select>
                <span className="hint">{r.help}</span>
              </label>
            ))}
          </div>
        </section>

        <section className="panel">
          <h2>Opportunity research limits</h2>
          <p className="small">Research uses web searches ($10 per 1,000) plus AI reading time. These limits keep daily research from using up the AI budget; research stops when any of them is reached.</p>
          <div className="form-grid">
            <label className="check wide"><input type="checkbox" name="research_scheduled" defaultChecked={s.research_scheduled} /> Run saved searches on a schedule (once a day at most on the current Vercel plan). Manual research always stays available.</label>
            <label className="field"><span>Runs per day</span><input type="number" name="research_max_runs_per_day" min={0} max={24} defaultValue={s.research_max_runs_per_day} required /></label>
            <label className="field"><span>Searches per run</span><input type="number" name="research_max_searches_per_run" min={0} max={100} defaultValue={s.research_max_searches_per_run} required /></label>
            <label className="field"><span>Searches per month</span><input type="number" name="research_max_searches_per_month" min={0} max={10000} defaultValue={s.research_max_searches_per_month} required /></label>
            <label className="field"><span>Spending per run (US dollars)</span><input name="research_max_usd_per_run" inputMode="decimal" defaultValue={s.research_max_usd_per_run} required /></label>
            <label className="field wide"><span>Research spending per month (US dollars)</span><input name="research_max_usd_per_month" inputMode="decimal" defaultValue={s.research_max_usd_per_month} required />
              <span className="hint">Part of the monthly AI cap, never more than it.</span></label>
          </div>
        </section>

        <section className="panel">
          <h2>Opportunity priorities</h2>
          <div className="form-grid">
            <label className="field wide"><span>Priority markets, one per line</span><textarea name="priority_markets" rows={4} defaultValue={s.priority_markets.join("\n")} />
              <span className="hint">Preferred, not a restriction. Opportunities here rank higher.</span></label>
            <label className="check wide"><input type="checkbox" name="include_nationwide_travel" defaultChecked={s.include_nationwide_travel} /> Also include exceptional remote work and travel-funded (fly-out) work anywhere in the country</label>
          </div>
        </section>

        <div className="form-actions">
          <Submit>Save marketing settings</Submit>
          <span className="small">Last changed <LocalTime iso={s.updated_at} />{s.author ? ` by ${s.author}` : " (defaults)"}.</span>
        </div>
      </HubForm>
    </>
  );
}
