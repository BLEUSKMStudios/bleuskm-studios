import Link from "next/link";
import { brandVersions, marketingAccess, pillars } from "@/lib/marketing/data";
import { BRAND_FIELDS } from "@/lib/marketing/rules";
import { addPillar, restoreBrandVersion, saveBrandVersion, savePillar, setPillarActive } from "@/lib/marketing/actions";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { ActionForm } from "@/components/hub/ActionForm";
import { LocalTime } from "@/components/hub/LocalTime";

export const metadata = { title: "Brand Intelligence · BLEUSKM Studio OS" };

// Brand Intelligence: the studio identity every AI draft will start from,
// and the content pillars. A save always adds a new version; the history
// below can't be changed, and any version can be made current again.
export default async function BrandIntelligence() {
  const access = await marketingAccess();
  if (access.marketing === "none") return <NoAccess what="Brand Intelligence" />;
  const canEdit = access.marketing === "edit";
  const [versions, pillarList] = await Promise.all([brandVersions(), pillars()]);
  const current = versions.find((v) => v.is_current) ?? null;

  return (
    <>
      <PageHead
        title="Brand Intelligence"
        lead={<><Link className="link" href="/marketing">Marketing HQ</Link> · the studio&apos;s identity, voice, services, audiences and rules. Every AI draft will follow the current version, and nothing AI writes is published without your approval.</>}
      />

      <section className="panel" id="edit" aria-labelledby="h-current">
        <div className="panel-head">
          <h2 id="h-current">{current ? `Current version: ${current.version}` : "No version saved yet"}</h2>
          {current && <span className="small">Saved <LocalTime iso={current.created_at} />{current.author ? ` by ${current.author}` : " (from the department brief)"}</span>}
        </div>
        {canEdit ? (
          <HubForm action={saveBrandVersion} className="form-grid brand-form">
            <input type="hidden" name="based_on" value={current?.version ?? ""} />
            {BRAND_FIELDS.map((f) => (
              <label key={f.name} className="field wide">
                <span>{f.label}{"required" in f && f.required && <em className="req"> *</em>}</span>
                <textarea name={f.name} rows={f.rows} maxLength={f.max} required={"required" in f && f.required} defaultValue={current?.[f.name] ?? ""} />
                <span className="hint">{f.help}</span>
              </label>
            ))}
            <label className="field wide">
              <span>What changed (optional)</span>
              <input name="change_note" maxLength={500} placeholder="For example: sharper voice, added music video services" />
            </label>
            <div className="wide form-actions"><Submit busy="Saving…">Save as a new version</Submit><span className="small">Earlier versions stay in the history and can be restored.</span></div>
          </HubForm>
        ) : current ? (
          <dl className="brand-read">
            {BRAND_FIELDS.map((f) => (
              <div key={f.name}><dt>{f.label}</dt><dd>{current[f.name] ?? <span className="small">Not set</span>}</dd></div>
            ))}
          </dl>
        ) : (
          <div className="empty-state"><p className="small">Nothing saved yet. Someone with Edit access to Marketing can write it.</p></div>
        )}
      </section>

      <section className="panel" id="pillars" aria-labelledby="h-pillars">
        <h2 id="h-pillars">Content pillars</h2>
        <p className="small">The recurring themes of the studio&apos;s evergreen content. The names are provisional: rename, recolor, reorder, retire or add as many as you like. Retired pillars are kept and can be brought back.</p>
        {pillarList.length === 0 && <div className="empty-state"><p className="small">No pillars yet.</p></div>}
        <ul className="pillar-edit">
          {pillarList.map((p) => (
            <li key={p.id} className={p.active ? undefined : "retired"} data-pillar={p.name}>
              {canEdit ? (
                <>
                  <HubForm action={savePillar} className="form-grid pillar-form">
                    <input type="hidden" name="id" value={p.id} />
                    <label className="field"><span>Name</span><input name="name" defaultValue={p.name} maxLength={80} required /></label>
                    <div className="pillar-meta">
                      <label className="field"><span>Color</span><input type="color" name="color" defaultValue={p.color} /></label>
                      <label className="field"><span>Order</span><input type="number" name="sort" min={0} max={10000} defaultValue={p.sort} /></label>
                    </div>
                    <label className="field wide"><span>What it covers</span><textarea name="description" rows={2} maxLength={2000} defaultValue={p.description ?? ""} /></label>
                    <label className="field wide"><span>Example content</span><textarea name="examples" rows={2} maxLength={2000} defaultValue={p.examples ?? ""} /></label>
                    <div className="wide form-actions">
                      <Submit quiet>Save pillar</Submit>
                      {!p.active && <span className="tag tone-muted">Retired</span>}
                    </div>
                  </HubForm>
                  <ActionForm action={setPillarActive} fields={{ id: p.id, active: p.active ? "false" : "true" }} label={p.active ? "Retire" : "Bring back"} busy="Saving…" quiet />
                </>
              ) : (
                <p><span className="swatch" style={{ background: p.color }} aria-hidden="true" /> <strong>{p.name}</strong>{!p.active && <span className="tag tone-muted tag-sm">Retired</span>}<span className="small block">{p.description}</span></p>
              )}
            </li>
          ))}
        </ul>
        {canEdit && (
          <details className="add-pillar">
            <summary className="btn btn-inline btn-quiet">Add a pillar</summary>
            <HubForm action={addPillar} className="form-grid" resetOnDone>
              <label className="field"><span>Name <em className="req">*</em></span><input name="name" maxLength={80} required /></label>
              <div className="pillar-meta">
                <label className="field"><span>Color</span><input type="color" name="color" defaultValue="#daaf37" /></label>
                <label className="field"><span>Order</span><input type="number" name="sort" min={0} max={10000} defaultValue={(pillarList.at(-1)?.sort ?? 0) + 10} /></label>
              </div>
              <label className="field wide"><span>What it covers</span><textarea name="description" rows={2} maxLength={2000} /></label>
              <label className="field wide"><span>Example content</span><textarea name="examples" rows={2} maxLength={2000} /></label>
              <div className="wide form-actions"><Submit>Add pillar</Submit></div>
            </HubForm>
          </details>
        )}
      </section>

      <section className="panel" id="history" aria-labelledby="h-history">
        <h2 id="h-history">Version history</h2>
        <p className="small">Saved versions can&apos;t be edited or deleted. Restoring one saves a copy of it as the newest version.</p>
        {versions.length === 0 ? <div className="empty-state"><p className="small">No versions yet.</p></div> : (
          <ul className="versions">
            {versions.map((v) => (
              <li key={v.id}>
                <details>
                  <summary>
                    <strong>Version {v.version}</strong>{v.is_current && <span className="tag tone-good tag-sm">Current</span>}
                    <span className="small block">Saved <LocalTime iso={v.created_at} />{v.author ? ` by ${v.author}` : ""}{v.change_note ? ` · ${v.change_note}` : ""}</span>
                  </summary>
                  <dl className="brand-read">
                    {BRAND_FIELDS.map((f) => (
                      <div key={f.name}><dt>{f.label}</dt><dd>{v[f.name] ?? <span className="small">Not set</span>}</dd></div>
                    ))}
                  </dl>
                  {canEdit && !v.is_current && (
                    <ActionForm action={restoreBrandVersion} fields={{ version: String(v.version) }} label={`Make version ${v.version} current again`} busy="Restoring…" quiet confirm={`Save a copy of version ${v.version} as the newest version?`} />
                  )}
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
