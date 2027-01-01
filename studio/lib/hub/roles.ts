// Account roles. Pure code (unit-tested). A role says what kind of account
// someone has and who may invite them; section access stays in access_grants.

export const HUB_ROLES = ["coordinator", "team", "cast", "crew", "network"] as const;
export type HubRole = (typeof HUB_ROLES)[number];
export type AnyRole = "owner" | HubRole;

export const ROLE_LABEL: Record<AnyRole, string> = {
  owner: "Studio owner",
  coordinator: "Production coordinator",
  team: "Studio team",
  cast: "Cast",
  crew: "Crew",
  network: "Network",
};

export const ROLE_HELP: Record<HubRole, string> = {
  coordinator: "Administrative assistant and production coordinator. Runs casting, crew, scheduling, documents, contracts, communications and contacts. No settings, billing or budget.",
  team: "Employee or collaborator. Starts with no sections; the owner opens what they need.",
  cast: "Confirmed cast. Messages and announcements for their production only.",
  crew: "Crew member. Messages and announcements for their production only.",
  network: "Approved collaborator. Network announcements and direct messages only.",
};

export function isHubRole(v: unknown): v is HubRole {
  return typeof v === "string" && (HUB_ROLES as readonly string[]).includes(v);
}

/** Who may open the People page: the owner and the coordinator. */
export function managesPeople(role: AnyRole): boolean {
  return role === "owner" || role === "coordinator";
}

/** The roles this person may hand out (the database enforces the same rule). */
export function invitableRoles(role: AnyRole): HubRole[] {
  if (role === "owner") return [...HUB_ROLES];
  return role === "coordinator" ? ["cast", "crew", "network"] : [];
}

/** Cast, crew and network members use messages only. */
export function messagesOnly(role: AnyRole): boolean {
  return role === "cast" || role === "crew" || role === "network";
}

/** Where someone lands after accepting an invitation or signing in. */
export function homeFor(role: AnyRole): string {
  return messagesOnly(role) ? "/messages" : "/";
}

/** How a member of this role belongs to a production. */
export function memberKind(role: HubRole): "cast" | "crew" | "team" | null {
  if (role === "cast" || role === "crew") return role;
  return role === "network" ? null : "team";
}

export const INVITE_DAYS = 7;

export function invitationEmail(o: { firstName: string; role: HubRole; jobTitle?: string | null; films: string[]; link: string; expires: string; inviter: string }): { subject: string; body: string } {
  const where = o.films.length ? ` for ${o.films.join(" and ")}` : "";
  const what = messagesOnly(o.role)
    ? `You're invited to the BLEUSKM Studios communications network${where}. It's where messages, announcements and production updates are shared.`
    : `You're invited to BLEUSKM Studio OS${o.jobTitle ? ` as ${o.jobTitle}` : ""}${where}. It's where the studio runs its productions.`;
  return {
    subject: messagesOnly(o.role) ? `Your invitation to the BLEUSKM Studios network${where}` : "Your invitation to BLEUSKM Studio OS",
    body: [
      `Hi ${o.firstName},`, "", what, "",
      "Open this link to choose your password:", o.link, "",
      messagesOnly(o.role) ? "Open it on the phone you want to use, so you can get message notifications there." : "Open it on your computer. You'll also need an authenticator app on your phone, such as Google Authenticator, for two-step sign-in.",
      "", `The link is personal to you, works once, and expires ${o.expires}. Please don't forward it.`, "",
      "If you weren't expecting this, you can ignore it or reply to this email.", "", o.inviter, "BLEUSKM Studios",
    ].join("\n"),
  };
}
