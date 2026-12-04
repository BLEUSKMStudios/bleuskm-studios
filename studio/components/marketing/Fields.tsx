import {
  CAMPAIGN_STATUSES, CAMPAIGN_TYPES, CATEGORIES, FORMATS, IDEA_STATUSES, PLATFORMS, TRACKS, VARIANT_TEXT,
} from "@/lib/marketing/content-rules";
import { isoToStudioLocal } from "@/lib/hub/casting-core";

// The form fields for campaigns, ideas, series, content and platform
// versions, shared by the "add" and "edit" forms.

type Choice = { id: string; name: string };
type V = Record<string, unknown> | null | undefined;
const str = (v: V, k: string) => (v && typeof v[k] === "string" ? (v[k] as string) : v && typeof v[k] === "number" ? String(v[k]) : "");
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

function Platforms({ value }: { value: string[] }) {
  return (
    <fieldset className="field wide checks">
      <legend>Platforms</legend>
      {PLATFORMS.filter((p) => p.key !== "custom").map((p) => (
        <label key={p.key} className="check"><input type="checkbox" name="platforms" value={p.key} defaultChecked={value.includes(p.key)} /> {p.label}</label>
      ))}
    </fieldset>
  );
}

export function CampaignFields({ v, productions }: { v?: V; productions: { id: string; title: string }[] }) {
  return (
    <>
      <label className="field wide"><span>Name <em className="req">*</em></span><input name="name" maxLength={200} required defaultValue={str(v, "name")} /></label>
      <label className="field"><span>Type <em className="req">*</em></span>
        <select name="type" required defaultValue={str(v, "type") || ""}>
          <option value="" disabled>Choose a type</option>
          {CAMPAIGN_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
      </label>
      <label className="field"><span>Status</span>
        <select name="status" defaultValue={str(v, "status") || "planning"}>
          {CAMPAIGN_STATUSES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
      </label>
      <label className="field"><span>Category</span>
        <select name="category" defaultValue={str(v, "category")}>
          <option value="">None</option>
          {CATEGORIES.filter((c) => c.key !== "other").map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      </label>
      <Pick name="production_id" label="Film or production (optional)" choices={productions.map((p) => ({ id: p.id, name: p.title }))} value={str(v, "production_id")} none="Not tied to a production" />
      <label className="field"><span>Starts</span><input type="date" name="start_date" defaultValue={str(v, "start_date")} /></label>
      <label className="field"><span>Ends</span><input type="date" name="end_date" defaultValue={str(v, "end_date")} /></label>
      <label className="field"><span>Budget (US dollars)</span><input name="budget_usd" inputMode="decimal" defaultValue={str(v, "budget_usd")} placeholder="Optional" /></label>
      <label className="field wide"><span>Objective</span><textarea name="objective" rows={2} maxLength={2000} defaultValue={str(v, "objective")} /></label>
      <label className="field wide"><span>Audience</span><textarea name="audience" rows={2} maxLength={2000} defaultValue={str(v, "audience")} /></label>
      <label className="field wide"><span>Notes</span><textarea name="notes" rows={3} maxLength={10000} defaultValue={str(v, "notes")} /></label>
    </>
  );
}

export function SeriesFields({ v, pillars }: { v?: V; pillars: Choice[] }) {
  return (
    <>
      <label className="field"><span>Name <em className="req">*</em></span><input name="name" maxLength={200} required defaultValue={str(v, "name")} /></label>
      <label className="field"><span>Cadence</span><input name="cadence" maxLength={100} defaultValue={str(v, "cadence")} placeholder="For example: every Friday" /></label>
      <Pick name="pillar_id" label="Pillar" choices={pillars} value={str(v, "pillar_id")} />
      <Platforms value={arr(v, "platforms")} />
      <label className="field wide"><span>What it is</span><textarea name="description" rows={2} maxLength={5000} defaultValue={str(v, "description")} /></label>
      <label className="field wide"><span>Template notes</span><textarea name="template_notes" rows={3} maxLength={10000} defaultValue={str(v, "template_notes")} placeholder="Structure, recurring hook, sign-off, visual rules" /></label>
    </>
  );
}

export function IdeaFields({ v, pillars, series, campaigns, withStatus }: { v?: V; pillars: Choice[]; series: Choice[]; campaigns: Choice[]; withStatus?: boolean }) {
  return (
    <>
      <label className="field wide"><span>Title <em className="req">*</em></span><input name="title" maxLength={200} required defaultValue={str(v, "title")} /></label>
      <label className="field wide"><span>Hook</span><input name="hook" maxLength={500} defaultValue={str(v, "hook")} placeholder="The first line that stops the scroll" /></label>
      <label className="field wide"><span>Description</span><textarea name="description" rows={3} maxLength={5000} defaultValue={str(v, "description")} /></label>
      <label className="field"><span>Track</span>
        <select name="track" defaultValue={str(v, "track") || "evergreen"}>
          {TRACKS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
      </label>
      <label className="field"><span>Category</span>
        <select name="category" defaultValue={str(v, "category")}>
          <option value="">None</option>
          {CATEGORIES.filter((c) => c.key !== "other").map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      </label>
      <Pick name="pillar_id" label="Pillar" choices={pillars} value={str(v, "pillar_id")} />
      {withStatus && (
        <label className="field"><span>Status</span>
          <select name="status" defaultValue={str(v, "status") || "new"}>
            {IDEA_STATUSES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </label>
      )}
      <Platforms value={arr(v, "platforms")} />
      <label className="field wide"><span>Formats</span><input name="formats" maxLength={300} defaultValue={str(v, "formats")} placeholder="For example: Instagram carousel and TikTok photo mode" /></label>
      <label className="field wide"><span>Visual direction</span><textarea name="visual_direction" rows={2} maxLength={2000} defaultValue={str(v, "visual_direction")} /></label>
      <label className="field wide"><span>Tags (comma-separated)</span><input name="tags" defaultValue={arr(v, "tags").join(", ")} /></label>
      <Pick name="series_id" label="Series" choices={series} value={str(v, "series_id")} />
      <Pick name="campaign_id" label="Campaign" choices={campaigns} value={str(v, "campaign_id")} />
    </>
  );
}

export function ContentFields({ v, pillars, series, campaigns, productions }: { v?: V; pillars: Choice[]; series: Choice[]; campaigns: Choice[]; productions: { id: string; title: string }[] }) {
  return (
    <>
      <label className="field wide"><span>Title <em className="req">*</em></span><input name="title" maxLength={200} required defaultValue={str(v, "title")} /></label>
      <label className="field"><span>Category</span>
        <select name="category" defaultValue={str(v, "category") || "evergreen_editorial"}>
          {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      </label>
      <label className="field"><span>Custom category (if Other)</span><input name="custom_category" maxLength={80} defaultValue={str(v, "custom_category")} /></label>
      <Pick name="pillar_id" label="Pillar" choices={pillars} value={str(v, "pillar_id")} />
      <Pick name="series_id" label="Series" choices={series} value={str(v, "series_id")} />
      <Pick name="campaign_id" label="Campaign" choices={campaigns} value={str(v, "campaign_id")} />
      <Pick name="production_id" label="Film or production" choices={productions.map((p) => ({ id: p.id, name: p.title }))} value={str(v, "production_id")} none="Studio (no production)" />
      <label className="field"><span>Planned for (Central time)</span><input type="datetime-local" name="planned_at" defaultValue={isoToStudioLocal(str(v, "planned_at") || null)} /></label>
      <label className="field"><span>Deadline</span><input type="date" name="deadline" defaultValue={str(v, "deadline")} /></label>
      <label className="field wide"><span>Notes</span><textarea name="notes" rows={3} maxLength={10000} defaultValue={str(v, "notes")} /></label>
    </>
  );
}

export function VariantFields({ v, isNew }: { v?: V; isNew?: boolean }) {
  return (
    <>
      {isNew ? (
        <>
          <label className="field"><span>Platform</span>
            <select name="platform" defaultValue="instagram">
              {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </label>
          <label className="field"><span>Platform name (if Other)</span><input name="custom_platform" maxLength={80} /></label>
        </>
      ) : (
        <>
          <input type="hidden" name="platform" value={str(v, "platform")} />
          <input type="hidden" name="custom_platform" value={str(v, "custom_platform")} />
        </>
      )}
      <label className="field"><span>Format</span>
        <select name="format" defaultValue={str(v, "format")}>
          <option value="">Not set</option>
          {FORMATS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
      </label>
      {VARIANT_TEXT.map((f) => (
        <label key={f.name} className="field wide"><span>{f.label}</span>
          {f.rows === 1 ? <input name={f.name} maxLength={f.max} defaultValue={str(v, f.name)} /> : <textarea name={f.name} rows={f.rows} maxLength={f.max} defaultValue={str(v, f.name)} />}
        </label>
      ))}
    </>
  );
}
