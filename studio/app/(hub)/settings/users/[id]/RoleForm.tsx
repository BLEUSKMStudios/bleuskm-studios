"use client";

import { useState } from "react";
import { HubForm, Submit } from "@/components/hub/HubForm";
import { changeRole } from "@/lib/hub/invite-actions";
import { HUB_ROLES, ROLE_HELP, ROLE_LABEL, type HubRole } from "@/lib/hub/roles";

export function RoleForm({ userId, name, role }: { userId: string; name: string; role: HubRole }) {
  const [v, setV] = useState<HubRole>(role);
  return (
    <HubForm action={changeRole} className="inline-form" confirm={`Set ${name} to ${ROLE_LABEL[v]}? This replaces their section access below with that role's standard access.`}>
      <input type="hidden" name="user_id" value={userId} />
      <label className="field"><span>Role</span>
        <select name="role" value={v} onChange={(e) => setV(e.target.value as HubRole)}>{HUB_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
        <span className="small">{ROLE_HELP[v]}</span>
      </label>
      <div><Submit quiet>{v === role ? "Reset to standard access" : "Change role"}</Submit></div>
    </HubForm>
  );
}
