import Link from "next/link";
import { loadSession } from "@/lib/auth/session";
import { hubContext } from "@/lib/hub/data";
import { apiBlockReason } from "@/lib/integrations/rules";
import { revokeToken, saveIntegrationAccess } from "@/lib/integrations/actions";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { ActionForm } from "@/components/hub/ActionForm";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { LocalTime } from "@/components/hub/LocalTime";
import { IssueToken } from "./IssueToken";

export const metadata = { title: "Integrations · BLEUSKM Studio OS" };

type Overview = {
  client: string; enabled: boolean;
  productions: { id: string; title: string; shared: boolean }[];
  credentials: { id: string; scopes: string[]; issued_at: string; expires_at: string; revoked_at: string | null; last_used_at: string | null }[];
  answered_24h: number;
  recent: { at: string; endpoint: string; outcome: string }[];
};

const OUTCOMES: Record<string, string> = {
  unknown_token: "Refused: unknown token", revoked_token: "Refused: revoked token", expired_token: "Refused: expired token",
  too_many_failures: "Refused: too many wrong tokens", rate_limited: "Refused: too many requests", insufficient_scope: "Refused: not allowed",
  hidden_project: "Refused: production not shared", access_on: "Access saved, on", access_off: "Access saved, off", token_issued: "Token made", token_revoked: "Token revoked",
};

// Owner only. What Rocky's dashboard may read, its tokens, and what it asked for.
export default async function Integrations() {
  const { me } = await hubContext();
  if (!me.isOwner) return <NoAccess what="Integrations" />;
  const { supabase } = await loadSession();
  const { data, error } = await supabase.rpc("integration_overview");
  const head = <PageHead title="Integrations" lead={<><Link className="link" href="/settings">Settings</Link> · read-only access for Rocky&apos;s dashboard.</>} />;
  if (error || !data) return <>{head}<section className="panel"><p className="msg error">Integrations aren&apos;t set up on this database yet.</p></section></>;
  const o = data as Overview;
  // eslint-disable-next-line react-hooks/purity -- a server page, rendered per request
  const now = Date.now();
  const status = (c: Overview["credentials"][number]): [string, string] => {
    if (c.revoked_at) return ["Revoked", "muted"];
    const days = (Date.parse(c.expires_at) - now) / 86400000;
    if (days <= 0) return ["Expired", "muted"];
    return days <= 14 ? [`Expires in ${Math.max(1, Math.ceil(days))} day${days <= 1 ? "" : "s"}`, days <= 3 ? "bad" : "warn"] : ["Active", "good"];
  };
  const active = o.credentials.filter((c) => !c.revoked_at && Date.parse(c.expires_at) > now);
  const blocked = apiBlockReason();
  return (
    <>
      {head}
      <section className="panel">
        <h2>Rocky&apos;s dashboard</h2>
        <p className="small">It can read counts, production tasks, application statuses, inquiry types and dates, and links back here. It never sees names, contact details, messages, files or contracts, and it can&apos;t change anything.</p>
        <p>
          {blocked ? <span className="tag tone-muted">Off on this deployment</span> : o.enabled ? <span className="tag tone-good">On</span> : <span className="tag tone-muted">Off</span>}
          {blocked && <span className="small block">{blocked}</span>}
        </p>
        <HubForm action={saveIntegrationAccess}>
          <label className="check wide"><input type="checkbox" name="enabled" defaultChecked={o.enabled} /> Let the dashboard read Studio OS</label>
          <fieldset className="field wide">
            <legend>Productions it may see</legend>
            {o.productions.map((p) => (
              <label className="check" key={p.id}><input type="checkbox" name="production" value={p.id} defaultChecked={p.shared} /> {p.title}</label>
            ))}
            <p className="small">New productions stay hidden until you tick them.</p>
          </fieldset>
          <div className="wide form-actions"><Submit>Save</Submit></div>
        </HubForm>
      </section>

      <section className="panel">
        <h2>Access tokens</h2>
        {o.credentials.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Made</th><th>Expires</th><th>Last used</th><th>Status</th><th /></tr></thead>
              <tbody>
                {o.credentials.map((c) => {
                  const [label, tone] = status(c);
                  return (
                    <tr key={c.id}>
                      <th scope="row" className="nowrap"><LocalTime iso={c.issued_at} /></th>
                      <td className="nowrap"><LocalTime iso={c.expires_at} /></td>
                      <td className="nowrap">{c.last_used_at ? <LocalTime iso={c.last_used_at} /> : "Never"}</td>
                      <td><span className={`tag tone-${tone}`}>{label}</span></td>
                      <td>{active.includes(c) && <ActionForm action={revokeToken} fields={{ id: c.id }} label="Revoke" busy="Revoking…" quiet confirm="Revoke this token? The dashboard stops working until it has a new one." />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <IssueToken active={active.length} />
      </section>

      <section className="panel">
        <h2>Activity</h2>
        <p className="small">{o.answered_24h} request{o.answered_24h === 1 ? "" : "s"} answered in the last 24 hours. Changes and refused requests are listed here.</p>
        {o.recent.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>When</th><th>Where</th><th>What happened</th></tr></thead>
              <tbody>
                {o.recent.map((r, i) => (
                  <tr key={i}><th scope="row" className="nowrap"><LocalTime iso={r.at} /></th><td>{r.endpoint === "settings" ? "Settings" : `/${r.endpoint}`}</td><td>{OUTCOMES[r.outcome] ?? r.outcome}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
