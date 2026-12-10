import Link from "next/link";
import { attachments, pickableAssets, type Target } from "@/lib/marketing/asset-data";
import { attachAsset, detachAsset } from "@/lib/marketing/asset-actions";
import { disclosure, mediaBlockReason, provenanceOf } from "@/lib/marketing/asset-rules";
import { studioToday } from "@/lib/hub/dates";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { ActionForm } from "@/components/hub/ActionForm";
import { AssetThumb, ProvenanceBadge, UsageBadge } from "./AssetView";

/**
 * The "Assets" panel on a content item, campaign or idea. Director only for
 * now (the database returns nothing to anyone else, and the panel isn't shown).
 */
export async function AttachedAssets({ target, id, isOwner, canEdit, lockedReason }: {
  target: Target; id: string; isOwner: boolean; canEdit: boolean; lockedReason?: string | null;
}) {
  if (!isOwner) return null;
  const [list, pick] = await Promise.all([attachments(target, id), canEdit && !lockedReason ? pickableAssets() : Promise.resolve([])]);
  const today = studioToday();
  const attached = new Set(list.map((l) => l.asset.id));
  const options = pick.filter((p) => !attached.has(p.id));
  const notes = [...new Set(list.map((l) => disclosure(l.asset.provenance)).filter((n): n is string => !!n))];
  const what = target === "content" ? "this content" : target === "campaign" ? "this campaign" : "this idea";

  return (
    <section className="panel" aria-labelledby={`h-assets-${target}`}>
      <div className="panel-head"><h2 id={`h-assets-${target}`}>Assets</h2><Link className="link small" href="/marketing/assets">Asset Library</Link></div>
      {lockedReason && <p className="small">{lockedReason}</p>}
      {list.length === 0 ? (
        <div className="empty-state"><p className="small">No assets attached to {what} yet.{canEdit && !lockedReason ? " Pick one from the library below." : ""}</p></div>
      ) : (
        <ul className="asset-strip">
          {list.map((l) => (
            <li key={l.id} className="asset-strip-item">
              <Link href={`/marketing/assets/${l.asset.id}`} className="asset-thumb sm"><AssetThumb a={l.asset} /></Link>
              <div>
                <Link className="link" href={`/marketing/assets/${l.asset.id}`}>{l.asset.title}</Link>
                <span className="asset-badges">
                  <span className="tag tag-sm">{l.role === "media" ? "Media" : "Reference"}</span>
                  <ProvenanceBadge provenance={l.asset.provenance} small />
                  <UsageBadge usage={l.asset.usage_rights} small />
                  {l.asset.status === "archived" && <span className="tag tag-sm tone-muted">Archived</span>}
                </span>
                {l.note && <span className="small block">{l.note}</span>}
              </div>
              {canEdit && !lockedReason && <ActionForm action={detachAsset} fields={{ id: l.id }} label="Remove" busy="Removing…" quiet />}
            </li>
          ))}
        </ul>
      )}
      {notes.map((n) => <p key={n} className="notice tone-warn small">{n}</p>)}
      {canEdit && !lockedReason && (
        options.length === 0 ? (
          <p className="small">{pick.length === 0 ? <>The library is empty. <Link className="link" href="/marketing/assets/new">Add assets</Link> first.</> : "Every asset in the library is already attached here."}</p>
        ) : (
          <HubForm action={attachAsset} className="form-grid" resetOnDone>
            <input type="hidden" name="target" value={target} />
            <input type="hidden" name="target_id" value={id} />
            <label className="field wide"><span>Asset</span>
              <select name="asset_id" required defaultValue="">
                <option value="" disabled>Choose from the library</option>
                {options.map((o) => {
                  const block = mediaBlockReason(o, today);
                  return <option key={o.id} value={o.id}>{o.title} · {provenanceOf(o.provenance).short}{block ? " · reference only" : ""}</option>;
                })}
              </select>
            </label>
            <label className="field"><span>As</span>
              <select name="role" defaultValue="media">
                <option value="media">Media (appears in the work)</option>
                <option value="reference">Reference (planning only)</option>
              </select>
              <span className="hint">Media must be cleared for use. Third-party material is reference only.</span>
            </label>
            <label className="field"><span>Note</span><input name="note" maxLength={500} placeholder="Optional" /></label>
            <div className="wide form-actions"><Submit quiet busy="Attaching…">Attach</Submit></div>
          </HubForm>
        )
      )}
    </section>
  );
}
