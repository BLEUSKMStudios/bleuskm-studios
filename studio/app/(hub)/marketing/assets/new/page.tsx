import Link from "next/link";
import { requireSignedIn } from "@/lib/auth/session";
import { choices } from "@/lib/marketing/content-data";
import { clientContacts, productionFiles } from "@/lib/marketing/asset-data";
import { addLinkedAsset, linkProductionFile } from "@/lib/marketing/asset-actions";
import { writeBlockReason } from "@/lib/hub/env";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { AssetFields, type AssetChoices } from "@/components/marketing/assets/AssetFields";
import { AssetUploader } from "@/components/marketing/assets/AssetUploader";

export const metadata = { title: "Add assets · BLEUSKM Studio OS" };

const WAYS = [
  { key: "upload", label: "Upload files" },
  { key: "link", label: "Add a Google Drive, Canva or other link" },
  { key: "production", label: "Link a production file" },
] as const;

export default async function AddAssets({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireSignedIn();
  if (!me.isOwner) return <NoAccess what="the Asset Library (director only for now)" />;
  const sp = await searchParams;
  const way = WAYS.some((w) => w.key === sp.via) ? sp.via! : "upload";
  const blocked = writeBlockReason();
  const [c, clients, files] = await Promise.all([choices(), clientContacts(), way === "production" ? productionFiles() : Promise.resolve([])]);
  const ch: AssetChoices = { productions: c.productions, campaigns: c.campaigns, series: c.series, clients };
  const open = files.filter((x) => !x.linked_asset);

  return (
    <>
      <PageHead title="Add assets" lead={<><Link className="link" href="/marketing/assets">Asset Library</Link> · say what each asset is (portfolio, BTS, speculative, AI mockup or reference) so it&apos;s never presented as something it isn&apos;t.</>} />
      {blocked && <p className="msg warn">{blocked}</p>}
      <nav className="tabs" aria-label="Ways to add">
        {WAYS.map((w) => <Link key={w.key} href={`/marketing/assets/new?via=${w.key}`} className={w.key === way ? "on" : undefined} aria-current={w.key === way ? "page" : undefined}>{w.label}</Link>)}
      </nav>

      {!blocked && way === "upload" && (
        <section className="panel" aria-labelledby="h-upload">
          <h2 id="h-upload">Upload files</h2>
          <AssetUploader ch={ch} />
        </section>
      )}

      {!blocked && way === "link" && (
        <section className="panel" aria-labelledby="h-link">
          <h2 id="h-link">Add a link</h2>
          <p className="small">For big video, Canva designs and anything already in Google Drive. The file stays where it is; Studio OS stores the link and the details. Make sure the Drive or Canva sharing setting lets you (and only the people you choose) open it.</p>
          <HubForm action={addLinkedAsset} className="form-grid">
            <label className="field wide"><span>Link <em className="req">*</em></span><input name="url" type="url" required maxLength={1000} placeholder="https://drive.google.com/… or https://www.canva.com/design/…" /></label>
            <AssetFields ch={ch} />
            <div className="wide form-actions"><Submit busy="Adding…">Add to the library</Submit></div>
          </HubForm>
        </section>
      )}

      {!blocked && way === "production" && (
        <section className="panel" aria-labelledby="h-prod">
          <h2 id="h-prod">Link a production file</h2>
          <p className="small">Files and links already stored on a production (Documents, and Post-Production deliverables). The library points at the original record, so nothing is duplicated, and each record can be linked once. Contracts are never listed.</p>
          {open.length === 0 ? (
            <div className="empty-state"><p className="small">{files.length ? "Every production file is already in the library." : "No production documents or deliverables have a file or link yet."}</p></div>
          ) : (
            <HubForm action={linkProductionFile} className="form-grid">
              <label className="field wide"><span>Production file <em className="req">*</em></span>
                <select name="record" required defaultValue="">
                  <option value="" disabled>Choose a file</option>
                  {open.map((x) => <option key={`${x.kind}:${x.id}`} value={`${x.kind}:${x.id}`}>{x.title} · {x.production ?? "Studio"} · {x.detail}</option>)}
                </select>
              </label>
              <label className="field wide"><span>Title in the library</span><input name="title" maxLength={200} placeholder="Leave empty to use the record's title" /></label>
              <AssetFields ch={ch} withTitle={false} lockProduction="" />
              <div className="wide form-actions"><Submit busy="Linking…">Link it</Submit></div>
            </HubForm>
          )}
          {files.length > open.length && <p className="small">{files.length - open.length} already linked.</p>}
        </section>
      )}
    </>
  );
}
