import Link from "next/link";
import { notFound } from "next/navigation";
import { isUuid } from "@/lib/sections";
import { marketingAccess } from "@/lib/marketing/data";
import { choices, contentList, idea } from "@/lib/marketing/content-data";
import { CONTENT_STATUSES, IDEA_STATUSES, categoryLabel, statusOf, trackLabel } from "@/lib/marketing/content-rules";
import { deleteIdea, duplicateIdea, ideaToContent, saveIdea } from "@/lib/marketing/content-actions";
import { writeBlockReason } from "@/lib/hub/env";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { ActionForm } from "@/components/hub/ActionForm";
import { LocalTime } from "@/components/hub/LocalTime";
import { IdeaFields } from "@/components/marketing/Fields";
import { AttachedAssets } from "@/components/marketing/assets/AttachedAssets";

export const metadata = { title: "Idea · BLEUSKM Studio OS" };

const withCurrent = (list: { id: string; name: string }[], id: string | null, label: string) =>
  id && !list.some((x) => x.id === id) ? [...list, { id, name: label }] : list;

export default async function IdeaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!isUuid(id)) notFound();
  const access = await marketingAccess();
  if (access.marketing === "none") return <NoAccess what="the Idea Bank" />;
  const i = await idea(id);
  if (!i) notFound();
  const [ch, items] = await Promise.all([choices(), contentList({ limit: 5000 })]);
  const made = items.filter((c) => c.idea_id === id);
  const canEdit = access.marketing === "edit" && !writeBlockReason();
  const st = statusOf(IDEA_STATUSES, i.status);

  return (
    <>
      <PageHead title={i.title} lead={<><span className={`tag tone-${st.tone}`}>{st.label}</span> · {trackLabel(i.track)}{i.category ? ` · ${categoryLabel(i.category)}` : ""} · <Link className="link" href="/marketing/lab">Idea Bank</Link></>}>
        {canEdit && <ActionForm action={ideaToContent} fields={{ id }} label="Make content from this idea" busy="Creating…" />}
      </PageHead>
      {sp.copied && <p className="msg" role="status">This is a copy of the idea.</p>}

      {made.length > 0 && (
        <section className="panel">
          <h2>Content made from this idea</h2>
          <ul className="activity">
            {made.map((c) => <li key={c.id}><Link className="link" href={`/marketing/content/${c.id}`}>{c.title}</Link><span className={`tag tag-sm tone-${statusOf(CONTENT_STATUSES, c.status).tone}`}>{statusOf(CONTENT_STATUSES, c.status).label}</span></li>)}
          </ul>
        </section>
      )}

      <section className="panel">
        <h2>{canEdit ? "Edit idea" : "Idea"}</h2>
        {canEdit ? (
          <HubForm action={saveIdea} className="form-grid">
            <input type="hidden" name="id" value={id} />
            <IdeaFields v={i} withStatus pillars={withCurrent(ch.pillars, i.pillar_id, "(retired pillar)")} series={withCurrent(ch.series, i.series_id, "(paused series)")} campaigns={withCurrent(ch.campaigns, i.campaign_id, "(finished campaign)")} />
            <div className="wide form-actions"><Submit busy="Saving…">Save idea</Submit></div>
          </HubForm>
        ) : (
          <dl className="brand-read">
            <div><dt>Hook</dt><dd>{i.hook ?? "—"}</dd></div>
            <div><dt>Description</dt><dd>{i.description ?? "—"}</dd></div>
            <div><dt>Formats</dt><dd>{i.formats ?? "—"}</dd></div>
            <div><dt>Visual direction</dt><dd>{i.visual_direction ?? "—"}</dd></div>
            <div><dt>Tags</dt><dd>{i.tags.join(", ") || "—"}</dd></div>
          </dl>
        )}
        <p className="small">Added <LocalTime iso={i.created_at} />{i.origin === "ai" ? " by the Creative Lab" : ""} · last changed <LocalTime iso={i.updated_at} /></p>
      </section>

      <AttachedAssets target="idea" id={id} isOwner={access.isOwner} canEdit={canEdit} />

      {canEdit && (
        <section className="panel">
          <div className="row-actions">
            <ActionForm action={duplicateIdea} fields={{ id }} label="Duplicate" busy="Copying…" quiet />
            <ActionForm action={deleteIdea} fields={{ id }} label="Delete idea" busy="Deleting…" quiet confirm="Delete this idea? Content already made from it is kept. (To keep it but hide it, set its status to Archived instead.)" />
          </div>
        </section>
      )}
    </>
  );
}
