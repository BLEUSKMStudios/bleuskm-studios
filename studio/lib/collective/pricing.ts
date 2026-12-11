// BLEUSKM Collective: model prices and cost arithmetic. Pure code (unit-tested).
//
// List prices in USD per million tokens, checked Dec 11, 2026 against
// Anthropic's pricing page. Web search is $10 per 1,000 searches. Cache writes
// (5-minute) cost 1.25x the input price.

export type Tier = "utility" | "routine" | "complex";
export type Models = Record<Tier, string>;

export type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };

export const PRICES: Readonly<Record<string, Price>> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};

export const SEARCH_USD = 0.01;

export type Usage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  web_search_requests?: number | null;
};

/** The price for a model, or null for a model this build doesn't know (it is then refused). */
export function priceOf(model: string): Price | null {
  return PRICES[model] ?? null;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** What a finished call cost, from the usage the API reported. */
export function costOf(model: string, u: Usage): number {
  const p = priceOf(model);
  if (!p) throw new Error(`No price for ${model}`);
  const m = 1_000_000;
  return round6(
    (Math.max(0, u.input_tokens) * p.input) / m +
      (Math.max(0, u.output_tokens) * p.output) / m +
      (Math.max(0, u.cache_read_input_tokens ?? 0) * p.cacheRead) / m +
      (Math.max(0, u.cache_creation_input_tokens ?? 0) * p.cacheWrite) / m +
      Math.max(0, u.web_search_requests ?? 0) * SEARCH_USD,
  );
}

/** A rough token count for text (about 3.5 characters a token, rounded up). */
export function tokensFor(text: string): number {
  return Math.ceil(text.length / 3.5);
}

/**
 * The worst case for one call, reserved before it is made: every prompt token
 * at the full input price (no cache discount), the whole max_tokens of output,
 * every allowed search, and, when searching, room for the search results that
 * come back as input (about 3,000 tokens each).
 */
export function worstCase(model: string, promptText: string, maxTokens: number, searches = 0): number {
  const p = priceOf(model);
  if (!p) throw new Error(`No price for ${model}`);
  const input = tokensFor(promptText) + searches * 3000;
  return round6((input * p.input + maxTokens * p.output) / 1_000_000 + searches * SEARCH_USD);
}

/** The model for a tier. Opus only when both the request and the playbook allow it. */
export function modelFor(models: Models, tier: Tier, opusAllowed: boolean): string {
  if (opusAllowed) return models.complex;
  return tier === "complex" ? models.routine : models[tier];
}

export const usd = (n: number) => (n < 0.01 && n > 0 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
