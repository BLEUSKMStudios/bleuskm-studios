// Messages: shapes and small rules shared by the server and the browser.
// Pure code (unit-tested). The database decides who may read or do anything.

export type Role = "owner" | "coordinator" | "team" | "cast" | "crew" | "network" | null;
export type ChannelKind = "announcement" | "team" | "admin" | "network" | "production" | "department" | "group" | "dm";

export type Channel = {
  id: string; kind: ChannelKind; name: string; topic: string | null;
  production_id: string | null; production: string | null; department: string | null;
  posting: "everyone" | "managers"; notify: "all" | "mentions" | "muted";
  last_read_at: string; last_message_at: string | null;
  person: string | null; person_role: Role;
  unread: number; mentioned: boolean; can_post: boolean; can_manage: boolean;
};

export type FileInfo = { id: string; name: string; mime: string | null; size: number | null };
export type Answer = "yes" | "maybe" | "no";
export type DayAnswers = { day: string; mine: Answer | null; yes: number; maybe: number; no: number };

export type Message = {
  id: string; channel_id: string; parent_id: string | null; author_id: string | null; author: string; author_role: Role;
  kind: "text" | "availability" | "call_sheet" | "schedule" | "document";
  body: string; urgent: boolean; ack_required: boolean; mention_all: boolean; mentions: { id: string; name: string }[];
  created_at: string; edited_at: string | null; deleted: boolean; pinned: boolean;
  reply_count: number; last_reply_at: string | null; mine: boolean; files: FileInfo[];
  acked: boolean; ack_count: number | null; ack_total: number | null; dates: DayAnswers[] | null;
};
export type Found = Message & { channel: string; production: string | null; why?: "todo" | "mention" };
export type Person = { id: string; name: string; role: Role; position?: string | null; manages?: boolean };
export type Response = { id: string; name: string; at: string | null; answers: Record<string, Answer> | null };
export type Managed = {
  id: string; kind: ChannelKind; name: string; topic: string | null; production_id: string | null; production: string | null;
  posting: "everyone" | "managers"; archived: boolean; joined: boolean; members: number;
};
export type SharedFile = FileInfo & { at: string; by: string };

export const ROLE_LABEL: Record<Exclude<Role, null>, string> = {
  owner: "Studio owner", coordinator: "Production coordinator", team: "Studio team", cast: "Cast", crew: "Crew", network: "Creative network",
};

/** Cast, crew and network members use Messages only. Everyone else also works in the hub. */
export function isMessagesOnly(role: string | null | undefined): boolean {
  return role === "cast" || role === "crew" || role === "network";
}

/** The list on the left: studio channels, one group per production, then conversations. */
export function groupChannels(channels: readonly Channel[]): { key: string; label: string; channels: Channel[] }[] {
  const studio = channels.filter((c) => !c.production_id && c.kind !== "dm" && c.kind !== "group");
  const productions = new Map<string, { key: string; label: string; channels: Channel[] }>();
  for (const c of channels) {
    if (!c.production_id) continue;
    const g = productions.get(c.production_id) ?? { key: c.production_id, label: c.production ?? "Production", channels: [] };
    g.channels.push(c);
    productions.set(c.production_id, g);
  }
  const talks = channels.filter((c) => c.kind === "dm" || c.kind === "group")
    .sort((a, b) => (b.last_message_at ?? "").localeCompare(a.last_message_at ?? "") || a.name.localeCompare(b.name));
  return [
    { key: "studio", label: "Studio", channels: studio },
    ...[...productions.values()].sort((a, b) => a.label.localeCompare(b.label)),
    { key: "direct", label: "Direct messages", channels: talks },
  ].filter((g) => g.channels.length > 0);
}

/** Who is written after "@" in the text, longest names first so "Ana Maria" beats "Ana". */
export function mentionedIn(body: string, people: readonly Person[]): { ids: string[]; all: boolean } {
  let rest = body;
  const ids: string[] = [];
  for (const p of [...people].sort((a, b) => b.name.length - a.name.length)) {
    const at = `@${p.name}`;
    if (rest.includes(at)) { ids.push(p.id); rest = rest.split(at).join(" "); }
  }
  return { ids, all: /(^|\s)@everyone\b/i.test(rest) };
}

export type Piece = { t: "text" | "link" | "mention"; v: string };
/** Splits a message into text, web links and mentions. Nothing is ever treated as HTML. */
export function pieces(body: string, names: readonly string[]): Piece[] {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ats = [...names].sort((a, b) => b.length - a.length).map((n) => `@${esc(n)}`);
  const re = new RegExp(`(https?:\\/\\/[^\\s<>"]+)|(${[...ats, "@everyone\\b"].join("|")})`, "gi");
  const out: Piece[] = [];
  let i = 0;
  for (const m of body.matchAll(re)) {
    let v = m[0];
    if (m[1]) v = v.replace(/[.,;:!?)\]]+$/, "");
    if (m.index > i) out.push({ t: "text", v: body.slice(i, m.index) });
    out.push({ t: m[1] ? "link" : "mention", v });
    i = m.index + v.length;
  }
  if (i < body.length) out.push({ t: "text", v: body.slice(i) });
  return out;
}

// ---------------------------------------------------------------- Files
export const CHAT_BUCKET = "chat-files";
export const MAX_CHAT_FILE = 25 * 1024 * 1024;
export const MAX_FILES = 10;
const TYPES: Record<string, string> = {
  pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain", csv: "text/csv", fountain: "text/plain",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", heic: "image/heic",
  mp4: "video/mp4", mov: "video/quicktime", m4a: "audio/mp4", mp3: "audio/mpeg", wav: "audio/wav",
};
export const CHAT_ACCEPT = Object.keys(TYPES).map((e) => `.${e}`).join(",");
export function chatFileType(name: string): string | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return ext ? TYPES[ext] ?? null : null;
}
/** Shown inside the message (the rest download or open in a new tab). */
export function isPicture(mime: string | null): boolean {
  return ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(mime ?? "");
}
export function fileSize(n: number | null): string {
  if (!n) return "";
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// ---------------------------------------------------------------- Notifications
/**
 * Push services a browser may give us. The server posts to this address, so
 * anything else is refused.
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
export function isPushEndpoint(url: unknown, testHost?: string): url is string {
  if (typeof url !== "string" || url.length > 1000) return false;
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (testHost && u.host === testHost) return true;
  return u.protocol === "https:" && !u.port && !u.username && PUSH_HOSTS.some((h) => h.test(u.hostname));
}

export type PushPayload = { title: string; body: string; url: string; tag: string };
export function pushPayload(m: Pick<Message, "id" | "channel_id" | "parent_id" | "author" | "body" | "urgent" | "ack_required" | "files">, c: { kind: ChannelKind; name: string; production: string | null }, reminder = false): PushPayload {
  const where = c.kind === "dm" ? "" : `${c.production ? `${c.production} · ` : ""}${c.name}`;
  const text = m.body.replace(/\s+/g, " ").trim() || (m.files.length ? `Sent ${m.files.length === 1 ? m.files[0].name : `${m.files.length} files`}` : "New message");
  const title = reminder ? "Please confirm" : m.urgent ? "Urgent" : m.ack_required ? "Please confirm" : c.kind === "dm" ? m.author : where;
  const lead = title === where || c.kind === "dm" && title === m.author ? (c.kind === "dm" ? "" : `${m.author}: `) : `${where || m.author}: `;
  const body = `${lead}${text}`;
  return {
    title, body: body.length > 180 ? `${body.slice(0, 177)}…` : body,
    url: messagePath(m.channel_id, m.parent_id ?? (reminder ? m.id : null)), tag: m.ack_required || m.urgent ? m.id : m.channel_id,
  };
}

export function messagePath(channel: string, thread?: string | null): string {
  return `/messages/c/${channel}${thread ? `?t=${thread}` : ""}`;
}

/** Messages in a row from the same person within five minutes share one heading. */
export function follows(prev: Message | undefined, m: Message): boolean {
  return !!prev && prev.author_id === m.author_id && !prev.deleted && !m.urgent && !m.ack_required && m.kind === "text"
    && new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60_000
    && new Date(m.created_at).toDateString() === new Date(prev.created_at).toDateString();
}

/** Newest page plus whatever older messages were already loaded, oldest first. */
export function mergeHistory(loaded: readonly Message[], newestFirst: readonly Message[], pageSize: number): Message[] {
  const fresh = [...newestFirst].reverse();
  if (newestFirst.length < pageSize || !fresh.length) return fresh;
  const from = fresh[0].created_at;
  return [...loaded.filter((m) => m.created_at < from), ...fresh];
}

/** Studio OS records that can be posted to a channel, and how each shows there. */
export const SHARE_KIND = { call_sheets: "call_sheet", schedule_events: "schedule", documents: "document" } as const;
/** Document types that may go in a channel. Contracts, releases, permits and budgets never do (the database checks too). */
export const SHAREABLE_DOCS: readonly string[] = ["script", "sides", "treatment", "schedule", "rehearsal", "call_sheet", "location_info", "guide", "report", "other"];
