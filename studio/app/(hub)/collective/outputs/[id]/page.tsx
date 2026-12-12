import Link from "next/link";
import { notFound } from "next/navigation";
import { campaignChoices, draftsFrom, output } from "@/lib/collective/data";
import { decideOutput } from "@/lib/collective/actions";
import { DESTINATION, KIND_LABEL, LINE_LABEL, OUTPUT_STATUS, statusOf } from "@/lib/collective/rules";
import { isUuid } from "@/lib/sections";
import { ProposalBody } from "@/components/collective/Proposal";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { LocalTime } from "@/components/hub/LocalTime";
import { PageHead } from "@/components/hub/Page";

export const metadata = { title: "Proposal · Agent HQ" };
export const dynamic = "force-dynamic";

const PLATFORM_NAME: Record<string, string> = { instagram: "Instagram", tiktok: "TikTok", echos: "Echos", newsletter: "Newsletter" };
const PROMOTED_HREF: Record<string, string> = { mkt_ideas: "/marketing/ideas", mkt_campaigns: "/marketing/campaigns", mkt_content: "/marketing/content" };

export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const r = await output(id);
  if (!r) notFound();
  const { output: o, evidence, task } = r;
  const st = statusOf(OUTPUT_STATUS, o.status);
  const open = o.status === "pending" || o.status === "duplicate";
  const body = o.edited_body ?? o.body;
  const posts = o.kind === "content_draft" && Array.isArray(body.posts) ? (body.posts as unknown[]).length : 0;
  const [campaigns, drafts] = await Promise.all([
    open && posts > 0 ? campaignChoices() : Promise.resolve([]),
    !open && o.promoted_table === "mkt_content" ? draftsFrom(o.id) : Promise.resolve([]),
  ]);
  const proposed = typeof body.campaign_id === "string" && campaigns.some((c) => c.id === body.campaign_id) ? (body.campaign_id as string) : null;

  return (
    <>
      <PageHead title={o.title} lead={<>{KIND_LABEL[o.kind] ?? o.kind}{o.line ? ` · ${LINE_LABEL[o.line]}` : ""} · <span className={`tag tag-sm tone-${st.tone}`}>{st.label}</span></>}>
        {task && <Link className="link small" href={`/collective/tasks/${task.id}`}>Task and cost</Link>}
      </PageHead>

      {o.status === "duplicate" && o.duplicate_of && <p className="notice tone-warn">This looks the same as <Link className="link" href={`/collective/outputs/${o.duplicate_of}`}>an earlier proposal</Link>.</p>}
      {o.summary && <p className="lead-line">{o.summary}</p>}

      <section className="panel"><ProposalBody kind={o.kind} body={body} /></section>

      {evidence.length > 0 && (
        <section className="panel" aria-labelledby="h-ev">
          <h2 id="h-ev">Sources found by research</h2>
          <ul className="plain-list">
            {evidence.map((e) => (
              <li key={e.id}>
                {e.url ? <a className="link" href={e.url} target="_blank" rel="noopener noreferrer nofollow">{e.title || e.url}</a> : e.title}
                <span className="small block">{e.url}{e.fresh_until ? ` · recheck after ${e.fresh_until.slice(0, 10)}` : ""}</span>
              </li>
            ))}
          </ul>
          <p className="small">Check each source before publishing anything built on it. Facts are only as good as their sources.</p>
        </section>
      )}

      {open ? (
        <section className="panel" aria-labelledby="h-decide">
          <h2 id="h-decide">Your decision</h2>
          <p className="small">{posts > 1 ? `Accepting creates ${posts} separate Content drafts, one per post, each edited and approved on its own.` : DESTINATION[o.kind] ? `Accepting creates a record in ${DESTINATION[o.kind]}.` : "Accepting keeps this in the Collective as accepted work (it creates nothing elsewhere)."} Nothing is published, sent or scheduled.</p>
          <HubForm action={decideOutput} className="form-grid">
            <input type="hidden" name="id" value={o.id} />
            <input type="hidden" name="original_title" value={o.title} />
            {posts > 0 && (
              <label className="field wide">
                <span>{posts > 1 ? "Campaign for all the drafts" : "Campaign"}</span>
                <select name="campaign_choice" defaultValue={proposed ?? (posts > 1 ? "new" : "none")}>
                  <option value="new">New campaign (Planning): {String(body.title ?? o.title).slice(0, 80)}</option>
                  <option value="none">No campaign</option>
                  {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.status})</option>)}
                </select>
              </label>
            )}
            <label className="field wide"><span>{posts > 1 ? "Title of the set (each draft keeps its own title)" : "Title"}</span><input name="title" defaultValue={String(body.title ?? body.name ?? o.title)} maxLength={200} /></label>
            {o.kind === "content_draft" && typeof body.suggested_date === "string" && (
              <label className="check wide"><input type="checkbox" name="use_suggested_date" /> <span>Put it on the calendar on {body.suggested_date} (still a draft)</span></label>
            )}
            <label className="field wide"><span>Reason (if rejecting, optional)</span><input name="reason" maxLength={2000} /></label>
            <div className="wide form-actions">
              <button className="btn btn-inline" type="submit" name="decision" value="accept">{DESTINATION[o.kind] ? "Accept as draft" : "Accept"}</button>
              <button className="btn btn-inline btn-quiet" type="submit" name="decision" value="reject">Reject</button>
            </div>
          </HubForm>
        </section>
      ) : (
        <section className="panel">
          {o.status === "rejected" ? (
            <p className="msg" role="status">Rejected. Nothing was created.</p>
          ) : o.status === "accepted" || o.status === "edited_accepted" ? (
            drafts.length > 1 ? (
              <p className="msg" role="status">Accepted. {drafts.length} separate drafts saved to Content{drafts[0].campaign_id ? ", on the same campaign" : ""}. Nothing was published or scheduled.</p>
            ) : (
            <p className="msg" role="status">Accepted. {o.promoted_table ? `Saved to ${o.promoted_table === "mkt_content" ? "Content (as a draft)" : o.promoted_table === "mkt_campaigns" ? "Campaigns (planning)" : "the Idea Bank"}.` : "Kept here as accepted work."} Nothing was published or scheduled.</p>
            )
          ) : null}
          <p className="small">Decided <LocalTime iso={o.decided_at} />.{o.reject_reason ? ` Reason: ${o.reject_reason}` : ""}</p>
          {drafts.length > 1 ? (
            <>
              <p className="small">{drafts.length} separate drafts were created{drafts[0].campaign_id ? ", on the same campaign" : ""}:</p>
              <ul className="plain-list">
                {drafts.map((d) => <li key={d.id}><Link className="link" href={`/marketing/content/${d.id}`}>{d.title}</Link> <span className="small">({d.platforms.map((x) => PLATFORM_NAME[x] ?? x).join(", ")})</span></li>)}
              </ul>
              {drafts[0].campaign_id && <p><Link className="link" href={`/marketing/campaigns/${drafts[0].campaign_id}`}>Open the campaign</Link></p>}
            </>
          ) : o.promoted_table && o.promoted_id ? (
            <p><Link className="link" href={`${PROMOTED_HREF[o.promoted_table]}/${o.promoted_id}`}>Open the draft it created</Link></p>
          ) : null}
        </section>
      )}
    </>
  );
}
