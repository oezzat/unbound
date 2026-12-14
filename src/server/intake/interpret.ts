import type { ZodError } from "zod";
import type { LLMProvider } from "@/server/ai/provider";
import { buildIntakeUserMessage, INTAKE_PROMPT_VERSION, INTAKE_SYSTEM_PROMPT, type PromptContext } from "./prompt";
import { normalize, review, type ReviewContext } from "./review";
import { interpretationOutputSchema, type Answer, type Interpretation } from "./schema";

/**
 * Interpret a goal: one structured model call, validated with Zod, repaired at most
 * twice when the output doesn't validate, then reviewed deterministically.
 */

export const MAX_REPAIRS = 2;

export interface InterpretInput {
  intent: string;
  today: string;
  timezone: string;
  weeklyAvailableMinutes: number | null;
  answers: Answer[];
  roundsAnswered: number;
}

export type InterpretResult =
  | {
      ok: true;
      interpretation: Interpretation;
      meta: InterpretMeta;
    }
  | { ok: false; reason: "refusal" | "invalid_output" | "truncated"; message: string; meta: InterpretMeta };

export interface InterpretMeta {
  provider: string;
  model: string;
  promptVersion: string;
  attempts: number;
  usage: { inputTokens: number; outputTokens: number };
  issues?: string[];
}

function describeIssues(error: ZodError): string[] {
  return error.issues.slice(0, 15).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
}

export async function interpretGoal(provider: LLMProvider, input: InterpretInput, signal?: AbortSignal): Promise<InterpretResult> {
  const promptCtx: PromptContext = { ...input };
  const reviewCtx: ReviewContext = {
    today: input.today,
    weeklyAvailableMinutes: input.weeklyAvailableMinutes,
    roundsAnswered: input.roundsAnswered,
    answeredFields: [...new Set(input.answers.map((a) => a.field))],
  };
  const messages: Array<{ role: "user" | "assistant"; content: string }> = [
    { role: "user", content: buildIntakeUserMessage(promptCtx) },
  ];
  const meta: InterpretMeta = {
    provider: provider.id,
    model: provider.model,
    promptVersion: INTAKE_PROMPT_VERSION,
    attempts: 0,
    usage: { inputTokens: 0, outputTokens: 0 },
  };

  for (let attempt = 0; attempt <= MAX_REPAIRS; attempt++) {
    meta.attempts = attempt + 1;
    const res = await provider.generateStructured({
      system: INTAKE_SYSTEM_PROMPT,
      messages,
      schema: interpretationOutputSchema,
      maxTokens: 16_000,
      signal,
    });
    meta.model = res.model;
    meta.usage.inputTokens += res.usage.inputTokens;
    meta.usage.outputTokens += res.usage.outputTokens;

    if (res.stopReason === "refusal") {
      return { ok: false, reason: "refusal", message: "UNBOUND can't help plan this goal.", meta };
    }
    if (res.stopReason === "max_tokens") {
      return { ok: false, reason: "truncated", message: "The goal was too long to read in one go. Try a shorter description.", meta };
    }

    const wire = interpretationOutputSchema.safeParse(res.output);
    let issues: string[];
    if (wire.success) {
      try {
        return { ok: true, interpretation: review(normalize(wire.data), reviewCtx), meta };
      } catch (err) {
        issues = isZodError(err) ? describeIssues(err) : ["The interpretation could not be checked."];
      }
    } else {
      issues = res.output === null ? ["The response was not valid JSON."] : describeIssues(wire.error);
    }

    meta.issues = issues;
    messages.push(
      { role: "assistant", content: res.text || "(empty)" },
      {
        role: "user",
        content: `That response didn't pass validation:\n- ${issues.join("\n- ")}\nReturn the whole interpretation again, corrected.`,
      },
    );
  }
  return { ok: false, reason: "invalid_output", message: "UNBOUND couldn't make sense of its own reading of this goal.", meta };
}

function isZodError(err: unknown): err is ZodError {
  return typeof err === "object" && err !== null && "issues" in err && Array.isArray((err as ZodError).issues);
}
