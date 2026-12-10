import Link from "next/link";
import { notFound } from "next/navigation";
import { isUuid } from "@/lib/sections";
import { marketingAccess } from "@/lib/marketing/data";
import { approvals, choices, content, revisions, variants } from "@/lib/marketing/content-data";
import {
  CONTENT_STATUSES, VARIANT_TEXT, categoryLabel, editWarning, editable, formatLabel, movesFor, platformLabel, statusOf,
} from "@/lib/marketing/content-rules";
import {
  deleteContent, deleteVariant, duplicateContent, markPublished, moveContent, saveContent, saveVariant,
} from "@/lib/marketing/content-actions";
import { writeBlockReason } from "@/lib/hub/env";
import { formatStudioTime } from "@/lib/hub/casting-core";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { ActionForm } from "@/components/hub/ActionForm";
import { LocalTime } from "@/components/hub/LocalTime";
import { ContentFields, VariantFields } from "@/components/marketing/Fields";
import { AttachedAssets } from "@/components/marketing/assets/AttachedAssets";
import { contentLocked } from "@/lib/marketing/asset-rules";

export const metadata = { title: "Content · BLEUSKM Studio OS" };

const DECISION: Record<string, string> = {
  submitted: "Submitted for approval",
  withdrawn: "Withdrawn",
  approved: "Approved",
  rejected: "Rejected",
  needs_revision: "Revision requested",
  changed_after_approval: "Changed after submission or approval (sent back automatically)",
  ready_to_publish: "Marked ready to publish",
  published: "Marked published",
};

const withCurrent = (list: { id: string; name: string }[], id: string | null, label: string) =>
  id && !list.some((x) => x.id === id) ? [...list, { id, name: label }] : list;

// One content item: details, a version per platform, status and approval,
// the approval log and the draft history.
export default async function ContentItem({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!isUuid(id)) notFound();
  const access = await marketingAccess();
  if (access.marketing === "none") return <NoAccess what="Content" />;
  const c = await content(id);
  if (!c) notFound();
  const [vs, log, history, ch] = await Promise.all([variants(id), approvals(id), revisions(id), choices()]);
  const blocked = writeBlockReason();
  const canEdit = access.marketing === "edit" && !blocked;
  const st = statusOf(CONTENT_STATUSES, c.status);
  const open = editable(c.status);
  const warn = editWarning(c.status);
  const moves = movesFor(c.status, access.isOwner);
  const lists = {
    pillars: withCurrent(ch.pillars, c.pillar_id, "(retired pillar)"),
    series: withCurrent(ch.series, c.series_id, "(paused series)"),
    campaigns: withCurrent(ch.campaigns, c.campaign_id, "(finished campaign)"),
  };

  return (
    <>
      <PageHead title={c.title} lead={<><span className={`tag tone-${st.tone}`}>{st.label}</span> · {categoryLabel(c.category, c.custom_category)}{c.planned_at ? <> · planned for {formatStudioTime(c.planned_at)}</> : null} · <Link className="link" href="/marketing/content">All content</Link></>}>
        {canEdit && <ActionForm action={duplicateContent} fields={{ id }} label="Duplicate" busy="Copying…" quiet />}
      </PageHead>
      {sp.created && <p className="msg" role="status">Created. Write each platform&apos;s version below, then submit it for approval.</p>}
      {sp.copied && <p className="msg" role="status">This is a copy, saved as a new draft.</p>}
      {sp.fromIdea && <p className="msg" role="status">Made from the idea. Its platforms are set up below; the idea is marked as used.</p>}
      {blocked && <p className="msg warn">{blocked}</p>}
      {c.review_note && ["needs_revision", "rejected"].includes(c.status) && <p className="msg warn"><strong>{c.status === "rejected" ? "Rejected" : "Needs revision"}:</strong> {c.review_note}</p>}

      <section className="panel" aria-labelledby="h-status">
        <h2 id="h-status">Status and approval</h2>
        <dl className="facts">
          <div className="fact"><dt>Status</dt><dd>{st.label}</dd></div>
          <div className="fact"><dt>Submitted</dt><dd>{c.submitted_at ? <LocalTime iso={c.submitted_at} /> : "Not submitted"}</dd></div>
          <div className="fact"><dt>Approval</dt><dd>{c.approved_at ? <>Approved <LocalTime iso={c.approved_at} /> (this exact wording on every platform)</> : c.status === "in_review" ? "Waiting for the owner" : "Not approved"}</dd></div>
          {c.published_url && <div className="fact"><dt>Published</dt><dd><a className="link" href={c.published_url} target="_blank" rel="noopener noreferrer">{c.published_url}</a>{c.published_at ? <> · <LocalTime iso={c.published_at} /></> : null}</dd></div>}
        </dl>
        {canEdit && moves.length > 0 && (
          <div className="row-actions">
            {moves.filter((m) => !m.note).map((m) => (
              <ActionForm key={m.to} action={moveContent} fields={{ id, to: m.to }} label={m.label} busy="Saving…" quiet={m.quiet}
                confirm={m.to === "approved" ? "Approve this exact wording on every platform? Any later edit sends it back to Needs revision." : m.confirm} />
            ))}
          </div>
        )}
        {canEdit && moves.some((m) => m.note) && (
          <details className="add-pillar">
            <summary className="btn btn-inline btn-quiet">Ask for a revision or reject</summary>
            <HubForm action={moveContent} className="form-grid">
              <input type="hidden" name="id" value={id} />
              <label className="field wide"><span>What needs to change <em className="req">*</em></span><textarea name="note" rows={2} maxLength={2000} required /></label>
              <label className="field"><span>Decision</span>
                <select name="to" defaultValue="needs_revision"><option value="needs_revision">Ask for a revision</option><option value="rejected">Reject</option></select>
              </label>
              <div className="wide form-actions"><Submit busy="Saving…">Send back</Submit></div>
            </HubForm>
          </details>
        )}
        {c.status === "in_review" && !access.isOwner && <p className="small">Submitted. The owner approves it before it can be published.</p>}
        {canEdit && c.status === "ready_to_publish" && (
          <HubForm action={markPublished} className="form-grid">
            <input type="hidden" name="id" value={id} />
            <label className="field wide"><span>Public link to the post</span><input name="published_url" type="url" placeholder="https://www.instagram.com/p/…" required /></label>
            <label className="check wide"><input type="checkbox" name="confirm" /> <span>It&apos;s live at that link, with the approved wording.</span></label>
            <div className="wide form-actions"><Submit busy="Saving…">Mark published</Submit><span className="small">Studio OS doesn&apos;t post anything itself. Post it, then record the link here.</span></div>
          </HubForm>
        )}
      </section>

      <section className="panel" aria-labelledby="h-versions">
        <h2 id="h-versions">Platform versions</h2>
        {warn && open && canEdit && <p className="msg warn">{warn}</p>}
        {!open && <p className="small">{c.status === "published" ? "Published content is locked. Duplicate it to make a new version." : "Archived. Bring it back as a draft to edit it."}</p>}
        {vs.length === 0 && <div className="empty-state"><p className="small">No platform versions yet. Add one below: Instagram, TikTok, Echos, a newsletter, or another platform.</p></div>}
        <ul className="variant-list">
          {vs.map((v) => (
            <li key={v.id} id={`v-${v.platform}`}>
              <h3>{platformLabel(v.platform, v.custom_platform)}{v.format ? <span className="tag tag-sm">{formatLabel(v.format)}</span> : null}</h3>
              {canEdit && open ? (
                <>
                  <HubForm action={saveVariant} className="form-grid">
                    <input type="hidden" name="id" value={v.id} />
                    <input type="hidden" name="content_id" value={id} />
                    <VariantFields v={v} />
                    <div className="wide form-actions"><Submit quiet busy="Saving…">Save {platformLabel(v.platform, v.custom_platform)}</Submit></div>
                  </HubForm>
                  <ActionForm action={deleteVariant} fields={{ id: v.id }} label="Remove this platform" busy="Removing…" quiet confirm={`Remove the ${platformLabel(v.platform, v.custom_platform)} version? Its text stays in the draft history.`} />
                </>
              ) : (
                <dl className="brand-read">
                  {VARIANT_TEXT.filter((f) => v[f.name]).map((f) => <div key={f.name}><dt>{f.label}</dt><dd>{v[f.name]}</dd></div>)}
                </dl>
              )}
            </li>
          ))}
        </ul>
        {canEdit && open && (
          <details className="add-pillar" open={vs.length === 0}>
            <summary className="btn btn-inline btn-quiet">Add a platform</summary>
            <HubForm action={saveVariant} className="form-grid" resetOnDone>
              <input type="hidden" name="content_id" value={id} />
              <VariantFields isNew />
              <div className="wide form-actions"><Submit busy="Adding…">Add platform</Submit></div>
            </HubForm>
          </details>
        )}
      </section>

      <AttachedAssets target="content" id={id} isOwner={access.isOwner} canEdit={canEdit}
        lockedReason={contentLocked(c.status) ? `Media is locked while this content is ${st.label.toLowerCase()}, so the approved post can't change underneath its approval. Bring it back to draft to change it.` : null} />

      <section className="panel" aria-labelledby="h-details">
        <h2 id="h-details">Details</h2>
        {canEdit && open ? (
          <HubForm action={saveContent} className="form-grid">
            <input type="hidden" name="id" value={id} />
            <ContentFields v={c} pillars={lists.pillars} series={lists.series} campaigns={lists.campaigns} productions={ch.productions} />
            <div className="wide form-actions"><Submit busy="Saving…">Save details</Submit>{warn && <span className="small">Changing the title counts as an edit to the wording.</span>}</div>
          </HubForm>
        ) : (
          <dl className="facts">
            <div className="fact"><dt>Campaign</dt><dd>{lists.campaigns.find((x) => x.id === c.campaign_id)?.name ?? "None"}</dd></div>
            <div className="fact"><dt>Series</dt><dd>{lists.series.find((x) => x.id === c.series_id)?.name ?? "None"}</dd></div>
            <div className="fact"><dt>Pillar</dt><dd>{lists.pillars.find((x) => x.id === c.pillar_id)?.name ?? "None"}</dd></div>
            <div className="fact"><dt>Notes</dt><dd>{c.notes ?? "None"}</dd></div>
          </dl>
        )}
        {c.idea_id && <p className="small">Made from <Link className="link" href={`/marketing/ideas/${c.idea_id}`}>an idea in the Idea Bank</Link>.</p>}
      </section>

      <section className="panel" aria-labelledby="h-log">
        <h2 id="h-log">Approval history</h2>
        <p className="small">Every submission and decision, with the fingerprint of the exact wording. This log can&apos;t be edited or deleted.</p>
        {log.length === 0 ? <div className="empty-state"><p className="small">Not submitted yet.</p></div> : (
          <ul className="activity">
            {log.map((d) => (
              <li key={d.id}>
                <span>{DECISION[d.decision] ?? d.decision}{d.who ? ` by ${d.who}` : ""}{d.note ? <span className="small block">“{d.note}”</span> : null}
                  {d.fingerprint ? <span className="small block mono" title={d.fingerprint}>Fingerprint {d.fingerprint.slice(0, 12)}…</span> : null}</span>
                <span className="small"><LocalTime iso={d.decided_at} /></span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel" aria-labelledby="h-history">
        <h2 id="h-history">Draft history</h2>
        <p className="small">A snapshot is kept every time the wording changes. History can&apos;t be edited or deleted.</p>
        <ul className="versions">
          {history.map((r, i) => {
            const snap = r.snapshot as { title?: string; variants?: Record<string, string | null>[] };
            return (
              <li key={r.id}>
                <details>
                  <summary>
                    <strong>{i === 0 ? "Latest" : `Earlier version ${history.length - i}`}</strong> <span className="tag tag-sm">{statusOf(CONTENT_STATUSES, r.status).label}</span>
                    <span className="small block">Saved <LocalTime iso={r.created_at} />{r.author ? ` by ${r.author}` : ""} · fingerprint {r.fingerprint.slice(0, 12)}…</span>
                  </summary>
                  <dl className="brand-read">
                    <div><dt>Title</dt><dd>{snap.title}</dd></div>
                    {(snap.variants ?? []).map((v, k) => (
                      <div key={k}><dt>{platformLabel(v.platform, v.custom_platform)}</dt><dd>{VARIANT_TEXT.map((f) => v[f.name] ? `${f.label}: ${v[f.name]}` : null).filter(Boolean).join("\n\n") || "Empty"}</dd></div>
                    ))}
                  </dl>
                </details>
              </li>
            );
          })}
        </ul>
      </section>

      {canEdit && !["approved", "ready_to_publish", "published"].includes(c.status) && (
        <section className="panel">
          <ActionForm action={deleteContent} fields={{ id }} label="Delete this content" busy="Deleting…" quiet confirm="Delete this content item? Its draft history and approval log are kept." />
        </section>
      )}
    </>
  );
}
