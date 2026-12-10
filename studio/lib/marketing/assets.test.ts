import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ASSET_CATEGORIES, MAX_ASSET_BYTES, MEDIA_TYPES, PROVENANCE, RELEASES, SERVICE_CATEGORIES, SOURCE_KINDS, USAGE_RIGHTS,
  assetFileType, assetStoragePath, clientLine, contentLocked, disclosure, fileProblem, filterHref, filtered, isAssetPath,
  licenseState, mediaBlockReason, parseAssetDetails, parseAssetFilters, parseAssetLink, titleFromFile,
} from "./asset-rules.ts";
import { NAV, navFor } from "../hub/nav.ts";
import { DEPARTMENT_MODULES } from "./rules.ts";

const migration = readFileSync(new URL("../../supabase/migrations/20261210090000_marketing_assets.sql", import.meta.url), "utf8");
const form = (o: Record<string, string>) => Object.entries(o);
const ID = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const base = { title: "Still 01", provenance: "portfolio", media_type: "image" };

test("vocabularies match the database", () => {
  for (const list of [MEDIA_TYPES, ASSET_CATEGORIES, PROVENANCE, SERVICE_CATEGORIES, USAGE_RIGHTS, RELEASES, SOURCE_KINDS]) {
    for (const o of list) assert.ok(migration.includes(`'${o.key}'`), o.key);
  }
  assert.deepEqual(PROVENANCE.map((p) => p.key), ["portfolio", "bts", "speculative", "ai_mockup", "third_party_reference"]);
});

test("provenance is required and never assumed", () => {
  const r = parseAssetDetails(form({ title: "x", media_type: "image" }));
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.error : "", /portfolio, BTS, speculative/);
  assert.equal(parseAssetDetails(form({ ...base, provenance: "client_work" })).ok, false);
});

test("third-party references are always internal only", () => {
  const r = parseAssetDetails(form({ ...base, provenance: "third_party_reference", usage_rights: "cleared" }));
  assert.ok(r.ok && r.value.usage_rights === "internal_only");
});

test("only portfolio and BTS work can name a client contact", () => {
  const spec = parseAssetDetails(form({ ...base, provenance: "speculative", client_contact_id: ID, client_name: "A Fashion House" }));
  assert.ok(spec.ok && spec.value.client_contact_id === null && spec.value.client_name === "A Fashion House");
  const port = parseAssetDetails(form({ ...base, client_contact_id: ID }));
  assert.ok(port.ok && port.value.client_contact_id === ID);
});

test("speculative and AI work is never described as a client project", () => {
  assert.equal(clientLine("speculative", "Brand X"), "Concept for Brand X, not commissioned");
  assert.equal(clientLine("ai_mockup", "Brand X"), "Concept for Brand X, not commissioned");
  assert.equal(clientLine("speculative", null), "Speculative concept, not commissioned");
  assert.equal(clientLine("portfolio", "Brand X"), "Client: Brand X");
  assert.equal(clientLine("bts", ""), null);
  assert.match(clientLine("third_party_reference", "Studio Y") ?? "", /not BLEUSKM work/);
  assert.match(disclosure("ai_mockup") ?? "", /AI/);
  assert.match(disclosure("speculative") ?? "", /Not a commissioned/);
  assert.equal(disclosure("portfolio"), null);
});

test("restricted use needs the restrictions written down", () => {
  assert.equal(parseAssetDetails(form({ ...base, usage_rights: "restricted" })).ok, false);
  assert.ok(parseAssetDetails(form({ ...base, usage_rights: "restricted", restrictions: "Instagram only" })).ok);
});

test("details: dates, moods, tags and lengths", () => {
  assert.equal(parseAssetDetails(form({ ...base, license_expires: "2027-02-30" })).ok, false);
  const r = parseAssetDetails(form({ ...base, moods: "Afro-Surreal, noir,  noir , #golden hour", tags: "lmlt, bts" }));
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.value.moods, ["afro-surreal", "noir", "golden hour"]);
  assert.equal(r.ok && r.value.usage_rights, "pending", "usage defaults to pending");
  assert.equal(parseAssetDetails(form({ ...base, title: "x".repeat(201) })).ok, false);
  assert.ok(parseAssetDetails(form({ ...base, title: "" }), "From the file name").ok, "a batch upload names each file");
});

test("media rules mirror the database", () => {
  const ok = { provenance: "portfolio", usage_rights: "cleared", license_expires: null, status: "active" };
  assert.equal(mediaBlockReason(ok, "2026-12-10"), null);
  assert.equal(mediaBlockReason({ ...ok, usage_rights: "restricted" }, "2026-12-10"), null);
  assert.ok(mediaBlockReason({ ...ok, usage_rights: "pending" }, "2026-12-10"));
  assert.ok(mediaBlockReason({ ...ok, provenance: "third_party_reference" }, "2026-12-10"));
  assert.ok(mediaBlockReason({ ...ok, license_expires: "2026-12-09" }, "2026-12-10"));
  assert.ok(mediaBlockReason({ ...ok, status: "archived" }, "2026-12-10"));
  assert.ok(contentLocked("approved") && contentLocked("in_review") && contentLocked("published"));
  assert.ok(!contentLocked("draft") && !contentLocked("needs_revision"));
  assert.equal(licenseState("2026-12-20", "2026-12-10"), "soon");
  assert.equal(licenseState("2027-06-01", "2026-12-10"), "ok");
  assert.equal(licenseState("2026-12-01", "2026-12-10"), "expired");
});

test("files: types, the 50 MB limit and HEIC", () => {
  assert.equal(assetFileType("Still 01.JPG")?.mime, "image/jpeg");
  assert.equal(assetFileType("bts.mov")?.media, "video");
  assert.equal(assetFileType("deck.pptx")?.media, "document");
  assert.equal(assetFileType("virus.exe"), null);
  assert.match(fileProblem("IMG_0001.HEIC", 1000) ?? "", /JPG/);
  assert.match(fileProblem("big.mp4", MAX_ASSET_BYTES + 1) ?? "", /Google Drive/);
  assert.equal(fileProblem("ok.mp4", MAX_ASSET_BYTES), null);
  assert.match(fileProblem("empty.png", 0) ?? "", /empty/);
  assert.equal(titleFromFile("final_hand_still_01.jpg"), "final hand still 01");
});

test("storage paths stay in the asset's own folder (the database's pattern)", () => {
  const p = assetStoragePath(ID, "../../Still 01 (final).jpg", 1765350000000);
  assert.equal(p, `${ID}/1765350000000-Still-01-final-.jpg`);
  assert.ok(isAssetPath(ID, p));
  assert.ok(new RegExp(migration.match(/storage_path ~ '([^']+)'/)![1]).test(p), "matches the column check");
  assert.ok(!isAssetPath(ID, `${ID}/../x.jpg`));
  assert.ok(!isAssetPath(ID, `00000000-0000-0000-0000-000000000000/1765350000000-x.jpg`));
});

test("links: Google Drive, Canva and other https links", () => {
  assert.equal(parseAssetLink("https://drive.google.com/file/d/abc/view")?.kind, "drive");
  assert.equal(parseAssetLink("https://docs.google.com/presentation/d/abc")?.kind, "drive");
  assert.equal(parseAssetLink("https://www.canva.com/design/DAF/view")?.kind, "canva");
  assert.equal(parseAssetLink("https://canva.link/abc")?.kind, "canva");
  assert.equal(parseAssetLink("https://vimeo.com/123")?.kind, "link");
  assert.equal(parseAssetLink("https://drive.google.com.evil.example/x")?.kind, "link", "a look-alike host is just a link");
  assert.equal(parseAssetLink("http://drive.google.com/x"), null);
  assert.equal(parseAssetLink("javascript:alert(1)"), null);
  assert.equal(parseAssetLink("https://localhost/x"), null);
});

test("filters come only from known values", () => {
  const f = parseAssetFilters({ provenance: "speculative", media: "bogus", production: "not-a-uuid", status: "archived", page: "3", mood: "NOIR" });
  assert.equal(f.provenance, "speculative");
  assert.equal(f.media, "");
  assert.equal(f.production, "");
  assert.equal(f.status, "archived");
  assert.equal(f.page, 3);
  assert.equal(f.mood, "noir");
  assert.ok(filtered(f));
  assert.ok(!filtered(parseAssetFilters({})));
  assert.equal(filterHref(parseAssetFilters({ provenance: "bts" }), { page: 2 }), "/marketing/assets?provenance=bts&page=2");
});

test("the menu shows the Asset Library to the owner only", () => {
  const item = NAV.flatMap((g) => g.items).find((i) => i.key === "assets");
  assert.ok(item?.ownerOnly);
  const marketingEditor = [{ production_id: null, section_key: "marketing", level: "edit" as const }];
  assert.ok(!navFor(false, marketingEditor).flatMap((g) => g.items).some((i) => i.key === "assets"));
  assert.ok(navFor(true, []).flatMap((g) => g.items).some((i) => i.key === "assets"));
  assert.ok(DEPARTMENT_MODULES.find((m) => m.key === "assets")?.ready);
});

test("the database keeps the library director-only and the bucket closed", () => {
  assert.equal((migration.match(/create policy director_only on public\.mkt_\w+ for all to authenticated\s+using \(private\.is_owner\(\)\) with check \(private\.is_owner\(\)\)/g) ?? []).length, 4);
  assert.ok(!/create policy[^;]+on storage\.objects/i.test(migration), "no storage policies");
  assert.ok(/set public = false/.test(migration));
});
