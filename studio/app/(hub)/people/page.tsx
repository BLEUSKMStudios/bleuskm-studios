import Link from "next/link";
import { loadSession, requirePeopleManager } from "@/lib/auth/session";
import { hubContext } from "@/lib/hub/data";
import { listPeople } from "@/lib/hub/people";
import { ROLE_LABEL, type HubRole } from "@/lib/hub/roles";
import { addToProduction, cancelInvite, removeFromProduction, renewInvite } from "@/lib/hub/invite-actions";
import { PageHead } from "@/components/hub/Page";
import { ActionForm } from "@/components/hub/ActionForm";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { InviteTools } from "@/components/hub/InviteResult";
import { LocalTime } from "@/components/hub/LocalTime";

export const metadata = { title: "People & Invitations · BLEUSKM Studio OS" };

type Invite = { id: string; email: string; full_name: string; hub_role: HubRole; expires_at: string; emailed_at: string | null; hub_invitation_productions: { productions: { title: string } | null }[] };
type Member = { id: string; user_id: string; production_id: string; kind: string };

// Everyone with an account, which productions they belong to, and open
// invitations. The owner also manages access and deactivation from here.
export default async function PeoplePage() {
  const me = await requirePeopleManager();
  const { productions } = await hubContext();
  const { supabase } = await loadSession();
  const [people, { data: invites }, { data: members }] = await Promise.all([
    listPeople(),
    supabase.from("hub_invitations").select("id, email, full_name, hub_role, expires_at, emailed_at, hub_invitation_productions(productions(title))").eq("status", "pending").order("created_at", { ascending: false }),
    supabase.from("production_members").select("id, user_id, production_id, kind").eq("status", "active"),
  ]);
  const title = new Map(productions.map((p) => [p.id, p.title]));
  const current = productions.filter((p) => p.status !== "archived");
  const open = (invites ?? []) as unknown as Invite[];
  const now = new Date().toISOString();
  return (
    <>
      <PageHead title="People & Invitations" lead="Who can sign in, which productions they're on, and invitations waiting to be accepted.">
        <Link className="btn btn-inline" href="/people/invite">Invite someone</Link>
      </PageHead>
      {open.length > 0 && (
        <section className="panel">
          <h2>Waiting to be accepted</h2>
          <ul className="plain">
            {open.map((i) => (
              <li key={i.id} style={{ padding: "12px 0" }} data-testid="invite">
                <p><strong>{i.full_name}</strong> <span className="tag tag-sm">{ROLE_LABEL[i.hub_role]}</span>{i.expires_at <= now && <span className="tag tag-sm tone-warn">Expired</span>}
                  <span className="small block">{i.email}{i.hub_invitation_productions.length > 0 && ` · ${i.hub_invitation_productions.map((p) => p.productions?.title).filter(Boolean).join(", ")}`} · {i.emailed_at ? <>emailed <LocalTime iso={i.emailed_at} /></> : "not emailed"} · {i.expires_at <= now ? "expired" : "expires"} <LocalTime iso={i.expires_at} /></span></p>
                <InviteTools id={i.id} name={i.full_name} renew={renewInvite} cancel={cancelInvite} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="panel">
        <h2>Everyone with an account</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Name</th><th>Role</th><th>Productions</th><th>Status</th><th>Last signed in</th>{me.isOwner && <th></th>}</tr></thead>
            <tbody>
              {people.map((p) => {
                const mine = ((members ?? []) as Member[]).filter((m) => m.user_id === p.id && title.has(m.production_id));
                const addable = current.filter((x) => !mine.some((m) => m.production_id === x.id));
                return (
                  <tr key={p.id} data-testid="person">
                    <th scope="row">{p.full_name}<span className="small block">{p.job_title ? `${p.job_title} · ` : ""}{p.email}</span></th>
                    <td>{ROLE_LABEL[p.is_owner ? "owner" : p.hub_role ?? "team"]}</td>
                    <td>
                      {p.is_owner || p.hub_role === "coordinator" ? <span className="small">All productions</span> : (
                        <>
                          {mine.map((m) => (
                            <div key={m.id} className="actions-row">
                              <span>{title.get(m.production_id)} <span className="small">({m.kind})</span></span>
                              <ActionForm action={removeFromProduction} fields={{ id: m.id }} label="Remove" busy="Removing…" quiet confirm={`Remove ${p.full_name} from ${title.get(m.production_id)}? They stop seeing it straight away.`} />
                            </div>
                          ))}
                          {p.status === "active" && addable.length > 0 && (
                            <details><summary className="small">Add to a production</summary>
                              <HubForm action={addToProduction} className="inline-form" resetOnDone>
                                <input type="hidden" name="user_id" value={p.id} />
                                <select name="production_id" aria-label="Production">{addable.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select>
                                <select name="kind" aria-label="As" defaultValue={p.hub_role === "cast" ? "cast" : p.hub_role === "crew" ? "crew" : "team"}><option value="cast">Cast</option><option value="crew">Crew</option><option value="team">Team</option></select>
                                <Submit quiet busy="Adding…">Add</Submit>
                              </HubForm>
                            </details>
                          )}
                        </>
                      )}
                    </td>
                    <td>{p.status === "deactivated" ? <span className="tag tag-archived">Deactivated</span> : p.invitePending ? <span className="tag tag-planning">Invitation pending</span> : <span className="tag tag-active">Active</span>}</td>
                    <td><LocalTime iso={p.lastSignIn} /></td>
                    {me.isOwner && <td>{p.is_owner ? <span className="small">Full access</span> : <Link className="link" href={`/settings/users/${p.id}`}>Manage access</Link>}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!me.isOwner && <p className="small">To deactivate an account or change what someone can open, ask the studio owner.</p>}
      </section>
    </>
  );
}
