import Link from "next/link";
import type { AssetRow } from "@/lib/marketing/asset-data";
import { previewMime } from "@/lib/marketing/asset-data";
import {
  parseAssetLink, assetCategoryLabel, clientLine, disclosure, licenseState, mediaTypeLabel, provenanceOf, sourceKindLabel, usageOf,
} from "@/lib/marketing/asset-rules";

// How an asset looks: its preview, badges and the honesty line about what it
// is and who it was for.

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

export function ProvenanceBadge({ provenance, small }: { provenance: string; small?: boolean }) {
  const p = provenanceOf(provenance);
  return <span className={`tag ${small ? "tag-sm " : ""}prov prov-${p.key} tone-${p.tone}`} title={p.what}>{small ? p.short : p.label}</span>;
}

export function UsageBadge({ usage, small }: { usage: string; small?: boolean }) {
  const u = usageOf(usage);
  return <span className={`tag ${small ? "tag-sm " : ""}tone-${u.tone}`} title={u.what}>{u.label}</span>;
}

export function LicenseBadge({ expires, today }: { expires: string | null; today: string }) {
  const s = licenseState(expires, today);
  if (s === "expired") return <span className="tag tag-sm tone-bad">License expired</span>;
  if (s === "soon") return <span className="tag tag-sm tone-warn">License ends {expires}</span>;
  return null;
}

/** A small square preview for the library grid. */
export function AssetThumb({ a, eager }: { a: AssetRow; eager?: boolean }) {
  const mime = previewMime(a) ?? "";
  if (a.view_url && a.view_signed && mime.startsWith("image/")) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={a.view_url} alt="" loading={eager ? "eager" : "lazy"} decoding="async" />;
  }
  if (a.view_url && a.view_signed && mime.startsWith("video/")) {
    return <video src={`${a.view_url}#t=0.1`} preload="metadata" muted playsInline aria-hidden="true" />;
  }
  const kind = a.view_url && !a.view_signed ? parseAssetLink(a.view_url)?.kind : null;
  const label = kind === "drive" ? "Google Drive" : kind === "canva" ? "Canva" : a.view_url && !a.view_signed ? hostOf(a.view_url) : a.source_kind.startsWith("production_") ? "Production file" : mediaTypeLabel(a.media_type);
  return (
    <div className={`thumb-ph thumb-${kind ?? a.source_kind}`}>
      <span className="thumb-kind">{mediaTypeLabel(a.media_type)}</span>
      <span className="thumb-src">{label}</span>
    </div>
  );
}

/** The large preview on an asset's page. External files are opened at their source; nothing is fetched from them. */
export function AssetPreview({ a }: { a: AssetRow }) {
  const mime = previewMime(a) ?? "";
  if (!a.view_url) {
    return <div className="asset-preview empty-state"><p className="small">{a.source_kind.startsWith("production_") ? "The linked production record no longer has a file or link." : "The file can't be shown right now. Reload the page to try again."}</p></div>;
  }
  if (a.view_signed) {
    if (mime.startsWith("image/")) {
      // eslint-disable-next-line @next/next/no-img-element
      return <div className="asset-preview"><img src={a.view_url} alt={a.title} /></div>;
    }
    if (mime.startsWith("video/")) return <div className="asset-preview"><video src={a.view_url} controls preload="metadata" playsInline /></div>;
    if (mime.startsWith("audio/")) return <div className="asset-preview is-audio"><audio src={a.view_url} controls preload="metadata" /></div>;
    return (
      <div className="asset-preview empty-state">
        <p className="small">{mediaTypeLabel(a.media_type)} · {a.current?.file_name ?? a.document?.file_name ?? "file"}</p>
        <a className="btn btn-inline" href={a.view_url} target="_blank" rel="noopener noreferrer">Open the file</a>
      </div>
    );
  }
  const where = a.source_kind === "drive" ? "Google Drive" : a.source_kind === "canva" ? "Canva" : hostOf(a.view_url);
  return (
    <div className="asset-preview empty-state">
      <p className="small">This {mediaTypeLabel(a.media_type).toLowerCase()} lives in {where}. Studio OS keeps the link and the details; it doesn&apos;t copy or read the file.</p>
      <a className="btn btn-inline" href={a.view_url} target="_blank" rel="noopener noreferrer">Open in {where}</a>
    </div>
  );
}

/** The honesty line: provenance, who it was for, and any disclosure. */
export function AssetTruth({ a }: { a: Pick<AssetRow, "provenance" | "client_name"> & { client_contact?: { full_name: string } | null } }) {
  const line = clientLine(a.provenance, a.client_name ?? a.client_contact?.full_name ?? null);
  const note = disclosure(a.provenance);
  return (
    <>
      {line && <p className="small asset-client">{line}</p>}
      {note && <p className="notice tone-warn small asset-disclosure">{note}</p>}
    </>
  );
}

export function AssetCard({ a, today, eager }: { a: AssetRow; today: string; eager?: boolean }) {
  return (
    <li className={`asset-card${a.status === "archived" ? " is-archived" : ""}`}>
      <Link href={`/marketing/assets/${a.id}`} className="asset-card-link">
        <div className="asset-thumb"><AssetThumb a={a} eager={eager} /></div>
        <div className="asset-card-body">
          <strong className="asset-title">{a.title}</strong>
          <span className="asset-badges">
            <ProvenanceBadge provenance={a.provenance} small />
            <UsageBadge usage={a.usage_rights} small />
            {a.status === "archived" && <span className="tag tag-sm tone-muted">Archived</span>}
            <LicenseBadge expires={a.license_expires} today={today} />
          </span>
          <span className="small block">{assetCategoryLabel(a.category)} · {sourceKindLabel(a.source_kind)}</span>
          {a.production && <span className="small block">{a.production.title}</span>}
          {clientLine(a.provenance, a.client_name) && <span className="small block asset-client">{clientLine(a.provenance, a.client_name)}</span>}
        </div>
      </Link>
    </li>
  );
}
