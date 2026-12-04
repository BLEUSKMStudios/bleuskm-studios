import Link from "next/link";
import { marketingAccess } from "@/lib/marketing/data";
import { campaigns, contentList, productionChoices } from "@/lib/marketing/content-data";
import { CAMPAIGN_STATUSES, CAMPAIGN_TYPES, campaignTypeLabel, statusOf } from "@/lib/marketing/content-rules";
import { createCampaign } from "@/lib/marketing/content-actions";
import { writeBlockReason } from "@/lib/hub/env";
import { formatDay } from "@/lib/hub/dates";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { CampaignFields } from "@/components/marketing/Fields";

export const metadata = { title: "Campaigns · BLEUSKM Studio OS" };

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

// Campaigns: the seven campaign types, with or without a film.
export default async function CampaignsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const access = await marketingAccess();
  if (access.marketing === "none") return <NoAccess what="Campaigns" />;
  const sp = await searchParams;
  const type = CAMPAIGN_TYPES.some((t) => t.key === sp.type) ? sp.type! : "";
  const status = CAMPAIGN_STATUSES.some((t) => t.key === sp.status) ? sp.status! : "";
  const [all, items, productions] = await Promise.all([campaigns(), contentList({ limit: 5000 }), productionChoices()]);
  const rows = all.filter((c) => (!type || c.type === type) && (!status || c.status === status));
  const counts = new Map<string, { total: number; published: number }>();
  for (const i of items) {
    if (!i.campaign_id) continue;
    const n = counts.get(i.campaign_id) ?? { total: 0, published: 0 };
    n.total += 1;
    if (i.status === "published") n.published += 1;
    counts.set(i.campaign_id, n);
  }
  const canEdit = access.marketing === "edit" && !writeBlockReason();
  const href = (patch: Record<string, string>) => {
    const q = new URLSearchParams({ ...(type ? { type } : {}), ...(status ? { status } : {}), ...patch });
    for (const [k, v] of [...q.entries()]) if (!v) q.delete(k);
    return `/marketing/campaigns${q.size ? `?${q}` : ""}`;
  };

  return (
    <>
      <PageHead title="Campaigns" lead={<><Link className="link" href="/marketing">Marketing HQ</Link> · studio, editorial, film, client, partnership, press and community campaigns. A campaign can stand alone or belong to a film.</>} />
      {sp.deleted && <p className="msg" role="status">Campaign deleted. Its content items were kept and are no longer in a campaign.</p>}

      <section className="panel">
        <nav className="filters" aria-label="Campaign type">
          <Link className={`chip${!type ? " on" : ""}`} href={href({ type: "" })}>All types</Link>
          {CAMPAIGN_TYPES.map((t) => <Link key={t.key} className={`chip${type === t.key ? " on" : ""}`} href={href({ type: type === t.key ? "" : t.key })}>{t.label.replace(" Campaign", "")}</Link>)}
        </nav>
        <nav className="filters" aria-label="Campaign status">
          <Link className={`chip${!status ? " on" : ""}`} href={href({ status: "" })}>Any status</Link>
          {CAMPAIGN_STATUSES.map((t) => <Link key={t.key} className={`chip${status === t.key ? " on" : ""}`} href={href({ status: status === t.key ? "" : t.key })}>{t.label}</Link>)}
        </nav>
      </section>

      {canEdit && (
        <details className="panel add-panel" open={all.length === 0}>
          <summary><span className="btn btn-inline">New campaign</span></summary>
          <HubForm action={createCampaign} className="form-grid">
            <CampaignFields productions={productions} />
            <div className="wide form-actions"><Submit busy="Creating…">Create campaign</Submit></div>
          </HubForm>
        </details>
      )}

      <section className="panel">
        {rows.length === 0 ? (
          <div className="empty-state"><p className="small">{all.length ? "No campaigns match." : "No campaigns yet."}</p></div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Campaign</th><th>Type</th><th>Status</th><th>Dates</th><th>Content</th><th>Budget</th></tr></thead>
              <tbody>
                {rows.map((c) => {
                  const st = statusOf(CAMPAIGN_STATUSES, c.status);
                  const n = counts.get(c.id);
                  return (
                    <tr key={c.id}>
                      <th scope="row"><Link href={`/marketing/campaigns/${c.id}`}>{c.name}</Link>{c.production && <span className="small block">{c.production.title}</span>}</th>
                      <td className="small">{campaignTypeLabel(c.type)}</td>
                      <td><span className={`tag tag-sm tone-${st.tone}`}>{st.label}</span></td>
                      <td className="small nowrap">{c.start_date ? formatDay(c.start_date) : "No start"}{c.end_date ? ` – ${formatDay(c.end_date)}` : ""}</td>
                      <td className="small">{n ? `${n.total} (${n.published} published)` : "None yet"}</td>
                      <td className="small">{c.budget_usd !== null ? money(c.budget_usd) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
