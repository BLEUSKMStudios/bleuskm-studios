import test from "node:test";
import assert from "node:assert/strict";
import {
  addMonths, barSpan, canReschedule, dotAt, monthGrid, parseDay, parseMonth, reminders, rescheduledIso, studioDayOf, studioTimeOf, weekCount, weekStart,
} from "./calendar-rules.ts";

test("days and months: only real dates are accepted", () => {
  assert.equal(parseDay("2027-02-28"), "2027-02-28");
  assert.equal(parseDay("2027-02-30"), null);
  assert.equal(parseDay("2027-2-3"), null);
  assert.equal(parseDay(undefined), null);
  assert.equal(parseMonth("2026-12"), "2026-12");
  assert.equal(parseMonth("2026-13"), null);
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2027-01", -1), "2026-12");
});

test("month grid: whole Sunday-to-Saturday weeks covering the month", () => {
  const g = monthGrid("2026-12");
  assert.ok(g.every((w) => w.length === 7));
  assert.equal(g[0][0].day, "2026-11-29");
  assert.equal(g[0][0].inMonth, false);
  assert.equal(g.at(-1)!.at(-1)!.day, "2027-01-02");
  assert.equal(g.flat().filter((d) => d.inMonth).length, 31);
  assert.equal(weekStart("2026-12-08"), "2026-12-06");
  assert.equal(weekStart("2026-12-06"), "2026-12-06");
});

test("studio days: late evening Central is still that day", () => {
  assert.equal(studioDayOf("2027-01-16T03:30:00.000Z"), "2027-01-15");
  assert.equal(studioTimeOf("2027-01-16T03:30:00.000Z"), "21:30");
});

test("rescheduling keeps the time of day, across daylight saving", () => {
  // 6:30 PM Central in January (CST, UTC-6) moved to a July day (CDT, UTC-5)
  assert.equal(rescheduledIso("2027-01-16T00:30:00.000Z", "2027-07-04"), "2027-07-04T23:30:00.000Z");
  assert.equal(rescheduledIso(null, "2027-01-15"), "2027-01-15T16:00:00.000Z");
  assert.equal(rescheduledIso(null, "2027-02-30"), null);
});

test("published, archived, cancelled and rejected content keep their date", () => {
  for (const s of ["published", "archived", "cancelled", "rejected"]) assert.equal(canReschedule(s), false, s);
  for (const s of ["idea", "draft", "in_review", "approved", "ready_to_publish", "needs_revision"]) assert.equal(canReschedule(s), true, s);
});

test("reminders: overdue first, then soon; finished work and far-off dates are quiet", () => {
  const now = "2026-12-08T18:00:00.000Z"; // noon Central
  const r = reminders([
    { id: "a", title: "Passed", status: "approved", planned_at: "2026-12-07T18:00:00.000Z", deadline: null },
    { id: "b", title: "Soon, in review", status: "in_review", planned_at: "2026-12-10T18:00:00.000Z", deadline: null },
    { id: "c", title: "Soon, approved", status: "approved", planned_at: "2026-12-09T18:00:00.000Z", deadline: null },
    { id: "d", title: "Far", status: "draft", planned_at: "2027-01-20T18:00:00.000Z", deadline: null },
    { id: "e", title: "Published", status: "published", planned_at: "2026-12-01T18:00:00.000Z", deadline: null },
    { id: "f", title: "Deadline passed", status: "draft", planned_at: null, deadline: "2026-12-07" },
    { id: "g", title: "Deadline soon", status: "draft", planned_at: null, deadline: "2026-12-10" },
    { id: "h", title: "Ready, passed", status: "ready_to_publish", planned_at: "2026-12-08T15:00:00.000Z", deadline: null },
  ], now);
  assert.deepEqual(r.map((x) => x.id), ["f", "a", "h", "g", "b"]);
  assert.match(r.find((x) => x.id === "b")!.text, /waiting for your approval/);
  assert.match(r.find((x) => x.id === "h")!.text, /mark it published/);
});

test("campaign timeline: bars are clipped to the range, dots placed by day", () => {
  const from = "2026-12-01", to = "2027-02-28"; // 90 days
  const inside = barSpan("2026-12-01", "2026-12-30", from, to)!;
  assert.equal(inside.left, 0);
  assert.ok(Math.abs(inside.width - 100 / 3) < 0.01);
  assert.equal(inside.openStart, false);
  const clipped = barSpan("2026-11-01", null, from, to)!;
  assert.equal(clipped.left, 0);
  assert.equal(clipped.width, 100);
  assert.ok(clipped.openStart && clipped.openEnd);
  assert.equal(barSpan("2027-03-01", "2027-03-05", from, to), null);
  assert.equal(barSpan(null, null, from, to), null);
  assert.equal(dotAt("2026-11-30", from, to), null);
  assert.ok(Math.abs(dotAt("2026-12-01", from, to)! - 0.5 / 90 * 100) < 0.001);
});

test("weekly count for the posting target ignores cancelled and undated content", () => {
  const items = [
    { status: "approved", planned_at: "2026-12-07T18:00:00.000Z" },
    { status: "draft", planned_at: "2026-12-13T05:00:00.000Z" }, // Sat Dec 12, 11 PM Central
    { status: "cancelled", planned_at: "2026-12-08T18:00:00.000Z" },
    { status: "draft", planned_at: null },
    { status: "published", planned_at: "2026-12-14T18:00:00.000Z" },
  ];
  assert.equal(weekCount(items, "2026-12-06"), 2);
});
