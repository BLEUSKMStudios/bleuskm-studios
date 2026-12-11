import type { ReactNode } from "react";
import {
  ASSET_CATEGORIES, MEDIA_TYPES, PROVENANCE, RELEASES, SERVICE_CATEGORIES, USAGE_RIGHTS,
} from "@/lib/marketing/asset-rules";

// The details form for an asset, shared by upload, link, production link and
// edit. Plain fields (no state), so server and client forms can both use it.

type Choice = { id: string; name: string };
type V = Record<string, unknown> | null | undefined;
const str = (v: V, k: string) => (v && typeof v[k] === "string" ? (v[k] as string) : "");
const arr = (v: V, k: string) => (v && Array.isArray(v[k]) ? (v[k] as string[]) : []);

function Pick({ name, label, choices, value, none = "None" }: { name: string; label: string; choices: Choice[]; value: string; none?: string }) {
  return (
    <label className="field"><span>{label}</span>
      <select name={name} defaultValue={value}>
        <option value="">{none}</option>
        {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
  );
}

function Section({ collapse, title, hint, children }: { collapse: boolean; title: string; hint: string; children: ReactNode }) {
  if (!collapse) return <><h3 className="wide form-sub">{title}</h3>{children}</>;
  return (
    <details className="wide asset-section">
      <summary><strong>{title}</strong> <span className="small">{hint}</span></summary>
      <div className="form-grid asset-section-body">{children}</div>
    </details>
  );
}

export type AssetChoices = {
  productions: { id: string; title: string }[];
  campaigns: Choice[];
  series: Choice[];
  clients: Choice[];
};

/**
 * collapse: on the Add forms, the optional details sit in two closed sections
 * (Organize, Rights and usage) so the required choices and the button stay in
 * view. Closed sections still submit their fields.
 */
export function AssetFields({ v, ch, withTitle = true, media, lockProduction, collapse = false }: {
  v?: V; ch: AssetChoices; withTitle?: boolean; media?: string; lockProduction?: string; collapse?: boolean;
}) {
  return (
    <>
      {withTitle && <label className="field wide"><span>Title <em className="req">*</em></span><input name="title" maxLength={200} required defaultValue={str(v, "title")} /></label>}

      <fieldset className="field wide provenance-pick">
        <legend>What is it? <em className="req">*</em></legend>
        {PROVENANCE.map((p) => (
          <label key={p.key} className="check">
            <input type="radio" name="provenance" value={p.key} required defaultChecked={str(v, "provenance") === p.key} />
            <span><strong>{p.label}</strong><span className="small block">{p.what}</span></span>
          </label>
        ))}
      </fieldset>

      <label className="field"><span>Media type <em className="req">*</em></span>
        {/* Re-chosen when the uploader detects one kind of file (key remounts it). */}
        <select key={media ?? "any"} name="media_type" required defaultValue={str(v, "media_type") || media || ""}>
          <option value="" disabled>Choose</option>
          {MEDIA_TYPES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
        </select>
      </label>
      <Section collapse={collapse} title="Organize" hint="Optional: category, film, campaign, series, client, mood, tags, description">
      <label className="field"><span>Category</span>
        <select name="category" defaultValue={str(v, "category") || "other"}>
          {ASSET_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      </label>
      <label className="field"><span>Service category</span>
        <select name="service_category" defaultValue={str(v, "service_category")}>
          <option value="">Not set</option>
          {SERVICE_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      </label>
      {lockProduction !== undefined ? (
        <label className="field"><span>Film or production</span><input value={lockProduction || "Taken from the production record"} disabled /></label>
      ) : (
        <Pick name="production_id" label="Film or production" choices={ch.productions.map((p) => ({ id: p.id, name: p.title }))} value={str(v, "production_id")} none="Studio (no production)" />
      )}
      <Pick name="campaign_id" label="Campaign" choices={ch.campaigns} value={str(v, "campaign_id")} />
      <Pick name="series_id" label="Content series" choices={ch.series} value={str(v, "series_id")} />
      <label className="field"><span>Client, or brand it was made for</span>
        <input name="client_name" maxLength={200} defaultValue={str(v, "client_name")} />
        <span className="hint">On a speculative or AI concept this always shows as &ldquo;concept for &hellip;, not commissioned&rdquo;.</span>
      </label>
      <Pick name="client_contact_id" label="Client contact (portfolio and BTS only)" choices={ch.clients} value={str(v, "client_contact_id")} none="No contact" />
      <label className="field wide"><span>Creative mood (comma-separated)</span><input name="moods" defaultValue={arr(v, "moods").join(", ")} placeholder="For example: afro-surreal, noir, golden hour, editorial" /></label>
      <label className="field wide"><span>Tags (comma-separated)</span><input name="tags" defaultValue={arr(v, "tags").join(", ")} /></label>
      <label className="field wide"><span>Description</span><textarea name="description" rows={2} maxLength={5000} defaultValue={str(v, "description")} /></label>
      </Section>

      <Section collapse={collapse} title="Rights and usage" hint="Optional now. Set Usage to Cleared before you use it as Media in a post or campaign">
      <label className="field"><span>Usage</span>
        <select name="usage_rights" defaultValue={str(v, "usage_rights") || "pending"}>
          {USAGE_RIGHTS.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
        </select>
        <span className="hint">Third-party references are always Internal only.</span>
      </label>
      <label className="field"><span>Talent / location releases</span>
        <select name="releases" defaultValue={str(v, "releases") || "unknown"}>
          {RELEASES.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
        </select>
      </label>
      <label className="field"><span>Created by</span><input name="creator" maxLength={300} defaultValue={str(v, "creator")} placeholder="Photographer, designer, studio" /></label>
      <label className="field"><span>Rights holder / owner</span><input name="rights_holder" maxLength={300} defaultValue={str(v, "rights_holder")} placeholder="For example: BLEUSKM Studios" /></label>
      <label className="field"><span>License expires</span><input type="date" name="license_expires" defaultValue={str(v, "license_expires")} /></label>
      <label className="field wide"><span>License terms</span><textarea name="license_terms" rows={2} maxLength={5000} defaultValue={str(v, "license_terms")} /></label>
      <label className="field wide"><span>Restrictions</span><textarea name="restrictions" rows={2} maxLength={5000} defaultValue={str(v, "restrictions")} placeholder="Required when usage is Cleared with restrictions (for example: Instagram only, no paid ads, credit the photographer)" /></label>
      </Section>
    </>
  );
}
