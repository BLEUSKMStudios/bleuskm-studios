import { CLAIM_LABEL } from "@/lib/collective/rules";

// Renders a proposal's body for review. Everything is shown as plain text
// (React escapes it), so nothing an agent wrote can run in the page.

type Body = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const PLATFORM_LABEL: Record<string, string> = { instagram: "Instagram", tiktok: "TikTok", echos: "Echos", newsletter: "Newsletter" };
const list = (v: unknown) => (Array.isArray(v) ? v : []);

function Text({ label, value }: { label: string; value: unknown }) {
  const t = s(value).trim();
  if (!t) return null;
  return (
    <div className="fact"><dt>{label}</dt><dd className="pre">{t}</dd></div>
  );
}

export function Ledger({ ledger }: { ledger: unknown }) {
  const rows = list(ledger) as { claim?: string; claim_kind?: string; source_url?: string; credit?: string }[];
  if (rows.length === 0) return <p className="small">No ledger entries.</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Claim</th><th>Label</th><th>Source</th><th>Credit</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{s(r.claim)}</td>
              <td className="nowrap"><span className={`tag tag-sm tone-${r.claim_kind === "historical_fact" ? "info" : r.claim_kind === "speculative_concept" ? "warn" : "muted"}`}>{CLAIM_LABEL[s(r.claim_kind)] ?? s(r.claim_kind)}</span></td>
              <td className="small">{r.source_url ? <a className="link" href={r.source_url} target="_blank" rel="noopener noreferrer nofollow">{r.source_url.replace(/^https:\/\//, "").slice(0, 60)}</a> : "—"}</td>
              <td className="small">{s(r.credit) || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ProposalBody({ kind, body }: { kind: string; body: Body }) {
  const b = body;
  switch (kind) {
    case "briefing":
      return (
        <>
          <p className="lead-line">{s(b.headline)}</p>
          {(["waiting_on_you", "finished", "risks"] as const).map((k) => list(b[k]).length > 0 && (
            <section key={k}><h3>{k === "waiting_on_you" ? "Waiting on you" : k === "finished" ? "Finished" : "Risks"}</h3><ul className="plain-list">{list(b[k]).map((x, i) => <li key={i}>{s(x)}</li>)}</ul></section>
          ))}
          {list(b.deadlines).length > 0 && (
            <section><h3>Next 14 days</h3><ul className="plain-list">{(list(b.deadlines) as Body[]).map((d, i) => <li key={i}><strong>{s(d.date)}</strong> {s(d.title)}{d.note ? ` · ${s(d.note)}` : ""}</li>)}</ul></section>
          )}
          {b.spend_note ? <p className="small">{s(b.spend_note)}</p> : null}
        </>
      );
    case "idea":
      return (
        <dl className="facts">
          <Text label="Hook" value={b.hook} /><Text label="Description" value={b.description} />
          <Text label="Visual direction" value={b.visual_direction} /><Text label="Formats" value={b.formats} />
          <Text label="Platforms" value={list(b.platforms).join(", ")} /><Text label="Track" value={b.track} /><Text label="Tags" value={list(b.tags).join(", ")} />
        </dl>
      );
    case "campaign_concept":
      return (
        <>
          <dl className="facts">
            <Text label="Name" value={b.name} /><Text label="Type" value={s(b.campaign_type).replace(/_/g, " ")} />
            <Text label="Objective" value={b.objective} /><Text label="Audience" value={b.audience} />
            <Text label="Concept" value={b.concept} /><Text label="Structure" value={b.structure} />
            <Text label="Footage and rights" value={b.rights_and_assets} />
          </dl>
          <h3>Starter ideas</h3>
          <ul className="plain-list">{(list(b.ideas) as Body[]).map((x, i) => <li key={i}><strong>{s(x.title)}</strong> · {s(x.hook)}<span className="small block">{s(x.description)}</span></li>)}</ul>
          {list(b.ledger).length > 0 && <><h3>Source ledger</h3><Ledger ledger={b.ledger} /></>}
        </>
      );
    case "scene_analysis":
      return (
        <>
          <p className="eyebrow">THE ARCHIVE · Observation → Pattern → Recognition → Ledger</p>
          <dl className="facts">
            <Text label="Subject" value={b.subject} />
            <Text label="Observation" value={b.observation} /><Text label="Pattern" value={b.pattern} />
            <Text label="Recognition (interpretation)" value={b.recognition} />
          </dl>
          <h3>Scene-analysis outline</h3>
          <ol>{(list(b.scene_outline) as Body[]).map((x, i) => <li key={i}><strong>{s(x.beat)}</strong> <span className="small">({s(x.reference)})</span><span className="block">{s(x.note)}</span></li>)}</ol>
          <h3>Ledger</h3>
          <Ledger ledger={b.ledger} />
          <dl className="facts"><Text label="Credits" value={b.credits} /><Text label="Rights" value={b.rights_notes} /><Text label="Carousel angle" value={b.carousel_angle} /></dl>
        </>
      );
    case "artist_spotlight":
      return (
        <>
          <dl className="facts"><Text label="Subject" value={b.subject} /><Text label="Angle" value={b.angle} /></dl>
          {(list(b.sections) as Body[]).map((x, i) => <section key={i}><h3>{s(x.heading)}</h3><p className="pre">{s(x.text)}</p></section>)}
          <h3>Ledger</h3><Ledger ledger={b.ledger} />
          <dl className="facts"><Text label="Credits" value={b.credits} /><Text label="Rights" value={b.rights_notes} /></dl>
        </>
      );
    case "treatment":
      return (
        <>
          <dl className="facts"><Text label="Logline" value={b.logline} /><Text label="Tone" value={b.tone} /><Text label="Visual approach" value={b.visual_approach} /></dl>
          {(list(b.structure) as Body[]).map((x, i) => <section key={i}><h3>{s(x.part)}</h3><p className="pre">{s(x.text)}</p></section>)}
          {list(b.references).length > 0 && <><h3>References (credited)</h3><ul className="plain-list">{(list(b.references) as Body[]).map((x, i) => <li key={i}><strong>{s(x.title)}</strong> · {s(x.credit)}<span className="small block">{s(x.why)}</span></li>)}</ul></>}
          {list(b.footage_needed).length > 0 && <><h3>Real footage needed</h3><ul className="plain-list">{list(b.footage_needed).map((x, i) => <li key={i}>{s(x)}</li>)}</ul></>}
        </>
      );
    case "director_note":
      return (
        <>
          <p className="notice tone-info">A first draft for you to rewrite. It is never published as yours without your edit.</p>
          <p className="pre">{s(b.draft)}</p>
          <dl className="facts"><Text label="Voice notes" value={b.voice_notes} /><Text label="Needs from you" value={list(b.needs_from_director).join("\n")} /></dl>
        </>
      );
    case "content_draft":
      return (
        <>
          <dl className="facts">
            <Text label="Category" value={s(b.category).replace(/_/g, " ")} /><Text label="Suggested date" value={b.suggested_date} />
            <Text label="Assets and rights" value={b.assets_and_rights} /><Text label="Credits" value={b.credits} />
          </dl>
          {list(b.posts).length > 0 && (
            <p className="small">{list(b.posts).length === 1 ? "One post, one draft." : `${list(b.posts).length} posts. Each becomes its own draft that you edit and approve separately.`}</p>
          )}
          {(list(b.posts).length > 0 ? (list(b.posts) as Body[]) : (list(b.variants) as Body[])).map((v, i, all) => (
            <section key={i} className="panel" data-post={i + 1}>
              <h3>{list(b.posts).length > 0 ? `Draft ${i + 1} of ${all.length} · ` : ""}{PLATFORM_LABEL[s(v.platform)] ?? s(v.platform)} · {s(v.format)}</h3>
              {v.title ? <p className="lead-line">{s(v.title)}</p> : null}
              <dl className="facts">
                <Text label="Carousel" value={v.carousel_outline} /><Text label="Script" value={v.script} /><Text label="Caption" value={v.caption} />
                <Text label="Hashtags" value={v.hashtags} /><Text label="CTA" value={v.cta} /><Text label="Media" value={v.media_notes} />
              </dl>
            </section>
          ))}
          {list(b.ledger).length > 0 && <><h3>Source ledger</h3><Ledger ledger={b.ledger} /></>}
        </>
      );
    default:
      return <pre className="pre small">{JSON.stringify(b, null, 2)}</pre>;
  }
}
