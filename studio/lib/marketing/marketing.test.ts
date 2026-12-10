import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ACCESS_PRESETS, BRAND_FIELDS, DEPARTMENT_MODULES, MODEL_CHOICES, parseBrand, parseMarkets, parsePillar, parseSettings,
  presetByKey, sameBrand, withPreset,
} from "./rules.ts";
import { NAV, navFor, groupForPath } from "../hub/nav.ts";
import { cellApplies } from "../hub/access.ts";
import { GRANTABLE_SECTIONS, MARKETING_SECTIONS, STUDIO_ONLY_SECTIONS, STUDIO_SECTIONS } from "../sections.ts";
import { SECTION_LABEL } from "../hub/labels.ts";
import type { Grant } from "../hub/access.ts";

const P1 = "00000000-0000-4000-8000-000000000001";

const SETTINGS = {
  posting_target_min: "2", posting_target_max: "3", idea_bank_threshold: "10", ai_monthly_cap_usd: "30",
  ai_model_routine: "claude-sonnet-5-5", ai_model_complex: "claude-opus-5-5", ai_model_utility: "claude-haiku-5-5",
  research_max_runs_per_day: "2", research_max_searches_per_run: "15", research_max_searches_per_month: "300",
  research_max_usd_per_run: "1.00", research_max_usd_per_month: "10", priority_markets: "Dallas–Fort Worth, TX\nLos Angeles, CA",
  include_nationwide_travel: "on",
};
const form = (o: Record<string, string>) => Object.entries(o);

// ---------------------------------------------------------------------------
// Sections and menu
// ---------------------------------------------------------------------------

test("sections: the three Marketing & Publicity sections are grantable; Business Development is Studio level only", () => {
  for (const s of MARKETING_SECTIONS) {
    assert.ok((GRANTABLE_SECTIONS as readonly string[]).includes(s), s);
    assert.ok((STUDIO_SECTIONS as readonly string[]).includes(s), s);
    assert.ok(SECTION_LABEL[s], `${s} has a label`);
  }
  assert.ok(STUDIO_ONLY_SECTIONS.includes("business_dev"));
  assert.equal(cellApplies(P1, "business_dev"), false, "no Business Development cell on a production row");
  assert.equal(cellApplies(null, "business_dev"), true);
  assert.equal(cellApplies(P1, "marketing"), true);
  assert.equal(cellApplies(P1, "publicity"), true);
});

test("menu: the Marketing & Publicity group sits between Distribution and Studio Operations", () => {
  const keys = NAV.map((g) => g.key);
  assert.equal(keys.indexOf("marketing"), keys.indexOf("distribution") + 1);
  assert.equal(keys.indexOf("operations"), keys.indexOf("marketing") + 1);
  assert.equal(NAV.find((g) => g.key === "marketing")!.label, "Marketing & Publicity");
});

test("menu: nobody without a grant sees the group; the owner always does", () => {
  assert.equal(navFor(false, []).some((g) => g.key === "marketing"), false);
  assert.deepEqual(navFor(true, []).find((g) => g.key === "marketing")!.items.map((i) => i.key), ["marketing-hq", "content", "calendar", "campaigns", "assets", "lab", "brand"]);
});

test("menu: Business Development or Publicity alone opens HQ, not Brand Intelligence", () => {
  for (const s of ["business_dev", "publicity"]) {
    const g = navFor(false, [{ production_id: null, section_key: s, level: "view" }]).find((x) => x.key === "marketing");
    assert.deepEqual(g?.items.map((i) => i.key), ["marketing-hq"], s);
  }
  const m = navFor(false, [{ production_id: null, section_key: "marketing", level: "view" }]).find((x) => x.key === "marketing");
  assert.deepEqual(m?.items.map((i) => i.key), ["marketing-hq", "content", "calendar", "campaigns", "lab", "brand"]);
});

test("menu: marketing pages highlight their group", () => {
  assert.equal(groupForPath("/marketing"), "marketing");
  assert.equal(groupForPath("/marketing/brand"), "marketing");
  assert.equal(groupForPath("/marketing/brand?v=2"), "marketing");
});

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

test("settings: a valid form is accepted with the routing and limits", () => {
  const r = parseSettings(form(SETTINGS));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.value.ai_monthly_cap_usd, 30);
  assert.equal(r.value.ai_model_complex, "claude-opus-5-5");
  assert.equal(r.value.research_scheduled, false, "scheduled research stays off unless ticked");
  assert.equal(r.value.include_nationwide_travel, true);
  assert.deepEqual(r.value.priority_markets, ["Dallas–Fort Worth, TX", "Los Angeles, CA"]);
});

test("settings: research can never be allowed more than the AI cap", () => {
  const r = parseSettings(form({ ...SETTINGS, research_max_usd_per_month: "31" }));
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /monthly AI cap/);
});

test("settings: per-run limits stay within the monthly limits", () => {
  assert.equal(parseSettings(form({ ...SETTINGS, research_max_usd_per_run: "11" })).ok, false);
  assert.equal(parseSettings(form({ ...SETTINGS, research_max_searches_per_run: "301" })).ok, false);
});

test("settings: only listed Claude models, whole numbers and dollar amounts", () => {
  assert.equal(parseSettings(form({ ...SETTINGS, ai_model_routine: "gpt-5" })).ok, false);
  assert.equal(parseSettings(form({ ...SETTINGS, research_max_runs_per_day: "1.5" })).ok, false);
  assert.equal(parseSettings(form({ ...SETTINGS, research_max_runs_per_day: "25" })).ok, false);
  assert.equal(parseSettings(form({ ...SETTINGS, ai_monthly_cap_usd: "thirty" })).ok, false);
  assert.equal(parseSettings(form({ ...SETTINGS, ai_monthly_cap_usd: "$25.50", research_max_usd_per_month: "5" })).ok, true);
  assert.equal(parseSettings(form({ ...SETTINGS, posting_target_min: "4" })).ok, false, "fewest above most");
  assert.ok(MODEL_CHOICES.every((m) => /^claude-[a-z0-9-]+$/.test(m.id)));
});

test("settings: markets are trimmed, de-duplicated and capped", () => {
  assert.deepEqual(parseMarkets(" Atlanta, GA \n\natlanta, ga; New York City, NY "), ["Atlanta, GA", "New York City, NY"]);
  assert.equal(parseMarkets(Array.from({ length: 30 }, (_, i) => `City ${i}`).join("\n")).length, 20);
});

// ---------------------------------------------------------------------------
// Brand Intelligence and pillars
// ---------------------------------------------------------------------------

test("brand: identity is required; empty fields are saved as blank", () => {
  assert.equal(parseBrand(form({ identity: "   " })).ok, false);
  const r = parseBrand(form({ identity: "Studio", voice: "  ", change_note: "Tweak" }));
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.value.voice, null);
    assert.equal(r.value.change_note, "Tweak");
  }
});

test("brand: limits match the database", () => {
  assert.equal(parseBrand(form({ identity: "x".repeat(5001) })).ok, false);
  assert.equal(parseBrand(form({ identity: "x", instructions: "y".repeat(10000) })).ok, true);
  assert.ok(BRAND_FIELDS.some((f) => f.name === "prohibited"));
});

test("brand: an unchanged form is recognised (no empty new version)", () => {
  const a = { identity: "Studio", voice: null };
  assert.equal(sameBrand(a, { identity: "Studio", voice: null }), true);
  assert.equal(sameBrand(a, { identity: "Studio", voice: "New" }), false);
});

test("pillars: name and color are checked", () => {
  assert.equal(parsePillar(form({ name: "" })).ok, false);
  assert.equal(parsePillar(form({ name: "X", color: "red" })).ok, false);
  const r = parsePillar(form({ name: "  ROOTS   &  REVERIES ", color: "#C46B3F", sort: "20" }));
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.value.name, "ROOTS & REVERIES");
    assert.equal(r.value.color, "#c46b3f");
    assert.equal(r.value.sort, 20);
  }
});

// ---------------------------------------------------------------------------
// Access presets
// ---------------------------------------------------------------------------

test("presets: only the three Studio-level Marketing & Publicity cells change", () => {
  const current: Grant[] = [
    { production_id: P1, section_key: "casting", level: "edit" },
    { production_id: null, section_key: "contacts", level: "view" },
    { production_id: null, section_key: "marketing", level: "view" },
    { production_id: P1, section_key: "marketing", level: "edit" },
  ];
  const next = withPreset(current, presetByKey("publicist")!);
  const key = (g: Grant) => `${g.production_id ?? "studio"}:${g.section_key}:${g.level}`;
  assert.deepEqual(next.map(key).sort(), [
    `${P1}:casting:edit`, `${P1}:marketing:edit`, "studio:contacts:view", "studio:marketing:view", "studio:publicity:edit",
  ].sort());
});

test("presets: 'No access' removes only the three Studio-level cells", () => {
  const next = withPreset([
    { production_id: null, section_key: "business_dev", level: "edit" },
    { production_id: null, section_key: "casting", level: "view" },
  ], presetByKey("none")!);
  assert.deepEqual(next, [{ production_id: null, section_key: "casting", level: "view" }]);
});

test("presets: every preset is valid and none grants anything outside the three sections", () => {
  for (const p of ACCESS_PRESETS) {
    assert.deepEqual(Object.keys(p.levels).sort(), ["business_dev", "marketing", "publicity"], p.key);
    for (const g of withPreset([], p)) {
      assert.equal(g.production_id, null);
      assert.ok((MARKETING_SECTIONS as readonly string[]).includes(g.section_key));
    }
  }
  assert.equal(presetByKey("director"), null, "there is no preset that copies the owner's approval powers");
});

test("modules: HQ lists every planned module with its PR; only built ones link", () => {
  for (const m of DEPARTMENT_MODULES) {
    assert.ok((MARKETING_SECTIONS as readonly string[]).includes(m.section), m.key);
    assert.equal(Boolean(m.href), m.ready, `${m.key}: only ready modules have a link`);
  }
});
