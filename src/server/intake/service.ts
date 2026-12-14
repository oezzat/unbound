import "server-only";
import { dayKey } from "@/lib/format";
import { intakeProvider, LLMUnavailableError, type LLMProvider } from "@/server/ai/provider";
import { AppError, fromPostgresError, NotFoundError } from "@/server/errors";
import { logger } from "@/server/logger";
import type { Db, Row } from "@/server/repo/types";
import type { Json } from "@/lib/database.types";
import { interpretGoal } from "./interpret";
import { answerSchema, interpretationSchema, type Answer, type Interpretation } from "./schema";

export type IntakeRow = Row<"goal_intakes">;

export interface IntakeAccount {
  userId: string;
  timezone: string;
  weeklyAvailableMinutes: number | null;
}

export async function getIntake(db: Db, id: string): Promise<IntakeRow> {
  const res = await db.from("goal_intakes").select().eq("id", id).maybeSingle();
  if (res.error) throw fromPostgresError(res.error);
  if (!res.data) throw NotFoundError("That goal");
  return res.data;
}

/** Parse what's stored; a row written by an older prompt version that no longer parses reads as none. */
export function readInterpretation(row: Pick<IntakeRow, "interpretation">): Interpretation | null {
  const r = interpretationSchema.safeParse(row.interpretation);
  return r.success ? r.data : null;
}

export function readAnswers(row: Pick<IntakeRow, "answers">): Answer[] {
  const r = answerSchema.array().safeParse(row.answers);
  return r.success ? r.data : [];
}

/**
 * Save the user's words as a draft goal with its intake record and conversation.
 * The words are kept verbatim on both the goal and the intake.
 */
export async function createIntake(
  db: Db,
  userId: string,
  intent: string,
  title: string,
): Promise<{ intakeId: string; goalId: string }> {
  const goal = await db
    .from("goals")
    .insert({ user_id: userId, title, description: intent, original_intent: intent, source: "manual" })
    .select("id")
    .single();
  if (goal.error) throw fromPostgresError(goal.error);
  const conv = await db
    .from("conversations")
    .insert({ user_id: userId, goal_id: goal.data.id, kind: "goal_intake", title })
    .select("id")
    .single();
  if (conv.error) throw fromPostgresError(conv.error);
  const msg = await db.from("messages").insert({ user_id: userId, conversation_id: conv.data.id, role: "user", content: intent });
  if (msg.error) throw fromPostgresError(msg.error);
  const intake = await db
    .from("goal_intakes")
    .insert({ user_id: userId, goal_id: goal.data.id, conversation_id: conv.data.id, original_intent: intent })
    .select("id")
    .single();
  if (intake.error) throw fromPostgresError(intake.error);
  return { intakeId: intake.data.id, goalId: goal.data.id };
}

/**
 * Run (or re-run) the interpretation for an intake and store the result. Provider
 * failures are recorded on the row, not thrown, so the page can offer a retry or
 * manual planning (PRD FS-GOL-3).
 */
export async function interpretIntake(
  db: Db,
  intake: IntakeRow,
  account: IntakeAccount,
  provider: LLMProvider | null = intakeProvider(),
  now: Date = new Date(),
): Promise<IntakeRow> {
  if (intake.status === "approved") throw new AppError("conflict", "This goal was already approved.");
  const log = logger.child({ intake_id: intake.id });

  const fail = async (code: string, message: string, extra: Record<string, unknown> = {}) => {
    const res = await db
      .from("goal_intakes")
      .update({ status: "failed", last_error: { code, message, at: now.toISOString() } as Json, ...extra })
      .eq("id", intake.id)
      .select()
      .single();
    if (res.error) throw fromPostgresError(res.error);
    return res.data;
  };

  if (!provider) return fail("not_configured", "UNBOUND's AI isn't switched on, so it can't read this goal yet.");

  const answers = readAnswers(intake);
  let result;
  try {
    result = await interpretGoal(provider, {
      intent: intake.original_intent,
      today: dayKey(now, account.timezone),
      timezone: account.timezone,
      weeklyAvailableMinutes: account.weeklyAvailableMinutes,
      answers,
      roundsAnswered: intake.rounds,
    });
  } catch (err) {
    if (err instanceof LLMUnavailableError) {
      log.warn({ err: err.cause ?? err, retryable: err.retryable }, "intake provider unavailable");
      return fail(err.retryable ? "unavailable" : "provider_rejected", `${err.message} Try again in a moment.`);
    }
    throw err;
  }

  const usage = {
    input_tokens: ((intake.usage as Record<string, number>)?.input_tokens ?? 0) + result.meta.usage.inputTokens,
    output_tokens: ((intake.usage as Record<string, number>)?.output_tokens ?? 0) + result.meta.usage.outputTokens,
    calls: ((intake.usage as Record<string, number>)?.calls ?? 0) + result.meta.attempts,
  };
  const runMeta = { provider: result.meta.provider, model: result.meta.model, prompt_version: result.meta.promptVersion, usage };

  if (!result.ok) {
    log.warn({ reason: result.reason, issues: result.meta.issues }, "intake interpretation failed");
    return fail(result.reason, result.message, runMeta);
  }

  const res = await db
    .from("goal_intakes")
    .update({
      status: result.interpretation.readiness === "needs_answers" ? "needs_answers" : "ready",
      revision: intake.revision + 1,
      interpretation: result.interpretation as unknown as Json,
      last_error: null,
      ...runMeta,
    })
    .eq("id", intake.id)
    .eq("revision", intake.revision)
    .select()
    .maybeSingle();
  if (res.error) throw fromPostgresError(res.error);
  if (!res.data) throw new AppError("conflict", "This goal changed while UNBOUND was reading it. Refresh to see the latest.");
  return res.data;
}

/** Record answers (or skips) to the current questions, then re-interpret with them. */
export async function answerIntake(
  db: Db,
  intake: IntakeRow,
  account: IntakeAccount,
  responses: Record<string, string | null>,
  expectedRevision: number,
  provider?: LLMProvider | null,
): Promise<IntakeRow> {
  if (intake.revision !== expectedRevision) {
    throw new AppError("conflict", "UNBOUND updated this goal since you loaded it. Refresh and try again.");
  }
  const interpretation = readInterpretation(intake);
  if (intake.status !== "needs_answers" || !interpretation?.clarifyingQuestions.length) {
    throw new AppError("validation", "There are no open questions for this goal.");
  }
  const round = intake.rounds + 1;
  const newAnswers: Answer[] = interpretation.clarifyingQuestions.map((q) => {
    const raw = responses[q.id]?.trim();
    return {
      questionId: q.id,
      field: q.field,
      question: q.question,
      answer: raw ? raw.slice(0, 1000) : null,
      assumptionIfSkipped: q.assumptionIfSkipped,
      round,
    };
  });
  const res = await db
    .from("goal_intakes")
    .update({
      answers: [...readAnswers(intake), ...newAnswers] as unknown as Json[],
      rounds: round,
      status: "interpreting",
    })
    .eq("id", intake.id)
    .eq("revision", expectedRevision)
    .select()
    .maybeSingle();
  if (res.error) throw fromPostgresError(res.error);
  if (!res.data) throw new AppError("conflict", "UNBOUND updated this goal since you loaded it. Refresh and try again.");
  return interpretIntake(db, res.data, account, provider === undefined ? intakeProvider() : provider);
}
