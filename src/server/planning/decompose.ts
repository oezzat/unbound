import type { z, ZodError } from "zod";
import type { LLMProvider } from "@/server/ai/provider";
import { analyzePlan, type PlanAnalysis } from "./analyze";
import { findCycles, addEdge, type Edges } from "./graph";
import { normalizePlan } from "./normalize";
import { buildPlannerUserMessage, PLANNER_PROMPT_VERSION, PLANNER_SYSTEM_PROMPT } from "./prompt";
import { planOutputSchema, type Plan, type PlanningInput } from "./schema";
import { validatePlan, type PlanIssue } from "./validate";

/**
 * The goal decomposition agent: one structured model call, normalized, validated
 * deterministically, and repaired at most twice with the problems fed back. If
 * problems remain, the plan is returned flagged for the person to fix, with any
 * dependency that can't hold (a loop, a missing task) removed and reported.
 */

export const MAX_REPAIRS = 2;
const MAX_TOKENS = 32_000;

export interface PlanMeta {
  provider: string;
  model: string;
  promptVersion: string;
  attempts: number;
  usage: { inputTokens: number; outputTokens: number };
}

export type PlanResult =
  | {
      ok: true;
      /** valid: no errors. needs_review: errors remain that the person must resolve (or accept, for an infeasible deadline). */
      status: "valid" | "needs_review";
      plan: Plan;
      issues: PlanIssue[];
      analysis: PlanAnalysis;
      meta: PlanMeta;
    }
  | { ok: false; reason: "refusal" | "invalid_output" | "truncated"; message: string; issues: string[]; meta: PlanMeta };

type Message = { role: "user" | "assistant"; content: string };

export function describeZodIssues(error: ZodError): string[] {
  return error.issues.slice(0, 20).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
}

const isZodError = (e: unknown): e is ZodError =>
  typeof e === "object" && e !== null && "issues" in e && Array.isArray((e as ZodError).issues);

export function repairMessage(problems: string[], what: string): string {
  return [
    "That plan didn't pass validation. Fix these problems:",
    ...problems.map((p) => `- ${p}`),
    `Return the whole ${what} again, corrected. Keep everything that was fine as it was.`,
  ].join("\n");
}

/**
 * Shared loop for planning calls: generate, build (normalize + validate), and feed
 * problems back. `build` throws a ZodError for malformed output, or returns the
 * candidate with its remaining repairable problems.
 */
export async function generateWithRepairs<S extends z.ZodType, T>(opts: {
  provider: LLMProvider;
  system: string;
  firstMessage: string;
  schema: S;
  what: string;
  build: (output: z.infer<S>) => { value: T; problems: string[] };
  signal?: AbortSignal;
}): Promise<
  | { ok: true; value: T; problems: string[]; meta: PlanMeta }
  | { ok: false; reason: "refusal" | "invalid_output" | "truncated"; message: string; issues: string[]; meta: PlanMeta }
> {
  const meta: PlanMeta = {
    provider: opts.provider.id,
    model: opts.provider.model,
    promptVersion: PLANNER_PROMPT_VERSION,
    attempts: 0,
    usage: { inputTokens: 0, outputTokens: 0 },
  };
  const messages: Message[] = [{ role: "user", content: opts.firstMessage }];
  let best: { value: T; problems: string[] } | null = null;
  let lastIssues: string[] = [];

  for (let attempt = 0; attempt <= MAX_REPAIRS; attempt++) {
    meta.attempts = attempt + 1;
    const res = await opts.provider.generateStructured({
      system: opts.system,
      messages,
      schema: opts.schema,
      maxTokens: MAX_TOKENS,
      signal: opts.signal,
    });
    meta.model = res.model;
    meta.usage.inputTokens += res.usage.inputTokens;
    meta.usage.outputTokens += res.usage.outputTokens;
    if (res.stopReason === "refusal") {
      return { ok: false, reason: "refusal", message: "UNBOUND can't help plan this goal.", issues: [], meta };
    }
    if (res.stopReason === "max_tokens") {
      if (best) break;
      return { ok: false, reason: "truncated", message: "The plan grew too long to write in one go. Try narrowing the goal.", issues: [], meta };
    }

    const wire = opts.schema.safeParse(res.output);
    let problems: string[];
    if (!wire.success) {
      problems = res.output === null ? ["The response was not valid JSON."] : describeZodIssues(wire.error as ZodError);
    } else {
      try {
        const built = opts.build(wire.data);
        if (!best || built.problems.length <= best.problems.length) best = built;
        if (!built.problems.length) return { ok: true, value: built.value, problems: [], meta };
        problems = built.problems;
      } catch (err) {
        if (!isZodError(err)) throw err;
        problems = describeZodIssues(err);
      }
    }
    lastIssues = problems;
    messages.push({ role: "assistant", content: res.text || "(empty)" }, { role: "user", content: repairMessage(problems, opts.what) });
  }
  if (best) return { ok: true, value: best.value, problems: best.problems, meta };
  return { ok: false, reason: "invalid_output", message: "UNBOUND couldn't produce a valid plan for this goal.", issues: lastIssues, meta };
}

/**
 * Remove dependencies that cannot hold so the rest of the plan stays usable
 * (PRD FS-DEP-1): unknown or self prerequisites, and one edge of every loop.
 */
export function sanitizeDependencies(plan: Plan): { plan: Plan; removed: Array<{ from: string; to: string }> } {
  const p = structuredClone(plan);
  const keys = new Set(p.tasks.map((t) => t.key));
  const removed: Array<{ from: string; to: string }> = [];
  for (const t of p.tasks) {
    const keep = t.prerequisites.filter((k) => keys.has(k) && k !== t.key);
    for (const k of t.prerequisites) if (!keep.includes(k)) removed.push({ from: k, to: t.key });
    t.prerequisites = keep;
  }
  for (let guard = 0; guard < 100; guard++) {
    const edges: Edges = new Map();
    for (const t of p.tasks) for (const k of t.prerequisites) addEdge(edges, k, t.key);
    const cycles = findCycles(p.tasks.map((t) => t.key), edges);
    if (!cycles.length) break;
    // Drop the edge that closes the loop.
    const c = cycles[0];
    const from = c[c.length - 2];
    const to = c[c.length - 1];
    const task = p.tasks.find((t) => t.key === to)!;
    task.prerequisites = task.prerequisites.filter((k) => k !== from);
    removed.push({ from, to });
  }
  return { plan: p, removed };
}

/** Validate, and when errors remain, make dependencies safe and report what changed. */
export function finalize(plan: Plan, input: PlanningInput): { status: "valid" | "needs_review"; plan: Plan; issues: PlanIssue[]; analysis: PlanAnalysis } {
  const v = validatePlan(plan, input);
  if (!v.errors.length) return { status: "valid", plan, issues: v.issues, analysis: v.analysis };
  const { plan: safe, removed } = sanitizeDependencies(plan);
  if (!removed.length) return { status: "needs_review", plan, issues: v.issues, analysis: v.analysis };
  const after = validatePlan(safe, input);
  const notes: PlanIssue[] = removed.map((r) => ({
    code: "cycle",
    severity: "warning",
    message: `Removed the dependency ${r.from} → ${r.to} because it could not hold. Check the order of these tasks.`,
    refs: [r.from, r.to],
    repairable: false,
  }));
  return {
    status: after.errors.length ? "needs_review" : "valid",
    plan: safe,
    issues: [...after.issues, ...notes],
    analysis: after.analysis ?? analyzePlan(safe, input),
  };
}

export function issueText(i: PlanIssue): string {
  return `[${i.code}] ${i.message}`;
}

export async function decomposeGoal(provider: LLMProvider, input: PlanningInput, signal?: AbortSignal): Promise<PlanResult> {
  const result = await generateWithRepairs({
    provider,
    system: PLANNER_SYSTEM_PROMPT,
    firstMessage: buildPlannerUserMessage(input),
    schema: planOutputSchema,
    what: "plan",
    signal,
    build: (out) => {
      const plan = normalizePlan(out);
      const v = validatePlan(plan, input);
      return { value: plan, problems: v.repairable.map(issueText) };
    },
  });
  if (!result.ok) return result;
  return { ok: true, ...finalize(result.value, input), meta: result.meta };
}
