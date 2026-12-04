import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CAMPAIGN_TYPES, CATEGORIES, CONTENT_STATUSES, canMove, editWarning, editable, likePattern, movesFor, parseCampaign,
  parseContent, parseFilters, parseIdea, parsePublicUrl, parseSeries, parseTags, parseVariant, PLATFORMS,
} from "./content-rules.ts";

const form = (o: Record<string, string | string[]>) => Object.entries(o).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x] as [string, string]) : [[k, v] as [string, string]]));
const migration = readFileSync(new URL("../../supabase/migrations/20261204090000_marketing_content.sql", import.meta.url), "utf8");

test("vocabularies: the seven campaign types, eight categories and the platforms match the database", () => {
  assert.equal(CAMPAIGN_TYPES.length, 7);
  assert.equal(CATEGORIES.length, 8);
  for (const t of CAMPAIGN_TYPES) assert.ok(migration.includes(`'${t.key}'`), t.key);
  for (const c of CATEGORIES) assert.ok(migration.includes(`'${c.key}'`), c.key);
  for (const p of PLATFORMS) assert.ok(migration.includes(`'${p.key}'`), p.key);
  for (const s of CONTENT_STATUSES) assert.ok(migration.includes(`'${s.key}'`), s.key);
});

test("status moves: owner decisions only for the owner", () => {
  assert.deepEqual(movesFor("in_review", false).map((m) => m.to), ["draft", "cancelled"]);
  assert.deepEqual(movesFor("in_review", true).map((m) => m.to), ["approved", "needs_revision", "rejected", "draft", "cancelled"]);
  assert.deepEqual(movesFor("published", true).map((m) => m.to), ["archived"]);
  assert.ok(movesFor("draft", false).some((m) => m.to === "in_review"));
});

test("status moves mirror the database", () => {
  assert.equal(canMove("draft", "published"), false);
  assert.equal(canMove("draft", "approved"), false);
  assert.equal(canMove("in_review", "approved"), true);
  assert.equal(canMove("ready_to_publish", "published"), true);
  assert.equal(canMove("approved", "published"), false);
  assert.equal(canMove("rejected", "in_review"), false);
  assert.equal(canMove("archived", "draft"), true);
});

test("editing: locked when published or archived, with a warning after submission or approval", () => {
  assert.equal(editable("published"), false);
  assert.equal(editable("archived"), false);
  assert.equal(editable("approved"), true);
  assert.match(editWarning("approved")!, /clears your approval/);
  assert.match(editWarning("in_review")!, /withdraws the submission/);
  assert.equal(editWarning("draft"), null);
});

test("campaign form: type and name required, dates in order, budget in dollars", () => {
  assert.equal(parseCampaign(form({ name: "X" })).ok, false);
  assert.equal(parseCampaign(form({ type: "studio_brand", name: " " })).ok, false);
  const bad = parseCampaign(form({ type: "studio_brand", name: "X", start_date: "2027-02-01", end_date: "2027-01-01" }));
  assert.equal(bad.ok, false);
  assert.equal(parseCampaign(form({ type: "studio_brand", name: "X", start_date: "2027-02-30" })).ok, false);
  const ok = parseCampaign(form({ type: "original_film", name: "  Love   Me Like This ", budget_usd: "$1,250.50", production_id: "not-a-uuid" }));
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.value.name, "Love Me Like This");
    assert.equal(ok.value.budget_usd, 1250.5);
    assert.equal(ok.value.production_id, null);
    assert.equal(ok.value.status, "planning");
  }
  assert.equal(parseCampaign(form({ type: "studio_brand", name: "X", budget_usd: "lots" })).ok, false);
});

test("series form: platforms are limited to the known list, once each", () => {
  const r = parseSeries(form({ name: "Folklore Fridays", platforms: ["instagram", "tiktok", "instagram", "myspace"] }));
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.value.platforms, ["instagram", "tiktok"]);
});

test("idea form: keeps the director's concept as written", () => {
  const r = parseIdea(form({
    title: "THE MIND BEHIND BLEUSKM", track: "evergreen", status: "saved", platforms: ["instagram", "tiktok"],
    formats: "Instagram carousel and TikTok photo mode", visual_direction: "Black, oxblood, muted gold, archival imagery, film grain, and editorial typography.",
    tags: "Founder, #future evergreen, founder",
  }));
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.value.title, "THE MIND BEHIND BLEUSKM");
    assert.deepEqual(r.value.platforms, ["instagram", "tiktok"]);
    assert.deepEqual(r.value.tags, ["founder", "future evergreen"]);
    assert.equal(r.value.status, "saved");
  }
  assert.equal(parseIdea(form({ title: "X", track: "viral" })).ok, false);
});

test("tags: split on commas and hashes, lower-cased, deduplicated, at most 20", () => {
  assert.deepEqual(parseTags("#A, b,#a"), ["a", "b"]);
  assert.equal(parseTags(Array.from({ length: 30 }, (_, i) => `t${i}`).join(",")).length, 20);
});

test("content form: custom category needs a name; planned time is read as Central time", () => {
  assert.equal(parseContent(form({ title: "X", category: "other" })).ok, false);
  const r = parseContent(form({ title: "X", category: "other", custom_category: "Holiday", planned_at: "2027-01-15T18:30" }));
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.value.custom_category, "Holiday");
    assert.equal(r.value.planned_at, "2027-01-16T00:30:00.000Z");
  }
  const r2 = parseContent(form({ title: "X", category: "publicity", custom_category: "ignored" }));
  assert.ok(r2.ok && r2.value.custom_category === null);
  assert.equal(parseContent(form({ title: "X", planned_at: "soon" })).ok, false);
});

test("platform version form: custom platform needs a name; limits match", () => {
  assert.equal(parseVariant(form({ platform: "custom" })).ok, false);
  assert.equal(parseVariant(form({ platform: "facebook" })).ok, false);
  assert.equal(parseVariant(form({ platform: "instagram", caption: "x".repeat(5001) })).ok, false);
  const r = parseVariant(form({ platform: "instagram", format: "carousel", caption: " Hello ", custom_platform: "ignored" }));
  assert.ok(r.ok && r.value.caption === "Hello" && r.value.custom_platform === null);
});

test("published link: https only", () => {
  assert.equal(parsePublicUrl("http://instagram.com/p/1"), null);
  assert.equal(parsePublicUrl("javascript:alert(1)"), null);
  assert.equal(parsePublicUrl("https://www.instagram.com/p/abc/ "), "https://www.instagram.com/p/abc/");
});

test("filters: unknown values are ignored; search text is escaped for the database", () => {
  const f = parseFilters({ status: "bogus", category: "publicity", platform: "tiktok", campaign: "x", sort: "title", q: "50%_off" });
  assert.equal(f.status, "");
  assert.equal(f.category, "publicity");
  assert.equal(f.campaign, "");
  assert.equal(f.sort, "title");
  assert.equal(likePattern(f.q), "%50\\%\\_off%");
  assert.equal(likePattern("a,b(c)"), "%a b c %");
  assert.equal(parseFilters({ status: "open" }).status, "open");
});
