"use client";

import { startTransition, useActionState, useState } from "react";
import { invitePerson } from "@/lib/hub/invite-actions";
import { ROLE_HELP, ROLE_LABEL, memberKind, type HubRole } from "@/lib/hub/roles";
import { InviteResult } from "@/components/hub/InviteResult";

export function InviteForm({ roles, productions, start }: {
  roles: HubRole[];
  productions: { id: string; title: string }[];
  start: { name: string; email: string; role: HubRole; productionId: string; teamId: string; jobTitle: string };
}) {
  const [state, action, pending] = useActionState(invitePerson, undefined);
  const [role, setRole] = useState<HubRole>(start.role);
  const required = role === "cast" || role === "crew";
  return (
    <form className="form-grid" onSubmit={(e) => { e.preventDefault(); if (pending) return; const d = new FormData(e.currentTarget); startTransition(() => action(d)); }}>
      <InviteResult state={state} />
      {start.teamId && <input type="hidden" name="team_id" value={start.teamId} />}
      <label className="field"><span>Name</span><input name="full_name" autoComplete="off" maxLength={120} required defaultValue={start.name} /></label>
      <label className="field"><span>Email</span><input name="email" type="email" autoComplete="off" required defaultValue={start.email} /></label>
      <label className="field wide"><span>Role</span>
        <select name="role" value={role} onChange={(e) => setRole(e.target.value as HubRole)}>
          {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
        <span className="small">{ROLE_HELP[role]}</span>
      </label>
      {(role === "coordinator" || role === "team") && <label className="field wide"><span>Job title (optional)</span><input name="job_title" maxLength={120} defaultValue={start.jobTitle} /></label>}
      {memberKind(role) && role !== "coordinator" && productions.length > 0 && (
        <fieldset className="field wide"><legend>{required ? "Production" : "Productions (optional)"}</legend>
          {productions.map((p) => (
            <label key={p.id} className="small block"><input type="checkbox" name="production_id" value={p.id} defaultChecked={p.id === start.productionId} /> {p.title}</label>
          ))}
        </fieldset>
      )}
      <label className="small wide"><input type="checkbox" name="send_email" defaultChecked /> Email the invitation now (you also get a link to text)</label>
      <div className="wide form-actions"><button className="btn btn-inline" type="submit" disabled={pending}>{pending ? "Working…" : "Create invitation"}</button></div>
    </form>
  );
}
