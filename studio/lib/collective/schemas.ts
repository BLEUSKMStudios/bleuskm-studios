// BLEUSKM Collective: the shape of every proposal. Pure code (unit-tested).
//
// The same JSON schemas go to Claude as structured output (so the reply must
// parse) and are checked again here before anything is saved. The database
// then checks the parts that matter for trust a third time: kinds, https
// sources, and a source for every historical fact.

export type JsonSchema = {
  type: "object" | "array" | "string" | "integer" | "number" | "boolean";
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: false;
  items?: JsonSchema;
  enum?: readonly string[];
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  description?: string;
};

const str = (maxLength: number, description?: string): JsonSchema => ({ type: "string", maxLength, ...(description ? { description } : {}) });
const arr = (items: JsonSchema, minItems = 0, maxItems = 20): JsonSchema => ({ type: "array", items, minItems, maxItems });
const obj = (properties: Record<string, JsonSchema>, description?: string): JsonSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
  ...(description ? { description } : {}),
});
const oneOf = (values: readonly string[], description?: string): JsonSchema => ({ type: "string", enum: values, ...(description ? { description } : {}) });

export const CLAIM_KINDS = ["historical_fact", "artistic_interpretation", "speculative_concept"] as const;
export const PLATFORMS = ["instagram", "tiktok", "echos", "newsletter"] as const;
export const FORMATS = ["post", "carousel", "reel", "story", "video", "article", "email", "other"] as const;
export const CATEGORIES = ["studio_branding", "evergreen_editorial", "community_engagement", "film_promotion", "commercial_services", "partnership", "publicity", "other"] as const;
export const CAMPAIGN_TYPES = ["studio_brand", "evergreen_editorial", "original_film", "commercial_acquisition", "partnership", "press_publicity", "community_engagement"] as const;
export const TRACKS = ["evergreen", "film", "commercial"] as const;
export const LINES = ["originals", "for_hire", "editorial", "studio"] as const;

const ledger = arr(
  obj({
    claim: str(1000, "One claim the piece makes."),
    claim_kind: oneOf(CLAIM_KINDS, "historical_fact needs a source_url from the research results. Interpretation and speculation are labelled as such."),
    source_url: str(1000, "https URL of the source for a historical fact; empty for interpretation or speculation."),
    credit: str(300, "Who made the work or said it (director, cinematographer, artist, publisher)."),
  }),
  0,
  40,
);

const variant = obj({
  platform: oneOf(PLATFORMS),
  format: oneOf(FORMATS),
  caption: str(5000),
  script: str(20000, "Reel or video script with beats and on-screen text; empty for a still post."),
  hashtags: str(2000),
  cta: str(500),
  carousel_outline: str(10000, "Slide-by-slide treatment for a carousel; empty otherwise."),
  media_notes: str(5000, "Which real BLEUSKM assets to use (by Asset Library title) or what still needs to be shot. Never generated imagery presented as real work."),
});

/** Body schemas by proposal kind (what the director reviews and accepts). */
export const BODY: Readonly<Record<string, JsonSchema>> = {
  briefing: obj({
    headline: str(300),
    waiting_on_you: arr(str(400), 0, 15),
    deadlines: arr(obj({ title: str(200), date: str(20), note: str(400) }), 0, 20),
    finished: arr(str(400), 0, 20),
    risks: arr(str(400), 0, 10),
    spend_note: str(400),
  }),
  idea: obj({
    title: str(200),
    hook: str(500),
    description: str(5000),
    category: oneOf(CATEGORIES),
    track: oneOf(TRACKS),
    platforms: arr(oneOf(PLATFORMS), 0, 4),
    formats: str(300),
    visual_direction: str(2000),
    tags: arr(str(60), 0, 10),
  }),
  campaign_concept: obj({
    name: str(200),
    campaign_type: oneOf(CAMPAIGN_TYPES),
    category: oneOf(CATEGORIES),
    objective: str(2000),
    audience: str(2000),
    concept: str(4000),
    structure: str(4000, "Phases, beats and channels."),
    rights_and_assets: str(2000, "Real footage and photography it needs, and any rights to clear."),
    ideas: arr(obj({ title: str(200), hook: str(500), description: str(3000), visual_direction: str(1500) }), 1, 6),
    ledger,
  }),
  scene_analysis: obj({
    subject: str(300, "The film, scene or body of work under study."),
    observation: str(4000, "OBSERVATION: what is on screen or on the record, precisely."),
    pattern: str(4000, "PATTERN: where the move recurs across works, artists or history."),
    recognition: str(4000, "RECOGNITION: what it means and what BLEUSKM sees in it, marked as interpretation."),
    scene_outline: arr(obj({ beat: str(300), reference: str(200, "Timecode, scene or page."), note: str(1500) }), 1, 20),
    ledger,
    credits: str(2000),
    rights_notes: str(2000, "Which stills or clips would need permission; what can be described but not shown."),
    carousel_angle: str(1000),
  }),
  artist_spotlight: obj({
    subject: str(200),
    angle: str(1000),
    sections: arr(obj({ heading: str(200), text: str(4000) }), 1, 8),
    ledger,
    credits: str(2000),
    rights_notes: str(2000),
  }),
  treatment: obj({
    logline: str(500),
    tone: str(1500),
    visual_approach: str(3000),
    structure: arr(obj({ part: str(200), text: str(3000) }), 1, 12),
    references: arr(obj({ title: str(200), credit: str(300), why: str(800) }), 0, 10),
    footage_needed: arr(str(400), 0, 20),
  }),
  director_note: obj({
    draft: str(6000, "A first draft for the director to rewrite in her own words."),
    voice_notes: str(1500),
    needs_from_director: arr(str(400), 0, 10),
  }),
  content_draft: obj({
    title: str(200),
    category: oneOf(CATEGORIES),
    idea_id: str(40, "Id of the accepted idea this builds on, or empty."),
    campaign_id: str(40, "Id of the campaign, or empty."),
    suggested_date: str(10, "YYYY-MM-DD, or empty. Only a suggestion; the draft is not scheduled."),
    assets_and_rights: str(3000),
    credits: str(2000),
    ledger,
    variants: arr(variant, 1, 4),
  }),
};

/** Kinds the Content Producer and Creative Assistant may save, with a summary. */
const proposal = (kind: string) =>
  obj({
    question: str(1000, "Leave empty. Only when the brief truly can't be done without the director's answer, ask one short question."),
    title: str(200),
    summary: str(1000, "Two sentences for the Approval Inbox."),
    body: BODY[kind],
  });

/** The structured-output schema for a playbook's final step. */
export function replySchema(kind: string): JsonSchema {
  if (kind === "idea") {
    return obj({
      question: str(1000, "Leave empty unless the director must answer first."),
      ideas: arr(obj({ summary: str(600), body: BODY.idea }), 1, 5),
    });
  }
  if (!BODY[kind]) throw new Error(`No schema for ${kind}`);
  return proposal(kind);
}

export const ROUTE_SCHEMA: JsonSchema = obj({
  question: str(1000, "Leave empty unless the request can't be routed without the director's answer."),
  tasks: arr(
    obj({
      agent: oneOf(["creative_assistant", "content_producer", "chief_of_staff"]),
      playbook: str(60),
      title: str(200),
      brief: str(4000),
      line: oneOf(LINES),
      after: { type: "integer", description: "Index of an earlier task in this list that must be accepted first, or -1." },
    }),
    0,
    5,
  ),
});

// ---------------------------------------------------------------------------
// Validation (the subset of JSON Schema used above)
// ---------------------------------------------------------------------------

export function validate(schema: JsonSchema, value: unknown, path = "$"): string[] {
  const errors: string[] = [];
  const t = schema.type;
  if (t === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return [`${path} must be an object`];
    const v = value as Record<string, unknown>;
    for (const k of schema.required ?? []) if (!(k in v)) errors.push(`${path}.${k} is missing`);
    for (const [k, child] of Object.entries(v)) {
      const s = schema.properties?.[k];
      if (!s) {
        if (schema.additionalProperties === false) errors.push(`${path}.${k} is not allowed`);
        continue;
      }
      errors.push(...validate(s, child, `${path}.${k}`));
    }
  } else if (t === "array") {
    if (!Array.isArray(value)) return [`${path} must be a list`];
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} needs at least ${schema.minItems}`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path} allows at most ${schema.maxItems}`);
    value.forEach((item, i) => schema.items && errors.push(...validate(schema.items, item, `${path}[${i}]`)));
  } else if (t === "string") {
    if (typeof value !== "string") return [`${path} must be text`];
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${path} is longer than ${schema.maxLength}`);
    if (schema.enum && !schema.enum.includes(value)) errors.push(`${path} must be one of ${schema.enum.join(", ")}`);
  } else if (t === "integer") {
    if (typeof value !== "number" || !Number.isInteger(value)) errors.push(`${path} must be a whole number`);
  } else if (t === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) errors.push(`${path} must be a number`);
  } else if (t === "boolean") {
    if (typeof value !== "boolean") errors.push(`${path} must be true or false`);
  }
  return errors;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type Ledger = { claim: string; claim_kind: string; source_url?: string; credit?: string }[];

/**
 * Tidy a validated body for saving: empty optional ids and dates are dropped
 * (so the database never parses a bad id), empty source URLs are removed from
 * interpretation and speculation, and the claims are checked against the
 * research results. Returns the cleaned body and any problems found.
 */
export function tidyBody(kind: string, body: Record<string, unknown>, evidenceUrls: readonly string[]): { body: Record<string, unknown>; problems: string[] } {
  const b: Record<string, unknown> = structuredClone(body);
  const problems: string[] = [];
  for (const k of ["idea_id", "campaign_id"]) {
    if (k in b && (typeof b[k] !== "string" || !UUID.test(b[k] as string))) delete b[k];
  }
  if ("suggested_date" in b && (typeof b.suggested_date !== "string" || !DATE.test(b.suggested_date))) delete b.suggested_date;
  if (Array.isArray(b.ledger)) {
    const l = b.ledger as Ledger;
    for (const [i, c] of l.entries()) {
      if (!c.source_url) delete c.source_url;
      if (c.claim_kind === "historical_fact") {
        if (!c.source_url) problems.push(`ledger[${i}] is a historical fact with no source`);
        else if (!evidenceUrls.includes(c.source_url)) problems.push(`ledger[${i}] cites ${c.source_url}, which is not among the research results`);
      }
      if (c.source_url && !/^https:\/\/\S+$/.test(c.source_url)) problems.push(`ledger[${i}] source must be an https link`);
    }
  }
  if (kind === "content_draft" && Array.isArray(b.variants)) {
    const seen = new Set<string>();
    for (const v of b.variants as { platform: string }[]) {
      if (seen.has(v.platform)) problems.push(`two versions for ${v.platform}`);
      seen.add(v.platform);
    }
  }
  return { body: b, problems };
}
