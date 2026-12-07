import Link from "next/link";
import { notFound } from "next/navigation";
import { isUuid } from "@/lib/sections";
import { marketingAccess } from "@/lib/marketing/data";
import { choices, contentList, ideas, series } from "@/lib/marketing/content-data";
import { CONTENT_STATUSES, IDEA_STATUSES, platformLabel, statusOf } from "@/lib/marketing/content-rules";
import { saveSeries, setSeriesActive } from "@/lib/marketing/content-actions";
import { writeBlockReason } from "@/lib/hub/env";
import { formatStudioTime } from "@/lib/hub/casting-core";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { ActionForm } from "@/components/hub/ActionForm";
import { SeriesFields } from "@/components/marketing/Fields";

export const metadata = { title: "Series · BLEUSKM Studio OS" };

export default async function SeriesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const access = await marketingAccess();
  if (access.marketing === "none") return <NoAccess what="content series" />;
  const s = await series(id);
  if (!s) notFound();
  const [ch, items, ideaRows] = await Promise.all([choices(), contentList({ series: id, sort: "planned", limit: 1000 }), ideas({ q: "", status: "all", track: "", pillar: "" })]);
  const seriesIdeas = ideaRows.filter((i) => i.series_id === id);
  const canEdit = access.marketing === "edit" && !writeBlockReason();
  const pillars = s.pillar_id && !ch.pillars.some((p) => p.id === s.pillar_id) ? [...ch.pillars, { id: s.pillar_id, name: "(retired pillar)" }] : ch.pillars;

  return (
    <>
      <PageHead title={s.name} lead={<>{s.active ? <span className="tag tone-good">Running</span> : <span className="tag tone-muted">Paused</span>} · {s.cadence ?? "No set rhythm"} · {s.platforms.map((p) => platformLabel(p)).join(", ") || "No platforms"} · <Link className="link" href="/marketing/lab?tab=series">All series</Link></>}>
        {canEdit && <ActionForm action={setSeriesActive} fields={{ id, active: s.active ? "false" : "true" }} label={s.active ? "Pause series" : "Run again"} busy="Saving…" quiet />}
      </PageHead>

      <section className="panel">
        <h2>Episodes (content in this series)</h2>
        {items.length === 0 ? <div className="empty-state"><p className="small">No content in this series yet. When creating content, choose this series.</p></div> : (
          <ul className="activity">
            {items.map((c) => (
              <li key={c.id}><span><Link className="link" href={`/marketing/content/${c.id}`}>{c.title}</Link><span className="small block">{c.planned_at ? formatStudioTime(c.planned_at) : "Not scheduled"}</span></span>
                <span className={`tag tag-sm tone-${statusOf(CONTENT_STATUSES, c.status).tone}`}>{statusOf(CONTENT_STATUSES, c.status).label}</span></li>
            ))}
          </ul>
        )}
        {seriesIdeas.length > 0 && (
          <>
            <h3>Ideas for this series</h3>
            <ul className="activity">
              {seriesIdeas.map((i) => <li key={i.id}><Link className="link" href={`/marketing/ideas/${i.id}`}>{i.title}</Link><span className="tag tag-sm">{statusOf(IDEA_STATUSES, i.status).label}</span></li>)}
            </ul>
          </>
        )}
      </section>

      <section className="panel">
        <h2>{canEdit ? "Edit series" : "About this series"}</h2>
        {canEdit ? (
          <HubForm action={saveSeries} className="form-grid">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="active" value={s.active ? "true" : "false"} />
            <SeriesFields v={s} pillars={pillars} />
            <div className="wide form-actions"><Submit busy="Saving…">Save series</Submit></div>
          </HubForm>
        ) : (
          <dl className="brand-read">
            <div><dt>What it is</dt><dd>{s.description ?? "—"}</dd></div>
            <div><dt>Template notes</dt><dd>{s.template_notes ?? "—"}</dd></div>
          </dl>
        )}
      </section>
    </>
  );
}
