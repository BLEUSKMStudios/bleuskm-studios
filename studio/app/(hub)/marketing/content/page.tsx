import Link from "next/link";
import { marketingAccess } from "@/lib/marketing/data";
import { choices, contentList } from "@/lib/marketing/content-data";
import { CATEGORIES, CONTENT_STATUSES, PLATFORMS, categoryLabel, parseFilters, platformLabel, statusOf } from "@/lib/marketing/content-rules";
import { createContent } from "@/lib/marketing/content-actions";
import { writeBlockReason } from "@/lib/hub/env";
import { formatStudioTime } from "@/lib/hub/casting-core";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { ContentFields } from "@/components/marketing/Fields";

export const metadata = { title: "Content · BLEUSKM Studio OS" };

// Content: every post, article and newsletter from idea to published, with
// search, filters and sorting. The calendar views are at /marketing/calendar.
export default async function ContentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await marketingAccess();
  if (access.marketing === "none") return <NoAccess what="Content" />;
  const sp = await searchParams;
  const f = parseFilters(sp);
  const [rows, ch] = await Promise.all([contentList(f), choices()]);
  const canEdit = access.marketing === "edit" && !writeBlockReason();
  const filtered = Boolean(f.q || f.status || f.category || f.platform || f.campaign || f.series || f.pillar);
  const name = (list: { id: string; name: string }[], id: string | null) => list.find((x) => x.id === id)?.name ?? null;

  return (
    <>
      <PageHead title="Content" lead={<><Link className="link" href="/marketing">Marketing HQ</Link> · every post, article and newsletter, from idea to published. Only you can approve content; nothing is posted from here.</>}>
        <Link className="btn btn-inline btn-quiet" href="/marketing/calendar">Calendar</Link>
      </PageHead>
      {sp.deleted && <p className="msg" role="status">Deleted. Its draft history and approval log are kept.</p>}

      <section className="panel">
        <form className="inline-form" action="/marketing/content" role="search">
          <label className="field" style={{ flex: "1 1 220px" }}><span>Search</span><input name="q" defaultValue={f.q} placeholder="Title or notes" /></label>
          <label className="field"><span>Status</span>
            <select name="status" defaultValue={f.status}>
              <option value="">All</option>
              <option value="open">Open work</option>
              {CONTENT_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
          <label className="field"><span>Category</span>
            <select name="category" defaultValue={f.category}>
              <option value="">All</option>
              {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label.replace(" (name it)", "")}</option>)}
            </select>
          </label>
          <label className="field"><span>Platform</span>
            <select name="platform" defaultValue={f.platform}>
              <option value="">All</option>
              {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </label>
          <label className="field"><span>Campaign</span>
            <select name="campaign" defaultValue={f.campaign}>
              <option value="">All</option>
              {ch.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Pillar</span>
            <select name="pillar" defaultValue={f.pillar}>
              <option value="">All</option>
              {ch.pillars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Sort by</span>
            <select name="sort" defaultValue={f.sort}>
              <option value="planned">Planned date</option>
              <option value="updated">Last changed</option>
              <option value="title">Title</option>
            </select>
          </label>
          {f.series && <input type="hidden" name="series" value={f.series} />}
          <button className="btn btn-inline" type="submit">Search</button>
          {filtered && <Link className="link" href="/marketing/content">Clear</Link>}
        </form>
      </section>

      {canEdit && (
        <details id="new" className="panel add-panel" open={rows.length === 0 && !filtered}>
          <summary><span className="btn btn-inline">New content</span></summary>
          <HubForm action={createContent} className="form-grid">
            <ContentFields pillars={ch.pillars} series={ch.series} campaigns={ch.campaigns} productions={ch.productions} />
            <label className="field"><span>First platform</span>
              <select name="first_platform" defaultValue="instagram">
                <option value="">None yet</option>
                {PLATFORMS.filter((p) => p.key !== "custom").map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </label>
            <label className="field"><span>Start as</span>
              <select name="status" defaultValue="draft"><option value="draft">Draft</option><option value="idea">Idea</option></select>
            </label>
            <div className="wide form-actions"><Submit busy="Creating…">Create</Submit></div>
          </HubForm>
        </details>
      )}

      <section className="panel">
        <p className="small">{rows.length} {rows.length === 1 ? "item" : "items"}{filtered ? " match" : ""}{rows.length >= 500 ? " (showing the first 500)" : ""}</p>
        {rows.length === 0 ? (
          <div className="empty-state"><p className="small">{filtered ? "Nothing matches these filters." : "No content yet. Create the first item above, or turn an idea from the Idea Bank into content."}</p></div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Title</th><th>Status</th><th>Platforms</th><th>Category</th><th>Campaign</th><th>Planned</th></tr></thead>
              <tbody>
                {rows.map((c) => {
                  const st = statusOf(CONTENT_STATUSES, c.status);
                  return (
                    <tr key={c.id}>
                      <th scope="row"><Link href={`/marketing/content/${c.id}`}>{c.title}</Link></th>
                      <td><span className={`tag tag-sm tone-${st.tone}`}>{st.label}</span></td>
                      <td className="small">{c.variants.map((v) => platformLabel(v.platform, v.custom_platform)).join(", ") || "—"}</td>
                      <td className="small">{categoryLabel(c.category, c.custom_category)}</td>
                      <td className="small">{name(ch.campaigns, c.campaign_id) ?? (c.campaign_id ? "Campaign" : "—")}</td>
                      <td className="small nowrap">{c.planned_at ? formatStudioTime(c.planned_at) : c.deadline ? `Due ${c.deadline}` : "Not scheduled"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
