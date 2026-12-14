// BLEUSKM Collective: the one place that calls Claude (Anthropic Messages API).
//
// No server-side model fallbacks are turned on: a fallback would bill a
// different model than the one the budget reserved. A refusal ends the task
// instead, and the director sees why.
//
// ANTHROPIC_BASE_URL is honoured by the SDK, which is how the tests point it
// at the local mock (no real API calls, no spend).

import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import type { CallModel, ModelReply, ModelRequest } from "./engine.ts";
import { ModelError } from "./errors.ts";

let client: Anthropic | null = null;

function anthropic(): Anthropic {
  if (!client) {
    client = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      // One quick SDK retry for a blip; longer outages go back to the queue
      // with back-off (the task's own attempts), so a pass never outlives its lease.
      maxRetries: 1,
      timeout: 90_000,
    });
  }
  return client;
}

/** The schema as sent to the API: only the keywords structured outputs accept. */
export function apiSchema(schema: object): Record<string, unknown> {
  return transformJSONSchema(schema as Record<string, unknown>) as Record<string, unknown>;
}

/** The API's own one-line reason (e.g. "output_config.format.schema: ..."), never the request. */
function apiReason(err: InstanceType<typeof Anthropic.APIError>): string {
  const body = err.error as { error?: { type?: string; message?: string } } | undefined;
  const m = body?.error?.message;
  return (typeof m === "string" && m ? `${body?.error?.type ?? "error"}: ${m}` : err.message).slice(0, 200);
}

export const callClaude: CallModel = async (req: ModelRequest): Promise<ModelReply> => {
  try {
    const { data: msg, request_id } = await anthropic()
      .messages.create({
        model: req.model,
        max_tokens: req.maxTokens,
        // The house rules never change, so they are cached across calls.
        system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: req.prompt }],
        output_config: {
          effort: req.effort,
          // Structured outputs accept only part of JSON Schema: maxLength, maxItems
          // and minItems above 1 are rejected with HTTP 400. The SDK's own
          // transform moves them into descriptions; engine.ts still enforces
          // every limit on the reply with the full schema.
          ...(req.schema ? { format: { type: "json_schema" as const, schema: apiSchema(req.schema) } } : {}),
        },
        ...(req.webSearch
          ? { tools: [{ type: "web_search_20260318" as const, name: "web_search" as const, max_uses: req.webSearch.maxUses }] }
          : {}),
      })
      .withResponse();

    const text = msg.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    const sources: { url: string; title: string }[] = [];
    for (const b of msg.content) {
      if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
        for (const r of b.content) sources.push({ url: r.url, title: r.title });
      }
    }
    return {
      stopReason: msg.stop_reason ?? null,
      text,
      usage: {
        input_tokens: msg.usage.input_tokens,
        output_tokens: msg.usage.output_tokens,
        cache_read_input_tokens: msg.usage.cache_read_input_tokens,
        cache_creation_input_tokens: msg.usage.cache_creation_input_tokens,
        web_search_requests: msg.usage.server_tool_use?.web_search_requests ?? 0,
      },
      requestId: request_id ?? null,
      sources,
    };
  } catch (err) {
    if (err instanceof Anthropic.APIError) throw new ModelError(apiReason(err), err.status ?? null);
    throw err;
  }
};
