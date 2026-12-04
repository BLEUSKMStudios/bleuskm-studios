import Link from "next/link";
import { marketingAccess, marketingSettings } from "@/lib/marketing/data";
import { choices, contentList, ideas, seriesList } from "@/lib/marketing/content-data";
import { IDEA_STATUSES, PLATFORMS, TRACKS, platformLabel, statusOf, trackLabel } from "@/lib/marketing/content-rules";
import { createIdea, createSeries } from "@/lib/marketing/content-actions";
import { writeBlockReason } from "@/lib/hub/env";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { IdeaFields, SeriesFields } from "@/components/marketing/Fields";

export const metadata = { title: "Idea Bank & Series · BLEUSKM Studio OS" };

// The Idea Bank and recurring content series. AI idea generation joins this
// page with the Creative Lab (PR 1F); everything here works without it.
export default async function Lab({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const access = await marketingAccess();
  if (access.marketing === "none") return <NoAccess what="the Idea Bank" />;
  const sp = await searchParams;
  const tab = sp.tab === "series" ? "series" : "ideas";
  const canEdit = access.marketing === "edit" && !writeBlockReason();
  const ch = await choices();
  const pillarName = (id: string | null) => ch.pillars.find((p) => p.id === id)?.name ?? null;

  const tabs = (
    <nav className="tabs" aria-label="Idea Bank and Series">
      <Link className={tab === "ideas" ? "on" : undefined} href="/marketing/lab">Idea Bank</Link>
      <Link className={tab === "series" ? "on" : undefined} href="/marketing/lab?tab=series">Content series</Link>
    </nav>
  );

  if (tab === "series") {
    const [rows, items] = await Promise.all([seriesList(), contentList({ limit: 5000 })]);
    const count = (id: string) => items.filter((i) => i.series_id === id).length;
    return (
      <>
        <PageHead title="Content series" lead={<><Link className="link" href="/marketing">Marketing HQ</Link> · recurring formats with a set rhythm, like a weekly folklore post.</>} />
        {tabs}
        {canEdit && (
          <details className="panel add-panel" open={rows.length === 0}>
            <summary><span className="btn btn-inline">New series</span></summary>
            <HubForm action={createSeries} className="form-grid" resetOnDone>
              <SeriesFields pillars={ch.pillars} />
              <div className="wide form-actions"><Submit busy="Adding…">Add series</Submit></div>
            </HubForm>
          </details>
        )}
        <section className="panel">
          {rows.length === 0 ? <div className="empty-state"><p className="small">No series yet.</p></div> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Series</th><th>Cadence</th><th>Platforms</th><th>Pillar</th><th>Content</th></tr></thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id}>
                      <th scope="row"><Link href={`/marketing/series/${s.id}`}>{s.name}</Link>{!s.active && <span className="tag tag-sm tone-muted">Paused</span>}</th>
                      <td className="small">{s.cadence ?? "—"}</td>
                      <td className="small">{s.platforms.map((p) => platformLabel(p)).join(", ") || "—"}</td>
                      <td className="small">{pillarName(s.pillar_id) ?? "—"}</td>
                      <td className="small">{count(s.id)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </>
    );
  }

  const f = {
    q: (sp.q ?? "").trim().slice(0, 100),
    status: sp.status === "all" || IDEA_STATUSES.some((s) => s.key === sp.status) ? sp.status! : "",
    track: TRACKS.some((t) => t.key === sp.track) ? sp.track! : "",
    pillar: ch.pillars.some((p) => p.id === sp.pillar) ? sp.pillar! : "",
  };
  const [rows, settings, unusedRows] = await Promise.all([
    ideas(f), marketingSettings(), ideas({ q: "", status: "", track: "", pillar: "" }),
  ]);
  const unused = unusedRows.filter((i) => i.status === "new" || i.status === "saved").length;
  const threshold = settings?.idea_bank_threshold ?? 0;
  const filtered = Boolean(f.q || f.status || f.track || f.pillar);

  return (
    <>
      <PageHead title="Idea Bank" lead={<><Link className="link" href="/marketing">Marketing HQ</Link> · concepts waiting to become content. Turn any idea into a content draft with one click.</>} />
      {tabs}
      {sp.deleted && <p className="msg" role="status">Idea deleted.</p>}
      <p className={`msg${unused < threshold ? " warn" : ""}`}>
        {unused} unused {unused === 1 ? "idea" : "ideas"} (new or saved){threshold ? `; your minimum is ${threshold}.` : "."}
        {unused < threshold ? " Add a few more. AI suggestions arrive with the Creative Lab (PR 1F)." : ""}
      </p>

      <section className="panel">
        <form className="inline-form" action="/marketing/lab" role="search">
          <label className="field" style={{ flex: "1 1 220px" }}><span>Search</span><input name="q" defaultValue={f.q} placeholder="Title, hook or description" /></label>
          <label className="field"><span>Status</span>
            <select name="status" defaultValue={f.status}>
              <option value="">Not archived</option>
              <option value="all">All, including archived</option>
              {IDEA_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
          <label className="field"><span>Track</span>
            <select name="track" defaultValue={f.track}><option value="">All</option>{TRACKS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>
          </label>
          <label className="field"><span>Pillar</span>
            <select name="pillar" defaultValue={f.pillar}><option value="">All</option>{ch.pillars.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </label>
          <button className="btn btn-inline" type="submit">Search</button>
          {filtered && <Link className="link" href="/marketing/lab">Clear</Link>}
        </form>
      </section>

      {canEdit && (
        <details className="panel add-panel">
          <summary><span className="btn btn-inline">New idea</span></summary>
          <HubForm action={createIdea} className="form-grid" resetOnDone>
            <IdeaFields pillars={ch.pillars} series={ch.series} campaigns={ch.campaigns} withStatus />
            <div className="wide form-actions"><Submit busy="Saving…">Save idea</Submit></div>
          </HubForm>
        </details>
      )}

      {rows.length === 0 ? (
        <section className="panel"><div className="empty-state"><p className="small">{filtered ? "No ideas match." : "The idea bank is empty."}</p></div></section>
      ) : (
        <ul className="idea-grid">
          {rows.map((i) => {
            const st = statusOf(IDEA_STATUSES, i.status);
            return (
              <li key={i.id} className="panel">
                <h3><Link href={`/marketing/ideas/${i.id}`}>{i.title}</Link></h3>
                <p className="small">
                  <span className={`tag tag-sm tone-${st.tone}`}>{st.label}</span> <span className="tag tag-sm">{trackLabel(i.track)}</span>
                  {pillarName(i.pillar_id) && <span className="tag tag-sm">{pillarName(i.pillar_id)}</span>}
                </p>
                {i.hook && <p className="idea-hook">“{i.hook}”</p>}
                {i.description && <p className="small clamp-4">{i.description}</p>}
                {(i.platforms.length > 0 || i.formats) && <p className="small">{i.formats ?? i.platforms.map((p) => PLATFORMS.find((x) => x.key === p)?.label ?? p).join(", ")}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
