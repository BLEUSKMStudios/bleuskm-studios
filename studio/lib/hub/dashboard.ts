import "server-only";

import { loadSession } from "@/lib/auth/session";
import { isCrewCall } from "./casting-core.ts";
import { MODULES } from "./modules.ts";
import { addDays, studioToday } from "./dates.ts";

export type Deadline = {
  key: string;
  day: string;          // YYYY-MM-DD
  title: string;
  what: string;         // module title
  href: string;
  production_id: string | null;
  overdue: boolean;
};

const AHEAD_DAYS = 45;
const OVERDUE_DAYS = 21;

/**
 * Upcoming and recently overdue dates across every module this person can
 * see. Row Level Security filters each query, so nothing private leaks.
 */
export async function upcomingDeadlines(): Promise<Deadline[]> {
  const { supabase } = await loadSession();
  const today = studioToday();
  const from = addDays(today, -OVERDUE_DAYS);
  const to = addDays(today, AHEAD_DAYS);
  const sources = MODULES.filter((m) => m.dueField);
  const results = await Promise.all(
    sources.map(async (def) => {
      const cols = ["id", "production_id", def.titleField, def.dueField!, ...(def.doneWhen ? [def.doneWhen.column] : [])];
      let q = supabase.from(def.table).select([...new Set(cols)].join(", ")).gte(def.dueField!, from).lte(def.dueField!, to);
      for (const [k, v] of Object.entries(def.fixed ?? {})) q = q.eq(k, v);
      const { data } = await q.limit(100);
      return ((data ?? []) as unknown as Record<string, unknown>[])
        .filter((r) => !(def.doneWhen && def.doneWhen.values.includes(String(r[def.doneWhen.column]))))
        .map((r): Deadline => {
          const day = String(r[def.dueField!]);
          return {
            key: `${def.key}:${String(r.id)}`, day, title: String(r[def.titleField] ?? def.singular), what: def.title,
            href: `/${def.key}/${String(r.id)}`, production_id: (r.production_id as string | null) ?? null, overdue: day < today,
          };
        })
        // Only overdue items that still need doing: dated events in the past are just history.
        .filter((d) => !d.overdue || def.doneWhen);
    }),
  );
  // Casting deadlines (open calls).
  const { data: calls } = await supabase.from("casting_calls").select("id, production_id, title, deadline, status")
    .eq("status", "open").gte("deadline", `${today}T00:00:00Z`).lte("deadline", `${to}T23:59:59Z`).limit(50);
  const casting: Deadline[] = (calls ?? []).map((c) => ({
    key: `casting:${c.id}`, day: new Date(c.deadline as string).toLocaleDateString("en-CA", { timeZone: "America/Chicago" }),
    title: `${c.title as string} closes`, what: "Casting", href: "/casting", production_id: c.production_id as string, overdue: false,
  }));
  return [...results.flat(), ...casting].sort((a, b) => a.day.localeCompare(b.day)).slice(0, 25);
}

export type Notice = { tone: "warn" | "info" | "bad"; text: string; href?: string };

/** Things that need attention, from records this person can see (Row Level Security filters every count). */
export async function notices(): Promise<Notice[]> {
  const { supabase } = await loadSession();
  const today = studioToday();
  const now = new Date();
  const soon = new Date(now.getTime() + 3 * 86400_000).toISOString();
  const count = (table: string) => supabase.from(table).select("id", { count: "exact", head: true });
  const [fresh, calls, inquiries, overdue, blocked, drafts, unsigned, lapsing, lapsed, materials, { data: sheets }] = await Promise.all([
    supabase.from("casting_applications").select("call_id").eq("status", "submitted").limit(5000),
    supabase.from("casting_calls").select("id, public_slug").limit(500),
    count("intake_submissions").in("kind", ["inquiry", "client_inquiry"]).is("handled_at", null).neq("status", "spam"),
    count("production_tasks").lt("due_on", today).neq("status", "done"),
    count("production_tasks").eq("status", "blocked"),
    count("contract_requests").eq("status", "draft"),
    count("contract_requests").in("status", ["sent", "viewed"]).gt("expires_at", soon),
    count("contract_requests").in("status", ["sent", "viewed"]).gt("expires_at", now.toISOString()).lte("expires_at", soon),
    count("contract_requests").or(`status.eq.expired,and(status.in.(sent,viewed),expires_at.lte.${now.toISOString()})`),
    count("onboarding_packages").in("status", ["sent", "opened"]).eq("require_ack", true),
    supabase.from("call_sheet_sends").select("id, call_sheet_id, call_sheets!inner(shoot_date)").in("status", ["sent", "opened"]).gte("call_sheets.shoot_date", today).limit(500),
  ]);
  const crewCalls = new Set((calls.data ?? []).filter((c) => isCrewCall(c.public_slug as string)).map((c) => c.id as string));
  const crewApps = (fresh.data ?? []).filter((a) => crewCalls.has(a.call_id as string)).length;
  const castApps = (fresh.data ?? []).length - crewApps;
  const n = (x: number | null, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;
  const out: Notice[] = [];
  const add = (c: number | null | undefined, tone: Notice["tone"], text: (c: number) => string, href: string) => { if (c) out.push({ tone, text: text(c), href }); };
  add(castApps, "info", (c) => `${n(c, "new cast application")} to review`, "/applications?tab=cast&status=submitted");
  add(crewApps, "info", (c) => `${n(c, "new crew application")} to review`, "/applications?tab=crew&status=submitted");
  add(inquiries.count, "info", (c) => `${n(c, "project inquiry", "project inquiries")} to handle`, "/applications?tab=inquiries");
  add(overdue.count, "bad", (c) => `${n(c, "task is", "tasks are")} past due`, "/tracking");
  add(blocked.count, "warn", (c) => `${n(c, "task is", "tasks are")} blocked`, "/tracking");
  add(drafts.count, "info", (c) => `${n(c, "agreement")} drafted but not sent`, "/contracts?status=draft");
  add(lapsing.count, "warn", (c) => `${n(c, "unsigned agreement expires", "unsigned agreements expire")} within 3 days`, "/contracts");
  add(lapsed.count, "bad", (c) => `${n(c, "agreement")} expired without a signature`, "/contracts?status=expired");
  add(unsigned.count, "info", (c) => `${n(c, "agreement")} waiting for a signature`, "/contracts");
  add(materials.count, "info", (c) => `${n(c, "person hasn't", "people haven't")} confirmed their onboarding materials`, "/onboarding");
  add((sheets ?? []).length, "warn", (c) => `${n(c, "person hasn't", "people haven't")} confirmed an upcoming call sheet`, "/scheduling?tab=call-sheets");
  return out;
}
