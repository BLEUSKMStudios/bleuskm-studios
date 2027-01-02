import Link from "next/link";
import { loadSession } from "@/lib/auth/session";
import { dbCheck, hubContext } from "@/lib/hub/data";
import { emailTemplates } from "@/lib/hub/email-templates";
import { isUuid } from "@/lib/sections";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { TeamComposer } from "./TeamComposer";

export const metadata = { title: "Email cast & crew · BLEUSKM Studio OS" };

// Availability requests, announcements and follow-ups to a production's
// roster: a personal email each, from crew@ or casting@.
export default async function EmailTeam({ searchParams }: { searchParams: Promise<{ production?: string; template?: string; person?: string }> }) {
  const { me, productions } = await hubContext();
  const sp = await searchParams;
  const active = productions.filter((p) => p.status !== "archived");
  const p = active.find((x) => x.id === sp.production) ?? active[0];
  if (!p || !(await dbCheck(p.id, "communications", "edit"))) return <NoAccess what="emailing this production's cast and crew (Edit access to Communications)" />;
  const { supabase } = await loadSession();
  const [{ data: people }, templates] = await Promise.all([
    supabase.from("production_team").select("id, full_name, email, position, department, team, status").eq("production_id", p.id).neq("status", "released").order("team").order("full_name").limit(500),
    emailTemplates("manual"),
  ]);
  return (
    <>
      <PageHead title="Email cast & crew" lead={<><Link className="link" href="/communications">Communications</Link> · everyone gets their own email and can&apos;t see who else received it. Cast hear from casting@, crew from crew@.</>} />
      {active.length > 1 && (
        <nav className="filters" aria-label="Production">
          {active.map((x) => <Link key={x.id} className={`chip${x.id === p.id ? " on" : ""}`} href={`/communications/team?production=${x.id}`}>{x.title}</Link>)}
        </nav>
      )}
      <section className="panel">
        {(people ?? []).length === 0
          ? <div className="empty-state"><p className="small">Nobody is on {p.title}&apos;s roster yet. People are added when an applicant is offered a role, or in <Link className="link" href="/crew">Crew</Link>.</p></div>
          : <TeamComposer key={p.id} productionId={p.id} film={p.title} sender={me.fullName} people={(people ?? []) as never} startIds={isUuid(sp.person ?? "") ? [sp.person!] : []} startKey={sp.template ?? ""}
              templates={templates.filter((t) => !t.key.startsWith("inquiry_")).map(({ key, name, subject, body }) => ({ key, name, subject, body }))} />}
      </section>
    </>
  );
}
