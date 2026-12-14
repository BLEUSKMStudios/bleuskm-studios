// BLEUSKM Collective: what each playbook does, step by step. Pure code.
//
// The database decides who may run what (agents, tools, kinds, Opus, limits).
// This file only says which reads a playbook makes, whether it researches
// first, how long its answer may be, and where its work goes next.

export type ReadTool = "studio_digest" | "brand_context" | "marketing_read" | "asset_catalog" | "reference_read" | "output_read";

export type Step = {
  /** What the playbook proposes (null for routing). */
  kind: string | null;
  /** Reads made before writing, all through the database's tool gate. */
  reads: ReadTool[];
  /** Search the web first (only for playbooks the database marks as needing evidence). */
  research: boolean;
  /** Output limit for the answer, thinking included (adaptive thinking is on by default). */
  maxTokens: number;
  effort: "low" | "medium" | "high";
  /** After the director accepts this work, hand it to the next agent. */
  handoff?: { agent: string; playbook: string; title: string };
  /** How long a proposal stays in the inbox. */
  expiresInDays?: number;
};

export const STEPS: Readonly<Record<string, Step>> = {
  cos_route: { kind: null, reads: ["marketing_read"], research: false, maxTokens: 6000, effort: "low" },
  cos_daily_briefing: { kind: "briefing", reads: ["studio_digest"], research: false, maxTokens: 2500, effort: "low", expiresInDays: 2 },
  creative_ideas: { kind: "idea", reads: ["brand_context", "marketing_read", "reference_read", "output_read"], research: false, maxTokens: 6000, effort: "medium", expiresInDays: 21 },
  creative_campaign_concept: { kind: "campaign_concept", reads: ["brand_context", "marketing_read", "asset_catalog", "reference_read", "output_read"], research: false, maxTokens: 8000, effort: "medium", expiresInDays: 21 },
  creative_archive_study: {
    kind: "scene_analysis",
    reads: ["brand_context", "reference_read", "asset_catalog", "output_read"],
    research: true,
    maxTokens: 10000,
    effort: "high",
    expiresInDays: 30,
    handoff: { agent: "content_producer", playbook: "content_archive_carousel", title: "THE ARCHIVE carousel" },
  },
  creative_artist_spotlight: { kind: "artist_spotlight", reads: ["brand_context", "reference_read", "output_read"], research: true, maxTokens: 8000, effort: "medium", expiresInDays: 30 },
  creative_treatment: { kind: "treatment", reads: ["brand_context", "marketing_read", "asset_catalog", "reference_read", "output_read"], research: false, maxTokens: 8000, effort: "medium", expiresInDays: 30 },
  creative_director_note: { kind: "director_note", reads: ["brand_context", "marketing_read", "output_read"], research: false, maxTokens: 4000, effort: "medium", expiresInDays: 30 },
  content_draft: { kind: "content_draft", reads: ["brand_context", "marketing_read", "asset_catalog", "output_read"], research: false, maxTokens: 16000, effort: "medium", expiresInDays: 21 },
  content_archive_carousel: { kind: "content_draft", reads: ["brand_context", "asset_catalog", "reference_read", "output_read"], research: false, maxTokens: 16000, effort: "medium", expiresInDays: 21 },
};

/** Playbooks the Chief of Staff may route to (the database re-checks every one). */
export const ROUTABLE: readonly { agent: string; playbook: string; use: string }[] = [
  { agent: "creative_assistant", playbook: "creative_ideas", use: "3 to 5 ideas for the Idea Bank" },
  { agent: "creative_assistant", playbook: "creative_campaign_concept", use: "a campaign concept for BLEUSKM Originals (a film) or BLEUSKM For Hire (commercial services)" },
  { agent: "creative_assistant", playbook: "creative_archive_study", use: "a THE ARCHIVE study (scene analysis with a source ledger); needs web research" },
  { agent: "creative_assistant", playbook: "creative_artist_spotlight", use: "a researched artist or filmmaker spotlight" },
  { agent: "creative_assistant", playbook: "creative_treatment", use: "a treatment for a film, music video or commercial" },
  { agent: "creative_assistant", playbook: "creative_director_note", use: "a director-note draft for the director to rewrite" },
  { agent: "content_producer", playbook: "content_draft", use: "a platform-ready Content draft (carousel treatment, Reel script, captions)" },
  { agent: "content_producer", playbook: "content_archive_carousel", use: "a carousel from an accepted THE ARCHIVE study" },
  { agent: "chief_of_staff", playbook: "cos_daily_briefing", use: "a status briefing" },
];

/** Rough worst case per playbook, used for a plan's cost estimate (routine model). */
export function planEstimate(playbooks: readonly string[], perCall: (step: Step) => number): number {
  return playbooks.reduce((sum, key) => {
    const s = STEPS[key];
    if (!s) return sum;
    return sum + perCall(s) * (s.research ? 2 : 1);
  }, 0);
}
