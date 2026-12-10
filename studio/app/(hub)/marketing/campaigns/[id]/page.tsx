import Link from "next/link";
import { notFound } from "next/navigation";
import { isUuid } from "@/lib/sections";
import { marketingAccess } from "@/lib/marketing/data";
import { approvals, campaign, campaignLinks, contentList, ideas, linkChoices, productionChoices } from "@/lib/marketing/content-data";
import { CAMPAIGN_STATUSES, CONTENT_STATUSES, campaignTypeLabel, categoryLabel, platformLabel, statusOf } from "@/lib/marketing/content-rules";
import { deleteCampaign, linkToCampaign, saveCampaign, unlinkFromCampaign } from "@/lib/marketing/content-actions";
import { writeBlockReason } from "@/lib/hub/env";
import { formatDay } from "@/lib/hub/dates";
import { formatStudioTime } from "@/lib/hub/casting-core";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { ActionForm } from "@/components/hub/ActionForm";
import { LocalTime } from "@/components/hub/LocalTime";
import { CampaignFields } from "@/components/marketing/Fields";
import { AttachedAssets } from "@/components/marketing/assets/AttachedAssets";

export const metadata = { title: "Campaign · BLEUSKM Studio OS" };

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!isUuid(id)) notFound();
  const access = await marketingAccess();
  if (access.marketing === "none") return <NoAccess what="Campaigns" />;
  const c = await campaign(id);
  if (!c) notFound();
  const [items, links, productions, ideaRows, log] = await Promise.all([
    contentList({ campaign: id, sort: "planned", limit: 1000 }), campaignLinks(id), productionChoices(),
    ideas({ q: "", status: "all", track: "", pillar: "" }), approvals(undefined, 500),
  ]);
  const campaignIdeas = ideaRows.filter((i) => i.campaign_id === id);
  const itemIds = new Set(items.map((i) => i.id));
  const decisions = log.filter((d) => itemIds.has(d.subject_id) && ["approved", "rejected", "needs_revision", "published"].includes(d.decision));
  const canEdit = access.marketing === "edit" && !writeBlockReason();
  const choices = canEdit ? await linkChoices() : { contacts: [], emails: [] };
  const st = statusOf(CAMPAIGN_STATUSES, c.status);
  const by = (s: string) => items.filter((i) => i.status === s).length;

  return (
    <>
      <PageHead title={c.name} lead={<><span className={`tag tone-${st.tone}`}>{st.label}</span> · {campaignTypeLabel(c.type)}{c.production ? <> · {c.production.title}</> : null} · <Link className="link" href="/marketing/campaigns">All campaigns</Link></>}>
        {canEdit && <Link className="btn btn-inline" href={`/marketing/content?campaign=${id}`}>Content in this campaign</Link>}
      </PageHead>
      {sp.created && <p className="msg" role="status">Campaign created. Add content to it from Content (choose this campaign), or turn ideas into content.</p>}

      <div className="stats">
        <div className="stat"><span className="stat-n">{items.length}</span><span className="stat-l">Content items</span></div>
        <div className="stat"><span className="stat-n">{by("in_review")}</span><span className="stat-l">Waiting for approval</span></div>
        <div className="stat"><span className="stat-n">{by("approved") + by("ready_to_publish")}</span><span className="stat-l">Approved, not yet published</span></div>
        <div className="stat"><span className="stat-n">{by("published")}</span><span className="stat-l">Published</span></div>
      </div>

      <section className="panel">
        <h2>Overview</h2>
        <dl className="facts">
          <div className="fact"><dt>Objective</dt><dd>{c.objective ?? "Not set"}</dd></div>
          <div className="fact"><dt>Audience</dt><dd>{c.audience ?? "Not set"}</dd></div>
          <div className="fact"><dt>Category</dt><dd>{c.category ? categoryLabel(c.category) : "Not set"}</dd></div>
          <div className="fact"><dt>Dates</dt><dd>{c.start_date ? formatDay(c.start_date) : "No start date"}{c.end_date ? ` to ${formatDay(c.end_date)}` : ""}</dd></div>
          <div className="fact"><dt>Budget</dt><dd>{c.budget_usd !== null ? money(c.budget_usd) : "Not set"}</dd></div>
          <div className="fact"><dt>Performance</dt><dd>Post metrics are recorded from the Publishing Hub (PR 1E). Until then this shows only counts of saved content.</dd></div>
        </dl>
      </section>

      <section className="panel">
        <h2>Content</h2>
        {items.length === 0 ? <div className="empty-state"><p className="small">No content in this campaign yet.</p></div> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Title</th><th>Status</th><th>Platforms</th><th>Planned</th></tr></thead>
              <tbody>
                {items.map((i) => {
                  const s = statusOf(CONTENT_STATUSES, i.status);
                  return (
                    <tr key={i.id}>
                      <th scope="row"><Link href={`/marketing/content/${i.id}`}>{i.title}</Link></th>
                      <td><span className={`tag tag-sm tone-${s.tone}`}>{s.label}</span></td>
                      <td className="small">{i.variants.map((v) => platformLabel(v.platform, v.custom_platform)).join(", ") || "—"}</td>
                      <td className="small nowrap">{i.planned_at ? formatStudioTime(i.planned_at) : "Not scheduled"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {campaignIdeas.length > 0 && (
          <p className="small">Ideas for this campaign: {campaignIdeas.map((i, k) => <span key={i.id}>{k ? ", " : ""}<Link className="link" href={`/marketing/ideas/${i.id}`}>{i.title}</Link></span>)}</p>
        )}
      </section>

      <section className="panel">
        <h2>Director approvals</h2>
        {decisions.length === 0 ? <p className="small">No approval decisions on this campaign&apos;s content yet.</p> : (
          <ul className="activity">
            {decisions.slice(0, 20).map((d) => (
              <li key={d.id}><span><Link className="link" href={`/marketing/content/${d.subject_id}`}>{d.subject_title}</Link><span className="small block">{statusOf(CONTENT_STATUSES, d.decision).label}{d.who ? ` by ${d.who}` : ""}{d.note ? ` · “${d.note}”` : ""}</span></span><span className="small"><LocalTime iso={d.decided_at} /></span></li>
            ))}
          </ul>
        )}
      </section>

      <AttachedAssets target="campaign" id={id} isOwner={access.isOwner} canEdit={canEdit} />

      <section className="panel">
        <h2>Related contacts and email campaigns</h2>
        <p className="small">Linking records nothing outside Studio OS and sends nothing.</p>
        {links.length === 0 ? <p className="small">Nothing linked yet.</p> : (
          <ul className="activity">
            {links.map((l) => (
              <li key={l.id}>
                <span>
                  {l.contact ? <Link className="link" href={`/contacts/${l.contact.id}`}>{l.contact.full_name}</Link> : l.email ? <Link className="link" href={`/communications/campaigns/${l.email.id}`}>Email: {l.email.name}</Link> : "A record you can't open"}
                  {l.note && <span className="small block">{l.note}</span>}
                </span>
                {canEdit && <ActionForm action={unlinkFromCampaign} fields={{ id: l.id }} label="Remove" busy="Removing…" quiet />}
              </li>
            ))}
          </ul>
        )}
        {canEdit && (choices.contacts.length > 0 || choices.emails.length > 0) && (
          <details className="add-pillar">
            <summary className="btn btn-inline btn-quiet">Link a contact or email campaign</summary>
            <HubForm action={linkToCampaign} className="form-grid" resetOnDone>
              <input type="hidden" name="campaign_id" value={id} />
              <label className="field"><span>Contact</span>
                <select name="contact_id" defaultValue=""><option value="">None</option>{choices.contacts.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
              </label>
              <label className="field"><span>or email campaign</span>
                <select name="email_campaign_id" defaultValue=""><option value="">None</option>{choices.emails.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
              </label>
              <label className="field wide"><span>Note</span><input name="note" maxLength={500} placeholder="Their role in the campaign" /></label>
              <div className="wide form-actions"><Submit busy="Linking…">Link</Submit></div>
            </HubForm>
          </details>
        )}
      </section>

      {canEdit && (
        <section className="panel">
          <h2>Edit campaign</h2>
          <HubForm action={saveCampaign} className="form-grid">
            <input type="hidden" name="id" value={id} />
            <CampaignFields v={c} productions={productions} />
            <div className="wide form-actions"><Submit busy="Saving…">Save campaign</Submit></div>
          </HubForm>
          <ActionForm action={deleteCampaign} fields={{ id }} label="Delete campaign" busy="Deleting…" quiet confirm="Delete this campaign? Its content items are kept and simply leave the campaign." />
        </section>
      )}
    </>
  );
}
