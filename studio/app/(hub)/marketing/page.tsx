import Link from "next/link";
import { aiConfigured, currentBrand, festivalDeadlines, marketingAccess, marketingSettings, pillars, recentInquiries } from "@/lib/marketing/data";
import { DEPARTMENT_MODULES, MODEL_CHOICES } from "@/lib/marketing/rules";
import { campaigns as campaignList, contentList, unusedIdeaCount } from "@/lib/marketing/content-data";
import { reminders } from "@/lib/marketing/calendar-rules";
import { formatDay, relativeDay, studioToday } from "@/lib/hub/dates";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { LocalTime } from "@/components/hub/LocalTime";

export const metadata = { title: "Marketing HQ · BLEUSKM Studio OS" };

const modelLabel = (id: string) => MODEL_CHOICES.find((m) => m.id === id)?.label ?? id;
const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

// Marketing HQ: the overview of Marketing & Publicity, a group of the one
// Studio OS hub. Every number comes from saved records; when there are none
// the page says so. Each panel shows only to people with the matching access,
// and Row Level Security filters every query again.
export default async function MarketingHQ() {
  const access = await marketingAccess();
  if (!access.any) return <NoAccess what="Marketing & Publicity" />;
  const canMarketing = access.marketing !== "none";
  const canBusiness = access.business_dev !== "none";
  const today = studioToday();

  const [brand, pillarList, settings, inquiries, festivals, review, ideaCount, camps] = await Promise.all([
    canMarketing ? currentBrand() : null,
    canMarketing ? pillars() : [],
    marketingSettings(),
    canBusiness ? recentInquiries() : null,
    access.distribution ? festivalDeadlines() : null,
    canMarketing ? contentList({ status: "open", sort: "planned", limit: 200 }) : [],
    canMarketing ? unusedIdeaCount() : 0,
    canMarketing ? campaignList() : [],
  ]);
  const waiting = review.filter((c) => c.status === "in_review");
  const nowIso = new Date().toISOString();
  const upcoming = review.filter((c) => c.status !== "in_review" && c.planned_at && c.planned_at >= nowIso).slice(0, 6);
  const notices = reminders(review, nowIso);
  const activeCampaigns = camps.filter((c) => c.status === "active").length;
  const activePillars = pillarList.filter((p) => p.active);
  const ai = aiConfigured();

  return (
    <>
      <PageHead title="Marketing HQ" lead="Marketing & Publicity · the studio's identity, content, opportunities, clients and press, in one place. Every number here comes from saved records.">
        {access.marketing === "edit" && <Link className="btn btn-inline" href="/marketing/brand#edit">Edit Brand Intelligence</Link>}
      </PageHead>

      <div className="stats">
        {canMarketing && <div className="stat"><span className="stat-n">{brand ? `v${brand.version}` : "—"}</span><span className="stat-l">Brand Intelligence version</span></div>}
        {canMarketing && <div className="stat"><span className="stat-n">{activePillars.length}</span><span className="stat-l">Active content pillars</span></div>}
        {settings && <div className="stat"><span className="stat-n">{settings.posting_target_min === settings.posting_target_max ? settings.posting_target_min : `${settings.posting_target_min}–${settings.posting_target_max}`}</span><span className="stat-l">Posts per week (target)</span></div>}
        {canMarketing && <div className="stat"><span className="stat-n">{waiting.length}</span><span className="stat-l">Content waiting for approval</span></div>}
        {canMarketing && settings && <div className="stat"><span className="stat-n">{ideaCount}</span><span className="stat-l">Unused ideas (minimum {settings.idea_bank_threshold})</span></div>}
        {canMarketing && <div className="stat"><span className="stat-n">{activeCampaigns}</span><span className="stat-l">Active campaigns</span></div>}
        {inquiries && <div className="stat"><span className="stat-n">{inquiries.last30}</span><span className="stat-l">Website project inquiries, last 30 days</span></div>}
      </div>

      {canMarketing && (
        <div className="split">
          <section className="panel" aria-labelledby="h-brand">
            <div className="panel-head"><h2 id="h-brand">Brand Intelligence</h2><Link className="link small" href="/marketing/brand">Open</Link></div>
            {brand ? (
              <>
                <p className="clamp-4">{brand.identity}</p>
                <p className="small">Version {brand.version} · saved <LocalTime iso={brand.created_at} />{brand.author ? ` by ${brand.author}` : " (from the department brief)"}. AI drafts will follow the current version.</p>
              </>
            ) : (
              <div className="empty-state"><h3>No Brand Intelligence yet</h3><p className="small"><Link className="link" href="/marketing/brand">Write the studio identity</Link> so every draft starts from it.</p></div>
            )}
          </section>
          <section className="panel" aria-labelledby="h-pillars">
            <div className="panel-head"><h2 id="h-pillars">Content pillars</h2><Link className="link small" href="/marketing/brand#pillars">Edit</Link></div>
            {activePillars.length === 0 ? (
              <div className="empty-state"><p className="small">No active pillars. <Link className="link" href="/marketing/brand#pillars">Add one</Link>.</p></div>
            ) : (
              <ul className="pillar-list">
                {activePillars.map((p) => (
                  <li key={p.id}><span className="swatch" style={{ background: p.color }} aria-hidden="true" /><span><strong>{p.name}</strong>{p.description && <span className="small block">{p.description}</span>}</span></li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {canMarketing && notices.length > 0 && (
        <section className="panel reminders" aria-labelledby="h-reminders">
          <div className="panel-head"><h2 id="h-reminders">Needs attention ({notices.length})</h2><Link className="link small" href="/marketing/calendar?view=list">Calendar</Link></div>
          <ul className="activity">
            {notices.slice(0, 5).map((n) => <li key={`${n.id}${n.text}`}><span><Link className="link" href={`/marketing/content/${n.id}`}>{n.title}</Link><span className="small block">{n.text}</span></span><span className={`tag tag-sm tone-${n.tone}`}>{n.tone === "bad" ? "Overdue" : "Soon"}</span></li>)}
          </ul>
        </section>
      )}

      {canMarketing && (
        <div className="split">
          <section className="panel" aria-labelledby="h-waiting">
            <div className="panel-head"><h2 id="h-waiting">Waiting for approval</h2><Link className="link small" href="/marketing/content?status=in_review">All</Link></div>
            {waiting.length === 0 ? <div className="empty-state"><p className="small">Nothing is waiting for approval.</p></div> : (
              <ul className="activity">
                {waiting.slice(0, 6).map((c) => <li key={c.id}><Link href={`/marketing/content/${c.id}`}>{c.title}</Link><span className="small">{c.submitted_at ? <LocalTime iso={c.submitted_at} /> : null}</span></li>)}
              </ul>
            )}
          </section>
          <section className="panel" aria-labelledby="h-upcoming">
            <div className="panel-head"><h2 id="h-upcoming">Planned content</h2><Link className="link small" href="/marketing/calendar">Calendar</Link></div>
            {upcoming.length === 0 ? <div className="empty-state"><p className="small">No content has a planned date yet. <Link className="link" href="/marketing/content">Plan some</Link>.</p></div> : (
              <ul className="activity">
                {upcoming.map((c) => <li key={c.id}><Link href={`/marketing/content/${c.id}`}>{c.title}</Link><span className="small"><LocalTime iso={c.planned_at!} /></span></li>)}
              </ul>
            )}
          </section>
        </div>
      )}

      {(inquiries || festivals) && (
        <div className="split">
          {inquiries && (
            <section className="panel" aria-labelledby="h-inquiries">
              <h2 id="h-inquiries">Website project inquiries</h2>
              {inquiries.list.length === 0 ? (
                <div className="empty-state">
                  <h3>No project inquiries in the last 90 days</h3>
                  <p className="small">Inquiries from the Contact page&apos;s Project Inquiry form appear here once they reach Studio OS. They become leads in Clients &amp; Deals (PR 2A).</p>
                </div>
              ) : (
                <ul className="activity">
                  {inquiries.list.map((q) => (
                    <li key={q.id}>
                      <span>
                        {q.contact_id ? <Link className="link" href={`/contacts/${q.contact_id}`}>{q.full_name ?? q.email}</Link> : (q.full_name ?? q.email)}
                        <span className="small block">{[q.project_type, q.budget && `Budget: ${q.budget}`, q.timeline && `Timeline: ${q.timeline}`].filter(Boolean).join(" · ") || "No project details given"}</span>
                      </span>
                      <span className="small"><LocalTime iso={q.received_at} /></span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {festivals && (
            <section className="panel" aria-labelledby="h-festivals">
              <div className="panel-head"><h2 id="h-festivals">Upcoming festival deadlines</h2><Link className="link small" href="/distribution">Distribution</Link></div>
              {festivals.length === 0 ? (
                <div className="empty-state"><p className="small">No festival deadlines in the next 90 days. Festivals you&apos;re considering are saved in Distribution → Festivals. Grant deadlines join this list with Opportunity Radar (PR 2B).</p></div>
              ) : (
                <ul className="timeline">
                  {festivals.map((f) => (
                    <li key={f.id}>
                      <span className="tl-day"><strong>{relativeDay(f.deadline, today)}</strong><span className="small">{formatDay(f.deadline)}</span></span>
                      <span className="tl-body"><Link href={`/festivals/${f.id}`}>{f.festival}</Link><span className="small">{f.production ?? ""}</span></span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}

      {settings && (
        <section className="panel" aria-labelledby="h-ai">
          <div className="panel-head"><h2 id="h-ai">AI and research limits</h2>{access.isOwner && <Link className="link small" href="/settings/marketing">Change</Link>}</div>
          <p>
            {ai
              ? <span className="tag tone-good">AI key connected</span>
              : <span className="tag tone-muted">AI not connected</span>}
            {" "}
            <span className="small">{ai ? "AI features arrive with the Creative Lab (PR 1F) and will stay within the limits below." : "AI drafting arrives with the Creative Lab (PR 1F). Everything else in Marketing & Publicity works without it."}</span>
          </p>
          <dl className="facts">
            <div className="fact"><dt>Monthly AI cap</dt><dd>{money(settings.ai_monthly_cap_usd)}</dd></div>
            <div className="fact"><dt>Routine drafts</dt><dd>{modelLabel(settings.ai_model_routine)}</dd></div>
            <div className="fact"><dt>Complex work</dt><dd>{modelLabel(settings.ai_model_complex)}</dd></div>
            <div className="fact"><dt>Scheduled research</dt><dd>{settings.research_scheduled ? "On" : "Off"} · up to {settings.research_max_runs_per_day} runs a day, {settings.research_max_searches_per_run} searches a run, {money(settings.research_max_usd_per_month)} a month</dd></div>
            <div className="fact"><dt>Priority markets</dt><dd>{settings.priority_markets.join(" · ") || "None set"}{settings.include_nationwide_travel ? " · plus exceptional remote and travel-funded work nationwide" : ""}</dd></div>
          </dl>
        </section>
      )}

      <section className="panel" aria-labelledby="h-modules">
        <h2 id="h-modules">Marketing &amp; Publicity modules</h2>
        <p className="small">What&apos;s ready now and what&apos;s being built next. Each part arrives as its own reviewed update.</p>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Module</th><th>Status</th><th>What it does</th></tr></thead>
            <tbody>
              {DEPARTMENT_MODULES.map((m) => (
                <tr key={m.key}>
                  <th scope="row">{m.href ? <Link href={m.href}>{m.title}</Link> : m.title}</th>
                  <td>{m.ready ? <span className="tag tone-good">Ready</span> : <span className="tag tone-muted">Planned · PR {m.pr}</span>}</td>
                  <td className="small">{m.what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
