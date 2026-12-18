import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { serverEnv } from "@/server/env";

/**
 * The LLM abstraction from docs/AGENT_DESIGN.md §3, reduced to what goal capture
 * needs: one structured call. Agent code depends on this interface, never on a vendor
 * SDK, so tests run against a scripted provider with no network.
 */
export interface StructuredRequest<S extends z.ZodType> {
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  /** Wire schema sent as the structured-output format. Callers still re-validate. */
  schema: S;
  maxTokens: number;
  signal?: AbortSignal;
}

export interface StructuredResponse {
  /** Parsed JSON, not yet validated by the caller's own schema. */
  output: unknown;
  /** The raw text, kept so a repair turn can show the model what it sent. */
  text: string;
  stopReason: "end" | "max_tokens" | "refusal" | "other";
  usage: { inputTokens: number; outputTokens: number };
  model: string;
}

export interface LLMProvider {
  id: string;
  model: string;
  generateStructured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResponse>;
}

export class LLMUnavailableError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "LLMUnavailableError";
  }
}

/** Anthropic adapter: structured outputs, adaptive thinking, server-side refusal fallback. */
export class AnthropicProvider implements LLMProvider {
  readonly id = "anthropic";
  constructor(
    private readonly client: Anthropic,
    readonly model: string,
    private readonly effort: "low" | "medium" | "high" | "xhigh" | "max",
  ) {}

  async generateStructured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResponse> {
    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await this.client.beta.messages.create(
        {
          model: this.model,
          max_tokens: req.maxTokens,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          thinking: { type: "adaptive" },
          output_config: { effort: this.effort, format: betaZodOutputFormat(req.schema) },
          system: req.system,
          messages: req.messages,
        },
        { signal: req.signal },
      );
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError) throw new LLMUnavailableError("The AI service is busy.", true, err);
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
        throw new LLMUnavailableError("The AI service rejected UNBOUND's credentials.", false, err);
      }
      if (err instanceof Anthropic.BadRequestError) throw new LLMUnavailableError("The AI request was invalid.", false, err);
      if (err instanceof Anthropic.APIError) throw new LLMUnavailableError("The AI service had a problem.", true, err);
      throw new LLMUnavailableError("Couldn't reach the AI service.", true, err);
    }

    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    let output: unknown = null;
    try {
      output = text ? JSON.parse(text) : null;
    } catch {
      output = null;
    }
    const stop = message.stop_reason;
    return {
      output,
      text,
      stopReason: stop === "end_turn" ? "end" : stop === "max_tokens" ? "max_tokens" : stop === "refusal" ? "refusal" : "other",
      usage: { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens },
      model: message.model,
    };
  }
}

/**
 * Development/test stand-in: answers with the scripted scenario whose intent best
 * matches the user's words, so the whole flow can be clicked through without a key.
 */
export class FixtureProvider implements LLMProvider {
  readonly id = "fixture";
  readonly model = "fixture";
  async generateStructured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResponse> {
    const { SCENARIOS } = await import("@/server/intake/fixtures");
    const first = req.messages[0]?.content ?? "";
    const today = /Today's date: (\d{4}-\d{2}-\d{2})/.exec(first)?.[1] ?? new Date().toISOString().slice(0, 10);
    const goal = (/<goal>\n([\s\S]*?)\n<\/goal>/.exec(first)?.[1] ?? "").toLowerCase();
    const words = new Set(goal.match(/[a-z]+/g) ?? []);
    let best = SCENARIOS.simple(today);
    let score = 0;
    for (const make of Object.values(SCENARIOS)) {
      const sc = make(today);
      const s = (sc.intent.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length > 3 && words.has(w)).length;
      if (s > score) [best, score] = [sc, s];
    }
    const output = best.output;
    return { output, text: JSON.stringify(output), stopReason: "end", usage: { inputTokens: 0, outputTokens: 0 }, model: this.model };
  }
}

/** The configured provider, or null when no API key is set. */
export function intakeProvider(): LLMProvider | null {
  const env = serverEnv();
  if (env.AI_INTAKE_PROVIDER === "fixture" && env.APP_ENV !== "production" && env.APP_ENV !== "preview") return new FixtureProvider();
  if (!env.ANTHROPIC_API_KEY) return null;
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 120_000, maxRetries: 2 });
  return new AnthropicProvider(client, env.AI_INTAKE_MODEL, env.AI_INTAKE_EFFORT);
}

/** The planner's provider, or null when no API key is set. */
export function plannerProvider(): LLMProvider | null {
  const env = serverEnv();
  if (!env.ANTHROPIC_API_KEY) return null;
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 300_000, maxRetries: 2 });
  return new AnthropicProvider(client, env.AI_PLANNER_MODEL, env.AI_PLANNER_EFFORT);
}

/**
 * The provider that words schedule explanations, or null when no API key is set (the
 * deterministic explanation is used then). It only rephrases engine facts, so it
 * runs at low effort on the intake model.
 */
export function explainerProvider(): LLMProvider | null {
  const env = serverEnv();
  if (!env.ANTHROPIC_API_KEY) return null;
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 2 });
  return new AnthropicProvider(client, env.AI_INTAKE_MODEL, "low");
}
