import Link from "next/link";
import { requireSignedIn } from "@/lib/auth/session";
import { choices } from "@/lib/marketing/content-data";
import { PAGE_SIZE, assetCount, assets, facetValues } from "@/lib/marketing/asset-data";
import {
  ASSET_CATEGORIES, MEDIA_TYPES, PROVENANCE, SERVICE_CATEGORIES, SOURCE_KINDS, USAGE_RIGHTS, filterHref, filtered, parseAssetFilters,
} from "@/lib/marketing/asset-rules";
import { writeBlockReason } from "@/lib/hub/env";
import { studioToday } from "@/lib/hub/dates";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { AssetCard } from "@/components/marketing/assets/AssetView";

export const metadata = { title: "Asset Library · BLEUSKM Studio OS" };

// The Asset Library: every image, video, document and design the studio
// uses in marketing, with search, filters and previews. Director only for now.
export default async function AssetLibrary({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireSignedIn();
  if (!me.isOwner) return <NoAccess what="the Asset Library (director only for now)" />;
  const sp = await searchParams;
  const f = parseAssetFilters(sp);
  const [{ rows, total }, everything, ch, facets] = await Promise.all([assets(f), assetCount(), choices(), facetValues()]);
  const blocked = writeBlockReason();
  const today = studioToday();
  const isFiltered = filtered(f);
  const moreCount = [f.media, f.category, f.usage, f.production, f.campaign, f.series, f.service, f.client, f.mood, f.source].filter(Boolean).length
    + (f.status !== "active" ? 1 : 0) + (f.sort !== "newest" ? 1 : 0);
  const moreOpen = moreCount > 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const sel = (name: string, label: string, value: string, opts: readonly { key: string; label: string }[] | { id: string; name: string }[]) => (
    <label className="field"><span>{label}</span>
      <select name={name} defaultValue={value}>
        <option value="">All</option>
        {opts.map((o) => ("key" in o ? <option key={o.key} value={o.key}>{o.label}</option> : <option key={o.id} value={o.id}>{o.name}</option>))}
      </select>
    </label>
  );

  return (
    <>
      <PageHead title="Asset Library" lead={<><Link className="link" href="/marketing">Marketing HQ</Link> · film stills, BTS, campaign graphics, photography, video and designs. Private to you: nothing here is public.</>}>
        {!blocked && <Link className="btn btn-inline" href="/marketing/assets/new">Add assets</Link>}
      </PageHead>
      {blocked && <p className="msg warn">{blocked}</p>}
      {sp.deleted && <p className="msg" role="status">Deleted, with its stored files.</p>}

      {everything === 0 ? (
        <section className="panel">
          <div className="empty-state">
            <h3>The library is empty</h3>
            <p className="small">Upload stills, BTS, graphics and photography, add Google Drive or Canva links, or link files that already sit in a production&apos;s Documents or deliverables (nothing is copied).</p>
            {!blocked && <p style={{ marginTop: 14 }}><Link className="btn btn-inline" href="/marketing/assets/new">Add the first assets</Link></p>}
          </div>
        </section>
      ) : (
        <>
          <section className="panel">
            <form className="inline-form asset-filters" action="/marketing/assets" role="search">
              <label className="field" style={{ flex: "1 1 240px" }}><span>Search</span><input name="q" defaultValue={f.q} placeholder="Title, description, client, creator, tag" /></label>
              {sel("provenance", "What it is", f.provenance, PROVENANCE)}
              <details className="asset-more" open={moreOpen}>
                <summary className="btn btn-inline btn-quiet">More filters{moreCount ? ` (${moreCount})` : ""}</summary>
                <div className="asset-more-body">
              {sel("media", "Media type", f.media, MEDIA_TYPES)}
              {sel("category", "Category", f.category, ASSET_CATEGORIES)}
              {sel("usage", "Usage", f.usage, USAGE_RIGHTS)}
              {sel("production", "Production", f.production, ch.productions.map((p) => ({ id: p.id, name: p.title })))}
              {sel("campaign", "Campaign", f.campaign, ch.campaigns)}
              {sel("series", "Series", f.series, ch.series)}
              {sel("service", "Service", f.service, SERVICE_CATEGORIES)}
              <label className="field"><span>Client or brand</span>
                <select name="client" defaultValue={f.client}>
                  <option value="">All</option>
                  {facets.clients.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="field"><span>Mood</span>
                <select name="mood" defaultValue={f.mood}>
                  <option value="">All</option>
                  {facets.moods.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
              {sel("source", "Source", f.source, SOURCE_KINDS)}
              <label className="field"><span>Show</span>
                <select name="status" defaultValue={f.status}>
                  <option value="active">In the library</option>
                  <option value="archived">Archived</option>
                  <option value="all">Everything</option>
                </select>
              </label>
              <label className="field"><span>Sort by</span>
                <select name="sort" defaultValue={f.sort}>
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="title">Title</option>
                </select>
              </label>
                </div>
              </details>
              <button className="btn btn-inline" type="submit">Search</button>
              {isFiltered && <Link className="link" href="/marketing/assets">Clear</Link>}
            </form>
          </section>

          <section className="panel" aria-labelledby="h-results">
            <h2 id="h-results" className="small">{total} {total === 1 ? "asset" : "assets"}{isFiltered ? " match" : ""}{pages > 1 ? ` · page ${f.page} of ${pages}` : ""}</h2>
            {rows.length === 0 ? (
              <div className="empty-state"><p className="small">{isFiltered ? "Nothing matches these filters." : "Nothing on this page."} <Link className="link" href="/marketing/assets">Show everything in the library</Link></p></div>
            ) : (
              <ul className="asset-grid">{rows.map((a, i) => <AssetCard key={a.id} a={a} today={today} eager={i < 12} />)}</ul>
            )}
            {pages > 1 && (
              <nav className="pager" aria-label="Pages">
                {f.page > 1 ? <Link className="btn btn-inline btn-quiet" href={filterHref(f, { page: f.page - 1 })}>Previous</Link> : <span />}
                {f.page < pages ? <Link className="btn btn-inline btn-quiet" href={filterHref(f, { page: f.page + 1 })}>Next</Link> : <span />}
              </nav>
            )}
          </section>
        </>
      )}
    </>
  );
}
