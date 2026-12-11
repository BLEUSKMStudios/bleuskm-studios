import { references } from "@/lib/collective/data";
import { saveReference } from "@/lib/collective/actions";
import { REFERENCE_KINDS, REFERENCE_ORIGINS } from "@/lib/collective/rules";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { LocalTime } from "@/components/hub/LocalTime";
import { PageHead } from "@/components/hub/Page";

export const metadata = { title: "Reference library · Agent HQ" };
export const dynamic = "force-dynamic";

type Ref = Awaited<ReturnType<typeof references>>[number];

function Fields({ r }: { r?: Ref }) {
  return (
    <>
      {r && <input type="hidden" name="id" value={r.id} />}
      <label className="field wide"><span>Title</span><input name="title" maxLength={200} required defaultValue={r?.title} /></label>
      <label className="field"><span>From</span><select name="origin" defaultValue={r?.origin ?? "rocky"}>{REFERENCE_ORIGINS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
      <label className="field"><span>Kind</span><select name="kind" defaultValue={r?.kind ?? "competitive_analysis"}>{REFERENCE_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></label>
      <label className="field"><span>Source link (optional, https)</span><input name="source_url" defaultValue={r?.source_url ?? ""} /></label>
      <label className="field"><span>Received</span><input type="date" name="received_on" defaultValue={r?.received_on ?? ""} /></label>
      <label className="field wide"><span>Text</span><textarea name="body" rows={r ? 10 : 8} maxLength={100000} required defaultValue={r?.body} /></label>
      <label className="field"><span>Agents read it</span><select name="active" defaultValue={r && !r.active ? "off" : "on"}><option value="on">Yes</option><option value="off">No (archived)</option></select></label>
    </>
  );
}

// Reference material the agents learn from: THE ARCHIVE framework, Rocky's
// competitive analysis and editorial concepts, research notes. Agents see it
// labelled "reference only: not approved content".
export default async function LibraryPage() {
  const list = await references();
  return (
    <>
      <PageHead title="Reference library" lead="What the agents learn from. Everything here reaches them marked as reference only, never as approved content. Paste Rocky's THE ARCHIVE analysis here so the Creative Assistant can use it." />
      <details className="panel add-panel" open={list.length <= 1}>
        <summary><span className="btn btn-inline">Add a reference</span></summary>
        <HubForm action={saveReference} className="form-grid" resetOnDone><Fields /><div className="wide form-actions"><Submit>Add</Submit></div></HubForm>
      </details>
      {list.map((r) => (
        <section key={r.id} className="panel">
          <div className="panel-head"><h2>{r.title}</h2><span className={`tag tag-sm tone-${r.active ? "good" : "muted"}`}>{r.active ? "Agents read it" : "Archived"}</span></div>
          <p className="small">{REFERENCE_ORIGINS.find((o) => o.key === r.origin)?.label} · {REFERENCE_KINDS.find((k) => k.key === r.kind)?.label} · updated <LocalTime iso={r.updated_at} /></p>
          <p className="pre clamp-4">{r.body}</p>
          <details><summary className="small">Edit</summary><HubForm action={saveReference} className="form-grid"><Fields r={r} /><div className="wide form-actions"><Submit>Save</Submit></div></HubForm></details>
        </section>
      ))}
    </>
  );
}
