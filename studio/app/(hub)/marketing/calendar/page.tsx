import Link from "next/link";
import { marketingAccess, marketingSettings } from "@/lib/marketing/data";
import { campaigns as loadCampaigns, choices, contentList, type ContentRow } from "@/lib/marketing/content-data";
import { CAMPAIGN_STATUSES, CONTENT_STATUSES, PLATFORMS, parseFilters, platformLabel, statusOf } from "@/lib/marketing/content-rules";
import {
  CALENDAR_VIEWS, addDays, addMonths, barSpan, canReschedule, dotAt, monthGrid, monthLabel, parseDay, parseMonth, reminders,
  studioDayOf, studioTimeOf, weekCount, weekStart, type CalendarView,
} from "@/lib/marketing/calendar-rules";
import { writeBlockReason } from "@/lib/hub/env";
import { formatDay, relativeDay, studioToday } from "@/lib/hub/dates";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { CalendarBoard, type BoardCell, type BoardItem } from "@/components/marketing/CalendarBoard";

export const metadata = { title: "Content calendar · BLEUSKM Studio OS" };

// Content Studio: the month calendar, the week board, a dated list and the
// campaign timeline, all from the same saved content. Moving content changes
// only its date; approval, publishing and the status rules work as before.

const HIDDEN = ["archived", "cancelled", "rejected"];
const OPEN = ["idea", "draft", "in_review", "approved", "ready_to_publish", "needs_revision"];

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await marketingAccess();
  if (access.marketing === "none") return <NoAccess what="the content calendar" />;
  const sp = await searchParams;
  const one = (k: string) => { const v = sp[k]; return Array.isArray(v) ? v[0] : v; };
  const view: CalendarView = CALENDAR_VIEWS.some((v) => v.key === one("view")) ? (one("view") as CalendarView) : "month";
  const today = studioToday();
  const month = parseMonth(one("m")) ?? today.slice(0, 7);
  const week = weekStart(parseDay(one("w")) ?? today);
  const f = parseFilters(sp);
  const filters = { campaign: f.campaign, platform: f.platform, pillar: f.pillar };

  const [rows, camps, settings, ch] = await Promise.all([
    contentList({ ...filters, limit: 3000 }), loadCampaigns(), marketingSettings(), choices(),
  ]);
  const canEdit = access.marketing === "edit" && !writeBlockReason();
  const items = rows.filter((r) => !HIDDEN.includes(r.status));
  const dayOf = (r: ContentRow) => (r.planned_at ? studioDayOf(r.planned_at) : null);
  const notices = reminders(items, new Date().toISOString());

  const qs = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const all = { view, m: month, w: week, ...filters, ...o };
    for (const [k, v] of Object.entries(all)) if (v) p.set(k, v);
    return `/marketing/calendar?${p.toString()}`;
  };
  const board = (r: ContentRow): BoardItem => {
    const st = statusOf(CONTENT_STATUSES, r.status);
    return {
      id: r.id, title: r.title, day: dayOf(r), time: r.planned_at ? studioTimeOf(r.planned_at) : null, status: r.status, statusLabel: st.label, tone: st.tone,
      platforms: r.variants.map((v) => platformLabel(v.platform, v.custom_platform)).join(", "), movable: canReschedule(r.status),
    };
  };
  const marks = (day: string) => [
    ...items.filter((r) => r.deadline === day).map((r) => ({ text: `Deadline: ${r.title}`, tone: day < today ? "bad" : "warn" })),
    ...camps.filter((c) => c.start_date === day).map((c) => ({ text: `${c.name} begins`, tone: "info" })),
    ...camps.filter((c) => c.end_date === day).map((c) => ({ text: `${c.name} ends`, tone: "muted" })),
  ];
  const boardItems = items.filter((r) => r.planned_at || OPEN.includes(r.status)).map(board);
  const target = settings ? `${settings.posting_target_min}–${settings.posting_target_max}` : null;

  // Navigation for the current view
  const nav = view === "week"
    ? { prev: qs({ w: addDays(week, -7) }), next: qs({ w: addDays(week, 7) }), now: qs({ w: weekStart(today) }), label: `Week of ${formatDay(week)}` }
    : view === "timeline"
      ? { prev: qs({ m: addMonths(month, -1) }), next: qs({ m: addMonths(month, 1) }), now: qs({ m: today.slice(0, 7) }), label: `${monthLabel(month)} to ${monthLabel(addMonths(month, 2))}` }
      : { prev: qs({ m: addMonths(month, -1) }), next: qs({ m: addMonths(month, 1) }), now: qs({ m: today.slice(0, 7) }), label: monthLabel(month) };

  return (
    <>
      <PageHead title="Content calendar" lead={<><Link className="link" href="/marketing">Marketing HQ</Link> · what&apos;s planned, by day and by campaign. Times are Central. Nothing is posted from here.</>}>
        {canEdit && <Link className="btn btn-inline" href="/marketing/content#new">New content</Link>}
      </PageHead>

      <nav className="tabs" aria-label="Calendar views">
        {CALENDAR_VIEWS.map((v) => <Link key={v.key} className={view === v.key ? "on" : undefined} href={qs({ view: v.key })}>{v.label}</Link>)}
      </nav>

      {notices.length > 0 && (
        <section className="panel reminders" aria-label="Reminders">
          <h2>Needs attention ({notices.length})</h2>
          <ul className="activity">
            {notices.slice(0, 8).map((n) => (
              <li key={`${n.id}${n.text}`}><span><Link className="link" href={`/marketing/content/${n.id}`}>{n.title}</Link><span className="small block">{n.text}</span></span>
                <span className={`tag tag-sm tone-${n.tone}`}>{n.tone === "bad" ? "Overdue" : "Soon"}</span></li>
            ))}
          </ul>
          {notices.length > 8 && <p className="small">And {notices.length - 8} more in the list view.</p>}
        </section>
      )}

      <section className="panel cal-toolbar">
        <div className="cal-nav">
          <Link className="btn btn-inline btn-quiet" href={nav.prev} aria-label="Previous">‹</Link>
          <strong>{nav.label}</strong>
          <Link className="btn btn-inline btn-quiet" href={nav.next} aria-label="Next">›</Link>
          <Link className="link" href={nav.now}>Today</Link>
          {view === "week" && target && <span className={`tag tag-sm tone-${weekCount(items, week) < (settings?.posting_target_min ?? 0) ? "warn" : "good"}`}>{weekCount(items, week)} planned · target {target} a week</span>}
        </div>
        <form className="inline-form" action="/marketing/calendar">
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="m" value={month} />
          <input type="hidden" name="w" value={week} />
          <label className="field"><span>Campaign</span>
            <select name="campaign" defaultValue={f.campaign}><option value="">All</option>{ch.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </label>
          <label className="field"><span>Platform</span>
            <select name="platform" defaultValue={f.platform}><option value="">All</option>{PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
          </label>
          <label className="field"><span>Pillar</span>
            <select name="pillar" defaultValue={f.pillar}><option value="">All</option>{ch.pillars.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </label>
          <button className="btn btn-inline" type="submit">Filter</button>
          {(f.campaign || f.platform || f.pillar) && <Link className="link" href={`/marketing/calendar?view=${view}&m=${month}&w=${week}`}>Clear</Link>}
        </form>
      </section>

      {view === "month" && (
        <CalendarBoard mode="month" canEdit={canEdit} items={boardItems}
          cells={monthGrid(month).flat().map((d): BoardCell => ({ day: d.day, label: String(Number(d.day.slice(8))), long: formatDay(d.day).replace(/, \d{4}$/, ""), sub: d.day === today ? "Today" : undefined, inMonth: d.inMonth, today: d.day === today, marks: marks(d.day) }))} />
      )}

      {view === "week" && (
        <CalendarBoard mode="week" canEdit={canEdit} items={boardItems}
          cells={Array.from({ length: 7 }, (_, k) => addDays(week, k)).map((day): BoardCell => ({
            day, label: formatDay(day).replace(/, \d{4}$/, ""), sub: relativeDay(day, today), inMonth: true, today: day === today, marks: marks(day),
          }))} />
      )}

      {view === "list" && <ListView items={items} month={month} today={today} notices={notices} />}

      {view === "timeline" && <Timeline items={items} camps={camps} from={`${month}-01`} to={addDays(`${addMonths(month, 3)}-01`, -1)} today={today} qs={qs} />}
    </>
  );
}

function ListView({ items, month, today, notices }: { items: ContentRow[]; month: string; today: string; notices: ReturnType<typeof reminders> }) {
  const inMonth = items.filter((r) => r.planned_at && studioDayOf(r.planned_at).startsWith(month))
    .sort((a, b) => a.planned_at!.localeCompare(b.planned_at!));
  const days = new Map<string, ContentRow[]>();
  for (const r of inMonth) { const d = studioDayOf(r.planned_at!); days.set(d, [...(days.get(d) ?? []), r]); }
  return (
    <>
      <section className="panel">
        {inMonth.length === 0 ? <div className="empty-state"><p className="small">Nothing planned in {monthLabel(month)}.</p></div> : (
          <ul className="timeline">
            {[...days.entries()].map(([day, list]) => (
              <li key={day} className={day < today ? "past" : undefined}>
                <div className="tl-day"><strong>{formatDay(day)}</strong><span className="small">{relativeDay(day, today)}</span></div>
                <div className="tl-body">
                  {list.map((r) => {
                    const st = statusOf(CONTENT_STATUSES, r.status);
                    return (
                      <span key={r.id} className="block">
                        <span className="small">{studioTimeOf(r.planned_at!)}</span> <Link href={`/marketing/content/${r.id}`}>{r.title}</Link>{" "}
                        <span className={`tag tag-sm tone-${st.tone}`}>{st.label}</span>{" "}
                        <span className="small">{r.variants.map((v) => platformLabel(v.platform, v.custom_platform)).join(", ")}</span>
                      </span>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {notices.length > 8 && (
        <section className="panel">
          <h2>All reminders</h2>
          <ul className="activity">{notices.map((n) => <li key={`${n.id}${n.text}`}><Link className="link" href={`/marketing/content/${n.id}`}>{n.title}</Link><span className="small">{n.text}</span></li>)}</ul>
        </section>
      )}
    </>
  );
}

function Timeline({ items, camps, from, to, today, qs }: {
  items: ContentRow[]; camps: Awaited<ReturnType<typeof loadCampaigns>>; from: string; to: string; today: string; qs: (o: Record<string, string | undefined>) => string;
}) {
  const months = [0, 1, 2].map((k) => addMonths(from.slice(0, 7), k));
  const rows = camps
    .map((c) => ({ c, span: barSpan(c.start_date, c.end_date, from, to), dots: items.filter((i) => i.campaign_id === c.id && i.planned_at) }))
    .filter((r) => r.span || r.dots.some((d) => dotAt(studioDayOf(d.planned_at!), from, to) !== null));
  const loose = items.filter((i) => !i.campaign_id && i.planned_at && dotAt(studioDayOf(i.planned_at), from, to) !== null);
  const todayAt = dotAt(today, from, to);
  const dot = (i: ContentRow) => {
    const at = dotAt(studioDayOf(i.planned_at!), from, to);
    if (at === null) return null;
    const st = statusOf(CONTENT_STATUSES, i.status);
    return <Link key={i.id} href={`/marketing/content/${i.id}`} className={`tl-dot tone-${st.tone}`} style={{ left: `${at}%` }} title={`${i.title} · ${formatDay(studioDayOf(i.planned_at!))} · ${st.label}`} aria-label={`${i.title}, ${formatDay(studioDayOf(i.planned_at!))}, ${st.label}`} />;
  };
  return (
    <section className="panel">
      <div className="ctl" role="table" aria-label="Campaign timeline">
        <div className="ctl-row ctl-head" role="row">
          <div className="ctl-name" role="columnheader">Campaign</div>
          <div className="ctl-track" role="columnheader">
            {months.map((m) => { const at = dotAt(`${m}-01`, from, to) ?? 0; return <span key={m} className="ctl-month" style={{ left: `${at}%` }}>{monthLabel(m).replace(/ \d{4}$/, "")}</span>; })}
          </div>
        </div>
        {rows.length === 0 && loose.length === 0 && <p className="small">No campaigns or planned content in these three months.</p>}
        {rows.map(({ c, span, dots }) => {
          const st = statusOf(CAMPAIGN_STATUSES, c.status);
          return (
            <div key={c.id} className="ctl-row" role="row">
              <div className="ctl-name" role="cell"><Link href={`/marketing/campaigns/${c.id}`}>{c.name}</Link><span className={`tag tag-sm tone-${st.tone}`}>{st.label}</span>
                <Link className="small link" href={qs({ view: "month", campaign: c.id })}>Calendar</Link></div>
              <div className="ctl-track" role="cell">
                {todayAt !== null && <span className="ctl-today" style={{ left: `${todayAt}%` }} aria-hidden />}
                {span && <span className={`ctl-bar tone-${st.tone}${span.openStart ? " open-start" : ""}${span.openEnd ? " open-end" : ""}`} style={{ left: `${span.left}%`, width: `${span.width}%` }}
                  title={`${c.start_date ? formatDay(c.start_date) : "No start date"} to ${c.end_date ? formatDay(c.end_date) : "no end date"}`} />}
                {dots.map(dot)}
              </div>
            </div>
          );
        })}
        {loose.length > 0 && (
          <div className="ctl-row" role="row">
            <div className="ctl-name" role="cell"><span>Not in a campaign</span></div>
            <div className="ctl-track" role="cell">{todayAt !== null && <span className="ctl-today" style={{ left: `${todayAt}%` }} aria-hidden />}{loose.map(dot)}</div>
          </div>
        )}
      </div>
      <p className="small">Bars show campaign dates; dots are planned content (hover or tap for the title). The gold line is today.</p>
    </section>
  );
}
