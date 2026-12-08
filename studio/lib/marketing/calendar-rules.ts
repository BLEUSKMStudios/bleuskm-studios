// Content Studio calendar: pure rules shared by the pages, the reschedule
// action and the tests. All days are studio (Central) calendar days, because
// that's how the director plans; times are stored as UTC instants.

import { STUDIO_TZ, studioLocalToIso } from "../hub/casting-core.ts";

export const CALENDAR_VIEWS = [
  { key: "month", label: "Month" },
  { key: "week", label: "Week" },
  { key: "list", label: "List" },
  { key: "timeline", label: "Campaign timeline" },
] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number]["key"];

/** The time used when undated content is first dropped on a day. */
export const DEFAULT_TIME = "10:00";

/** Content at these stages keeps its date: it's live, or no longer planned. */
export const LOCKED_DATE_STATUSES = ["published", "archived", "cancelled", "rejected"] as const;
export const canReschedule = (status: string) => !(LOCKED_DATE_STATUSES as readonly string[]).includes(status);

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;

/** A real calendar day (YYYY-MM-DD) or null. */
export function parseDay(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = DAY.exec(v.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toISOString().slice(0, 10) === v.trim() && +m[1] >= 2000 && +m[1] <= 2100 ? v.trim() : null;
}

export function parseMonth(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = MONTH.exec(v.trim());
  return m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 2000 && +m[1] <= 2100 ? v.trim() : null;
}

function parts(iso: string, tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** The studio calendar day an instant falls on. */
export function studioDayOf(iso: string, tz = STUDIO_TZ): string {
  return parts(iso, tz).day;
}

/** "HH:MM" in studio time. */
export function studioTimeOf(iso: string, tz = STUDIO_TZ): string {
  return parts(iso, tz).time;
}

/** Moving to another day keeps the planned time of day (studio time); undated content gets 10:00. */
export function rescheduledIso(current: string | null, day: string, tz = STUDIO_TZ): string | null {
  if (!parseDay(day)) return null;
  const time = current ? studioTimeOf(current, tz) : DEFAULT_TIME;
  return studioLocalToIso(`${day}T${time}`, tz);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** Sunday that starts the week containing `day` (US calendars start on Sunday). */
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return addDays(day, -d.getUTCDay());
}

/** The weeks shown for a month: whole Sunday–Saturday rows covering it. */
export function monthGrid(month: string): { day: string; inMonth: boolean }[][] {
  const first = `${month}-01`;
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const weeks: { day: string; inMonth: boolean }[][] = [];
  for (let start = weekStart(first); start <= last; start = addDays(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => { const day = addDays(start, i); return { day, inMonth: day.slice(0, 7) === month }; }));
  }
  return weeks;
}

export function monthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

// ---------------------------------------------------------------------------
// Reminders: worked out from the saved content each time a page loads, so they
// can never go stale or pile up. Nothing is sent.
// ---------------------------------------------------------------------------
export type ReminderItem = { id: string; title: string; status: string; planned_at: string | null; deadline: string | null };
export type Reminder = { id: string; title: string; tone: "bad" | "warn"; text: string; sort: string };

const DONE = ["published", "archived", "cancelled", "rejected"];
const NOT_APPROVED = ["idea", "draft", "needs_revision", "in_review"];

/** `soonDays`: how far ahead counts as "coming up" (default three days). */
export function reminders(items: ReminderItem[], nowIso: string, soonDays = 3, tz = STUDIO_TZ): Reminder[] {
  const now = Date.parse(nowIso);
  const today = studioDayOf(nowIso, tz);
  const soon = now + soonDays * 86400000;
  const out: Reminder[] = [];
  for (const c of items) {
    if (DONE.includes(c.status)) continue;
    if (c.planned_at) {
      const t = Date.parse(c.planned_at);
      if (t < now) {
        out.push({ id: c.id, title: c.title, tone: "bad", sort: c.planned_at,
          text: c.status === "ready_to_publish" ? "Its planned time has passed. Publish it, then mark it published." : "Its planned time has passed and it isn't published. Pick a new date." });
      } else if (t <= soon && NOT_APPROVED.includes(c.status)) {
        out.push({ id: c.id, title: c.title, tone: "warn", sort: c.planned_at,
          text: c.status === "in_review" ? "Planned soon and waiting for your approval." : "Planned soon and not approved yet." });
      }
    }
    if (c.deadline && !c.planned_at) {
      if (c.deadline < today) out.push({ id: c.id, title: c.title, tone: "bad", sort: c.deadline, text: "Its deadline has passed." });
      else if (c.deadline <= addDays(today, soonDays)) out.push({ id: c.id, title: c.title, tone: "warn", sort: c.deadline, text: "Its deadline is coming up and it has no planned date." });
    }
  }
  return out.sort((a, b) => (a.tone === b.tone ? a.sort.localeCompare(b.sort) : a.tone === "bad" ? -1 : 1));
}

// ---------------------------------------------------------------------------
// Campaign timeline: where a bar or a dot sits, as a percentage of the range.
// ---------------------------------------------------------------------------
const dayNum = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86400000;

/** A campaign bar clipped to [from, to] (inclusive days); null when it's outside the range or undated. */
export function barSpan(start: string | null, end: string | null, from: string, to: string): { left: number; width: number; openStart: boolean; openEnd: boolean } | null {
  if (!start && !end) return null;
  const s = start ?? from;
  const e = end ?? to;
  if (e < from || s > to) return null;
  const total = dayNum(to) - dayNum(from) + 1;
  const a = Math.max(dayNum(s), dayNum(from)) - dayNum(from);
  const b = Math.min(dayNum(e), dayNum(to)) - dayNum(from) + 1;
  return { left: (a / total) * 100, width: Math.max(((b - a) / total) * 100, 0.8), openStart: !start || s < from, openEnd: !end || e > to };
}

/** A content dot on the timeline, or null when outside the range. */
export function dotAt(day: string, from: string, to: string): number | null {
  if (day < from || day > to) return null;
  const total = dayNum(to) - dayNum(from) + 1;
  return ((dayNum(day) - dayNum(from) + 0.5) / total) * 100;
}

/** Posts planned (not cancelled or rejected) in the week starting `start`. */
export function weekCount(items: { status: string; planned_at: string | null }[], start: string, tz = STUDIO_TZ): number {
  const end = addDays(start, 6);
  return items.filter((i) => i.planned_at && !["cancelled", "rejected", "archived"].includes(i.status))
    .map((i) => studioDayOf(i.planned_at!, tz)).filter((d) => d >= start && d <= end).length;
}
