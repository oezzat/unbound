import "server-only";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireOnboardedAccount } from "@/server/auth/session";
import { SCENARIOS, type ScenarioName } from "@/server/intake/fixtures";
import { normalize, review } from "@/server/intake/review";
import type { Answer, Interpretation } from "@/server/intake/schema";
import { getIntake, readAnswers, readInterpretation, type IntakeRow } from "@/server/intake/service";
import { dayKey } from "@/lib/format";
import { isPreviewMode } from "./preview";

export interface CaptureView {
  id: string;
  goalId: string;
  status: IntakeRow["status"];
  revision: number;
  rounds: number;
  originalIntent: string;
  interpretation: Interpretation | null;
  answers: Answer[];
  error: { code: string; message: string } | null;
  timezone: string;
  today: string;
  preview: boolean;
}

const errorSchema = z.object({ code: z.string(), message: z.string() });

/** The goal-capture review: the user's words, UNBOUND's reading, open questions. */
export async function loadCapture(intakeId: string): Promise<CaptureView> {
  if (isPreviewMode()) return previewCapture(intakeId);
  if (!z.uuid().safeParse(intakeId).success) notFound();
  const { profile } = await requireOnboardedAccount();
  const db = await createSupabaseServerClient();
  let row: IntakeRow;
  try {
    row = await getIntake(db, intakeId);
  } catch {
    notFound();
  }
  if (row.status === "approved") redirect(`/goals/${row.goal_id}`);
  const err = errorSchema.safeParse(row.last_error);
  return {
    id: row.id,
    goalId: row.goal_id,
    status: row.status,
    revision: row.revision,
    rounds: row.rounds,
    originalIntent: row.original_intent,
    interpretation: readInterpretation(row),
    answers: readAnswers(row),
    error: row.status === "failed" && err.success ? err.data : null,
    timezone: profile.timezone,
    today: dayKey(new Date(), profile.timezone),
    preview: false,
  };
}

/** Preview mode: /capture/<scenario> renders a scripted interpretation. */
function previewCapture(name: string): CaptureView {
  const tz = "America/New_York";
  const today = dayKey(new Date(), tz);
  if (name === "unavailable") {
    return {
      id: name,
      goalId: "00000000-0000-4000-8000-000000000001",
      status: "failed",
      revision: 0,
      rounds: 0,
      originalIntent: "I need to launch a new software product.",
      interpretation: null,
      answers: [],
      error: { code: "not_configured", message: "UNBOUND's AI isn't switched on, so it can't read this goal yet." },
      timezone: tz,
      today,
      preview: true,
    };
  }
  if (!(name in SCENARIOS)) notFound();
  const sc = SCENARIOS[name as ScenarioName](today);
  const interpretation = review(normalize(sc.output), { today, weeklyAvailableMinutes: 600, roundsAnswered: 0, answeredFields: [] });
  return {
    id: name,
    goalId: "00000000-0000-4000-8000-000000000001",
    status: interpretation.readiness === "needs_answers" ? "needs_answers" : "ready",
    revision: 1,
    rounds: 0,
    originalIntent: sc.intent,
    interpretation,
    answers: [],
    error: null,
    timezone: tz,
    today,
    preview: true,
  };
}

/** The unfinished review for a draft goal, if any, so the goal page can link back to it. */
export async function findOpenIntake(goalId: string): Promise<string | null> {
  if (isPreviewMode()) return null;
  const db = await createSupabaseServerClient();
  const res = await db.from("goal_intakes").select("id").eq("goal_id", goalId).neq("status", "approved").maybeSingle();
  return res.data?.id ?? null;
}
