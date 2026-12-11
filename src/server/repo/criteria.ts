import { z } from "zod";
import { parseInput } from "@/server/validate";
import { createCriterionSchema, submitEvidenceSchema, type CreateCriterionInput, type SubmitEvidenceInput } from "./schemas";
import type { Criterion, Db, Evidence } from "./types";
import { unwrap } from "./util";

export async function createCriterion(db: Db, userId: string, input: CreateCriterionInput): Promise<Criterion> {
  const c = parseInput(createCriterionSchema, input);
  return unwrap(
    await db
      .from("criteria")
      .insert({
        user_id: userId,
        scope: c.scope,
        goal_id: c.scope === "goal" ? c.parentId : null,
        milestone_id: c.scope === "milestone" ? c.parentId : null,
        task_id: c.scope === "task" ? c.parentId : null,
        description: c.description,
        criterion_type: c.criterionType,
        metric_target: c.metricTarget,
        metric_unit: c.metricUnit,
        metric_comparator: c.metricComparator,
        verification_method: c.verificationMethod,
        required: c.required,
      })
      .select()
      .single(),
  );
}

export async function listCriteria(db: Db, scope: "goal" | "milestone" | "task", parentId: string): Promise<Criterion[]> {
  const col = scope === "goal" ? "goal_id" : scope === "milestone" ? "milestone_id" : "task_id";
  return unwrap(await db.from("criteria").select().eq(col, parentId).order("created_at"));
}

export async function submitEvidence(db: Db, userId: string, input: SubmitEvidenceInput): Promise<Evidence> {
  const e = parseInput(submitEvidenceSchema, input);
  const row = {
    user_id: userId,
    criterion_id: e.criterionId,
    task_id: e.taskId,
    evidence_type: e.evidenceType,
    note: e.evidenceType === "note" ? e.note : undefined,
    url: e.evidenceType === "link" ? e.url : undefined,
    url_title: e.evidenceType === "link" ? e.urlTitle : undefined,
    metric_value: e.evidenceType === "metric" ? e.metricValue : undefined,
    storage_path: e.evidenceType === "file" ? e.storagePath : undefined,
    task_artifact_id: e.evidenceType === "artifact" ? e.taskArtifactId : undefined,
  };
  return unwrap(await db.from("completion_evidence").insert(row).select().single());
}

const decision = z.object({
  criterionId: z.uuid(),
  verdict: z.enum(["verified", "rejected", "unverified"]),
  evidenceIds: z.array(z.uuid()).max(50).default([]),
  rationale: z.string().trim().max(5000).optional(),
  expectedVersion: z.number().int().min(1),
});

/** Record a human verification decision (append-only) and update the criterion. */
export async function decideVerification(db: Db, input: z.input<typeof decision>): Promise<Criterion> {
  const d = parseInput(decision, input);
  return unwrap(
    await db
      .rpc("decide_verification", {
        p_criterion_id: d.criterionId,
        p_verdict: d.verdict,
        p_evidence_ids: d.evidenceIds,
        p_rationale: d.rationale ?? "",
        p_expected_version: d.expectedVersion,
      }),
    "Criterion",
  );
}
