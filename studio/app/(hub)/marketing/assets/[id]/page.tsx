import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSignedIn } from "@/lib/auth/session";
import { isUuid } from "@/lib/sections";
import { choices, linkChoices } from "@/lib/marketing/content-data";
import { asset, attachTargets, clientContacts, credits, usages, versions } from "@/lib/marketing/asset-data";
import {
  addCredit, addLinkVersion, attachAsset, deleteAsset, detachAsset, makeVersionCurrent, removeCredit, saveAsset, setAssetStatus,
} from "@/lib/marketing/asset-actions";
import {
  LINK_ROLES, assetCategoryLabel, contentLocked, licenseState, mediaBlockReason, mediaTypeLabel, provenanceOf, releasesLabel,
  serviceLabel, sourceKindLabel, usageOf,
} from "@/lib/marketing/asset-rules";
import { CAMPAIGN_STATUSES, CONTENT_STATUSES, IDEA_STATUSES, statusOf } from "@/lib/marketing/content-rules";
import { formatBytes } from "@/lib/hub/script-files";
import { writeBlockReason } from "@/lib/hub/env";
import { studioToday } from "@/lib/hub/dates";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { ActionForm } from "@/components/hub/ActionForm";
import { LocalTime } from "@/components/hub/LocalTime";
import { AssetFields } from "@/components/marketing/assets/AssetFields";
import { VersionUploader } from "@/components/marketing/assets/VersionUploader";
import { AssetPreview, AssetTruth, LicenseBadge, ProvenanceBadge, UsageBadge } from "@/components/marketing/assets/AssetView";

export const metadata = { title: "Asset · BLEUSKM Studio OS" };

export default async function AssetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireSignedIn();
  if (!me.isOwner) return <NoAccess what="the Asset Library (director only for now)" />;
  const { id } = await params;
  const sp = await searchParams;
  if (!isUuid(id)) notFound();
  const a = await asset(id);
  if (!a) notFound();
  const linked = a.source_kind.startsWith("production_");
  const [vs, cr, used, targets, c, clients, people] = await Promise.all([
    linked ? Promise.resolve([]) : versions(id), credits(id), usages(id), attachTargets(), choices(), clientContacts(), linkChoices(),
  ]);
  const blocked = writeBlockReason();
  const canEdit = !blocked;
  const live = a.status === "active";
  const today = studioToday();
  const p = provenanceOf(a.provenance);
  const u = usageOf(a.usage_rights);
  const mediaBlock = mediaBlockReason(a, today);
  const lic = licenseState(a.license_expires, today);
  const ch = { productions: c.productions, campaigns: c.campaigns, series: c.series, clients };
  const usedIn = (x: (typeof used)[number]) =>
    x.content ? { href: `/marketing/content/${x.content.id}`, name: x.content.title, kind: "Content", st: statusOf(CONTENT_STATUSES, x.content.status), locked: contentLocked(x.content.status) }
      : x.campaign ? { href: `/marketing/campaigns/${x.campaign.id}`, name: x.campaign.name, kind: "Campaign", st: statusOf(CAMPAIGN_STATUSES, x.campaign.status), locked: false }
        : x.idea ? { href: `/marketing/ideas/${x.idea.id}`, name: x.idea.title, kind: "Idea", st: statusOf(IDEA_STATUSES, x.idea.status), locked: false } : null;

  return (
    <>
      <PageHead title={a.title} lead={<><ProvenanceBadge provenance={a.provenance} /> <UsageBadge usage={a.usage_rights} />{a.status === "archived" ? <> <span className="tag tone-muted">Archived</span></> : null} · <Link className="link" href="/marketing/assets">Asset Library</Link></>} />
      {sp.added === "link" && <p className="msg" role="status">Added. The file stays at its link; Studio OS keeps the link and the details.</p>}
      {sp.added === "production" && <p className="msg" role="status">Linked. Nothing was copied: this points at the production&apos;s own record.</p>}
      {blocked && <p className="msg warn">{blocked}</p>}
      {a.status === "archived" && <p className="msg warn">Archived {a.archived_at ? <LocalTime iso={a.archived_at} /> : null}. It&apos;s hidden from the library and can&apos;t be newly attached. Restore it below to use it again.</p>}
      {lic === "expired" && <p className="msg warn">The license expired on {a.license_expires}. It can&apos;t be attached as media until the license is updated.</p>}

      <div className="asset-detail">
        <section className="panel" aria-label="Preview">
          <AssetPreview a={a} />
          {a.view_url && a.view_signed && <p className="small">Private preview link, valid for one hour. <a className="link" href={a.view_url} target="_blank" rel="noopener noreferrer">Open in a new tab</a></p>}
        </section>
        <section className="panel" aria-labelledby="h-facts">
          <h2 id="h-facts">Details</h2>
          <AssetTruth a={a} />
          <dl className="facts">
            <div className="fact"><dt>What it is</dt><dd>{p.label}<span className="small block">{p.what}</span></dd></div>
            <div className="fact"><dt>Usage</dt><dd>{u.label}<span className="small block">{u.what}</span></dd></div>
            {a.restrictions && <div className="fact"><dt>Restrictions</dt><dd>{a.restrictions}</dd></div>}
            {a.license_terms && <div className="fact"><dt>License</dt><dd>{a.license_terms}</dd></div>}
            <div className="fact"><dt>License expires</dt><dd>{a.license_expires ?? "No end date"} <LicenseBadge expires={a.license_expires} today={today} /></dd></div>
            <div className="fact"><dt>Releases</dt><dd>{releasesLabel(a.releases)}</dd></div>
            <div className="fact"><dt>Created by</dt><dd>{a.creator ?? "Not recorded"}</dd></div>
            <div className="fact"><dt>Rights holder</dt><dd>{a.rights_holder ?? "Not recorded"}</dd></div>
            <div className="fact"><dt>Type</dt><dd>{mediaTypeLabel(a.media_type)} · {assetCategoryLabel(a.category)}{a.service_category ? ` · ${serviceLabel(a.service_category)}` : ""}</dd></div>
            <div className="fact"><dt>Production</dt><dd>{a.production ? <Link className="link" href={`/productions/${a.production.slug}`}>{a.production.title}</Link> : "Studio"}</dd></div>
            {a.campaign && <div className="fact"><dt>Campaign</dt><dd><Link className="link" href={`/marketing/campaigns/${a.campaign_id}`}>{a.campaign.name}</Link></dd></div>}
            {a.series && <div className="fact"><dt>Series</dt><dd><Link className="link" href={`/marketing/series/${a.series_id}`}>{a.series.name}</Link></dd></div>}
            {a.moods.length > 0 && <div className="fact"><dt>Mood</dt><dd>{a.moods.map((m) => <Link key={m} className="tag tag-sm" href={`/marketing/assets?mood=${encodeURIComponent(m)}`}>{m}</Link>)}</dd></div>}
            {a.tags.length > 0 && <div className="fact"><dt>Tags</dt><dd>{a.tags.join(", ")}</dd></div>}
            <div className="fact"><dt>Source</dt><dd>{sourceKindLabel(a.source_kind)}
              {a.document && <> · <Link className="link" href={`/documents/${a.document.id}`}>{a.document.title}</Link></>}
              {a.deliverable && <> · <Link className="link" href={`/deliverables/${a.deliverable.id}`}>{a.deliverable.name}</Link></>}
              {linked && !a.document && !a.deliverable && <> · the linked record was removed</>}
              {a.current?.file_name && <span className="small block">{a.current.file_name} · {formatBytes(a.current.size_bytes)}</span>}
            </dd></div>
            {cr.length > 0 && <div className="fact"><dt>Credits</dt><dd>{cr.map((x) => `${x.role}: ${x.name}`).join(" · ")}</dd></div>}
            {a.description && <div className="fact"><dt>Description</dt><dd>{a.description}</dd></div>}
            <div className="fact"><dt>Added</dt><dd><LocalTime iso={a.created_at} /> · changed <LocalTime iso={a.updated_at} /></dd></div>
          </dl>
        </section>
      </div>

      <section className="panel" aria-labelledby="h-used">
        <h2 id="h-used">Used in</h2>
        {used.length === 0 ? <div className="empty-state"><p className="small">Not attached to any content, campaign or idea yet.</p></div> : (
          <ul className="activity">
            {used.map((x) => {
              const t = usedIn(x);
              if (!t) return null;
              return (
                <li key={x.id}>
                  <span><span className="small">{t.kind}</span> <Link className="link" href={t.href}>{t.name}</Link><span className={`tag tag-sm tone-${t.st.tone}`}>{t.st.label}</span><span className="tag tag-sm">{x.role === "media" ? "Media" : "Reference"}</span>{x.note ? <span className="small block">{x.note}</span> : null}</span>
                  {canEdit && !t.locked && <ActionForm action={detachAsset} fields={{ id: x.id }} label="Remove" busy="Removing…" quiet />}
                  {t.locked && <span className="small">Locked while the content is {t.st.label.toLowerCase()}</span>}
                </li>
              );
            })}
          </ul>
        )}
        {canEdit && live && (
          <details className="add-pillar">
            <summary className="btn btn-inline btn-quiet">Attach to content, a campaign or an idea</summary>
            <HubForm action={attachAsset} className="form-grid">
              <input type="hidden" name="asset_id" value={id} />
              <label className="field wide"><span>Attach to <em className="req">*</em></span>
                <select name="to" required defaultValue="">
                  <option value="" disabled>Choose</option>
                  {targets.content.length > 0 && <optgroup label="Content drafts">{targets.content.map((x) => <option key={x.id} value={`content:${x.id}`}>{x.name}</option>)}</optgroup>}
                  {targets.campaigns.length > 0 && <optgroup label="Campaigns">{targets.campaigns.map((x) => <option key={x.id} value={`campaign:${x.id}`}>{x.name}</option>)}</optgroup>}
                  {targets.ideas.length > 0 && <optgroup label="Idea Bank">{targets.ideas.map((x) => <option key={x.id} value={`idea:${x.id}`}>{x.name}</option>)}</optgroup>}
                </select>
                <span className="hint">Content that&apos;s in review, approved or published is locked and isn&apos;t listed.</span>
              </label>
              <label className="field"><span>As</span>
                <select name="role" defaultValue={mediaBlock ? "reference" : "media"}>
                  {LINK_ROLES.map((r) => <option key={r.key} value={r.key} disabled={r.key === "media" && !!mediaBlock}>{r.label}</option>)}
                </select>
                {mediaBlock && <span className="hint">Reference only: {mediaBlock}</span>}
              </label>
              <label className="field"><span>Note</span><input name="note" maxLength={500} placeholder="Optional, for example: slide 3" /></label>
              <div className="wide form-actions"><Submit busy="Attaching…">Attach</Submit></div>
            </HubForm>
          </details>
        )}
      </section>

      {canEdit && (
        <section className="panel" aria-labelledby="h-edit">
          <h2 id="h-edit">Edit details</h2>
          <HubForm action={saveAsset} className="form-grid">
            <input type="hidden" name="id" value={id} />
            <AssetFields v={a} ch={ch} />
            <div className="wide form-actions"><Submit busy="Saving…">Save</Submit></div>
          </HubForm>
        </section>
      )}

      <section className="panel" aria-labelledby="h-credits">
        <h2 id="h-credits">Creator credits</h2>
        {cr.length === 0 ? <p className="small">No credits yet. Add the photographer, director, designer, talent or anyone else to credit.</p> : (
          <ul className="activity">
            {cr.map((x) => (
              <li key={x.id}>
                <span><strong>{x.role}</strong> · {x.contact_id ? <Link className="link" href={`/contacts/${x.contact_id}`}>{x.name}</Link> : x.name}</span>
                {canEdit && <ActionForm action={removeCredit} fields={{ id: x.id }} label="Remove" busy="Removing…" quiet />}
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <HubForm action={addCredit} className="form-grid" resetOnDone>
            <input type="hidden" name="asset_id" value={id} />
            <label className="field"><span>Role <em className="req">*</em></span><input name="role" maxLength={120} required placeholder="Photographer" /></label>
            <label className="field"><span>Name <em className="req">*</em></span><input name="name" maxLength={200} required /></label>
            <label className="field wide"><span>Contact (optional)</span>
              <select name="contact_id" defaultValue="">
                <option value="">Not in Contacts</option>
                {people.contacts.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </label>
            <div className="wide form-actions"><Submit quiet busy="Adding…">Add credit</Submit></div>
          </HubForm>
        )}
      </section>

      {!linked && (
        <section className="panel" aria-labelledby="h-versions">
          <h2 id="h-versions">Versions</h2>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Version</th><th>File or link</th><th>What changed</th><th>Added</th><th></th></tr></thead>
              <tbody>
                {vs.map((v) => (
                  <tr key={v.id}>
                    <th scope="row">v{v.version}{v.id === a.current_version_id && <span className="tag tag-sm tone-good">Current</span>}</th>
                    <td className="small">{v.view_url ? <a className="link" href={v.view_url} target="_blank" rel="noopener noreferrer">{v.file_name ?? v.external_url}</a> : (v.file_name ?? v.external_url)}{v.size_bytes ? ` · ${formatBytes(v.size_bytes)}` : ""}</td>
                    <td className="small">{v.note ?? "—"}</td>
                    <td className="small nowrap"><LocalTime iso={v.created_at} />{v.author ? ` · ${v.author}` : ""}</td>
                    <td>{canEdit && live && v.id !== a.current_version_id && <ActionForm action={makeVersionCurrent} fields={{ asset_id: id, version_id: v.id }} label="Make current" busy="Saving…" quiet />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canEdit && live && (
            <div className="split-2">
              <div>
                <h3>Upload a new version</h3>
                <VersionUploader assetId={id} />
              </div>
              <div>
                <h3>Or add a new link</h3>
                <HubForm action={addLinkVersion} className="form-grid" resetOnDone>
                  <input type="hidden" name="asset_id" value={id} />
                  <label className="field wide"><span>Link</span><input name="url" type="url" required maxLength={1000} placeholder="https://" /></label>
                  <label className="field wide"><span>What changed (optional)</span><input name="note" maxLength={500} /></label>
                  <div className="wide form-actions"><Submit quiet busy="Adding…">Add link version</Submit></div>
                </HubForm>
              </div>
            </div>
          )}
          <p className="small">Every version is kept. Earlier files stay private and can be made current again.</p>
        </section>
      )}

      {canEdit && (
        <section className="panel" aria-labelledby="h-archive">
          <h2 id="h-archive">{live ? "Archive" : "Restore or delete"}</h2>
          <div className="row-actions">
            {live ? (
              <ActionForm action={setAssetStatus} fields={{ id, status: "archived" }} label="Archive" busy="Archiving…" quiet confirm="Archive this asset? It's hidden from the library and can't be newly attached; where it's already used, it stays." />
            ) : (
              <>
                <ActionForm action={setAssetStatus} fields={{ id, status: "active" }} label="Restore to the library" busy="Restoring…" />
                {used.length === 0 && <ActionForm action={deleteAsset} fields={{ id }} label="Delete permanently" busy="Deleting…" quiet confirm={linked ? "Delete this library entry? The production's own record and file are not touched." : "Delete this asset and every stored version of its file? This can't be undone."} />}
              </>
            )}
          </div>
          {!live && used.length > 0 && <p className="small">It&apos;s attached in {used.length} {used.length === 1 ? "place" : "places"}, so it can&apos;t be deleted. Remove those attachments first, or keep it archived.</p>}
          {linked && <p className="small">Archiving or deleting a linked entry never touches the production&apos;s own record or file.</p>}
        </section>
      )}
    </>
  );
}
