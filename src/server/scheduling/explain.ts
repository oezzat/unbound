import { z } from "zod";
import type { LLMProvider } from "@/server/ai/provider";
import type { ScheduleDiff } from "./recalculate";
import { localDate, parseInstant } from "./time";
import type { Alternative, GoalPlan, ScheduleResult, SchedulingInput } from "./types";

/**
 * Explaining a schedule in words. The numbers come only from the engine: this module
 * turns a result into a small set of facts, and the model may only rephrase them.
 * Output is checked: every task it cites must be in the facts, and every number in
 * its text must appear in the facts. Anything else falls back to a deterministic
 * explanation, so the person always gets an accurate one.
 */

export const EXPLAINER_PROMPT_VERSION = "schedule-explainer@1";

export interface ExplanationFacts {
  today: string;
  goal: { title: string; deadline: string | null; deadlineDay: string | null; status: GoalPlan["status"]; projectedFinishDay: string | null; remainingHours: number; shortfallHours: number };
  criticalPath: { ref: string; title: string; finishDay: string | null; slackHours: number | null }[];
  threats: { ref: string; title: string; reason: string; slackHours: number | null }[];
  alternatives: { option: string; detail: string }[];
  changes: { ref: string; title: string; detail: string }[];
}

export interface Explanation {
  headline: string;
  points: string[];
  source: "ai" | "deterministic";
  promptVersion: string;
}

const hours = (m: number | null) => (m === null ? null : Math.round((m / 60) * 10) / 10);
const day = (instant: string | null, tz: string) => {
  if (!instant) return null;
  const d = localDate(parseInstant(instant) - 1, tz);
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
};
const dateLabel = (d: string | null) =>
  d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : null;

const REASONS: Record<string, string> = {
  late: "finishes after the latest date that still meets the deadline",
  overdue: "is past its due date",
  low_slack: "is on the critical path with little room to slip",
  unschedulable: "doesn't fit in the available time",
  locked_deadline_missed: "can't meet its locked due date",
};

function describeAlternative(a: Alternative, titles: Map<string, string>): { option: string; detail: string } | null {
  switch (a.kind) {
    case "increase_time":
      return { option: "increase_time", detail: `Add ${hours(a.extraMinutesPerWeek)} hours a week of available time.` };
    case "reduce_scope":
      return { option: "reduce_scope", detail: `Drop ${a.dropTaskIds.map((id) => `"${titles.get(id) ?? id}"`).join(", ")}, saving ${hours(a.savedMinutes)} hours.` };
    case "extend_deadline":
      return { option: "extend_deadline", detail: `Move the deadline to ${dateLabel(a.newDeadline)} (${a.extraDays} days later).` };
    case "increase_time_unavailable":
      return null;
  }
}

export function buildExplanationFacts(result: ScheduleResult, input: SchedulingInput, goalId: string, diff?: ScheduleDiff): ExplanationFacts {
  const tz = input.timezone;
  const g = result.goals.find((x) => x.goalId === goalId);
  const goal = input.goals.find((x) => x.id === goalId);
  if (!g || !goal) throw new RangeError(`Unknown goal ${goalId}`);
  const titles = new Map(input.tasks.map((t) => [t.id, t.title]));
  const refs = new Map<string, string>();
  const ref = (id: string) => {
    if (!refs.has(id)) refs.set(id, `T${refs.size + 1}`);
    return refs.get(id)!;
  };
  return {
    today: dateLabel(localDate(parseInstant(input.now), tz))!,
    goal: {
      title: goal.title,
      deadline: goal.deadline,
      deadlineDay: dateLabel(goal.deadline),
      status: g.status,
      projectedFinishDay: day(g.projectedFinish, tz),
      remainingHours: hours(g.remainingMinutes)!,
      shortfallHours: hours(g.shortfallMinutes)!,
    },
    criticalPath: g.criticalPath.map((id) => ({
      ref: ref(id),
      title: titles.get(id) ?? id,
      finishDay: day(result.tasks[id]?.plannedFinish ?? null, tz),
      slackHours: hours(result.tasks[id]?.slackMinutes ?? null),
    })),
    threats: g.threats.slice(0, 6).map((t) => ({ ref: ref(t.taskId), title: titles.get(t.taskId) ?? t.taskId, reason: REASONS[t.reason], slackHours: hours(t.slackMinutes) })),
    alternatives: g.alternatives.map((a) => describeAlternative(a, titles)).filter((x): x is { option: string; detail: string } => !!x),
    changes: (diff?.moved ?? [])
      .filter((m) => input.tasks.find((t) => t.id === m.taskId)?.goalId === goalId && m.deltaMinutes !== null && Math.abs(m.deltaMinutes) >= 60)
      .slice(0, 6)
      .map((m) => ({
        ref: ref(m.taskId),
        title: titles.get(m.taskId) ?? m.taskId,
        detail: `now finishes ${day(m.to, tz)} instead of ${day(m.from, tz)}`,
      })),
  };
}

/** Always-available explanation built from the facts alone. */
export function deterministicExplanation(f: ExplanationFacts): Explanation {
  const g = f.goal;
  let headline: string;
  switch (g.status) {
    case "done":
      headline = `"${g.title}" has no work left to schedule.`;
      break;
    case "no_deadline":
      headline = g.projectedFinishDay ? `"${g.title}" has no deadline; at your current pace it finishes ${g.projectedFinishDay}.` : `"${g.title}" has no deadline.`;
      break;
    case "on_track":
      headline = `"${g.title}" is on track: the plan finishes ${g.projectedFinishDay}, before the ${g.deadlineDay} deadline.`;
      break;
    case "at_risk":
      headline = `"${g.title}" is at risk: the plan finishes ${g.projectedFinishDay}, inside the safety buffer before ${g.deadlineDay}.`;
      break;
    case "infeasible":
      headline = g.projectedFinishDay
        ? `"${g.title}" won't make its ${g.deadlineDay} deadline: the plan finishes ${g.projectedFinishDay}, about ${g.shortfallHours} working hours late.`
        : `"${g.title}" won't make its ${g.deadlineDay} deadline: about ${g.shortfallHours} hours of work don't fit in your available time.`;
      break;
  }
  const points: string[] = [];
  if (f.criticalPath.length) points.push(`The finish date is set by: ${f.criticalPath.map((c) => `"${c.title}"`).join(" → ")}.`);
  for (const t of f.threats.slice(0, 3)) points.push(`"${t.title}" ${t.reason}.`);
  for (const c of f.changes.slice(0, 3)) points.push(`"${c.title}" ${c.detail}.`);
  if (f.alternatives.length) points.push(`Options: ${f.alternatives.map((a) => a.detail).join(" Or: ")} Your deadline stays as it is unless you choose to change it.`);
  return { headline, points, source: "deterministic", promptVersion: EXPLAINER_PROMPT_VERSION };
}

export const explanationWireSchema = z.object({
  headline: z.string().describe("One sentence: is the goal on track, and why."),
  points: z.array(z.string()).describe("Up to 4 short sentences. Cite tasks by their ref in brackets, e.g. [T2]."),
  taskRefs: z.array(z.string()).describe("Every task ref used in the text."),
});

export const EXPLAINER_SYSTEM_PROMPT = [
  "You explain a schedule that a deterministic engine already calculated. You never calculate, change, or suggest dates, durations or deadlines of your own.",
  "Use only the facts given. Every number and date you write must appear in the facts, written the same way.",
  "Never suggest changing the goal's deadline except by naming an option listed under alternatives, and say the person decides.",
  "Plain, warm, short sentences. No jargon such as 'critical path' or 'slack'; say 'the chain of tasks that sets the finish date' and 'room to slip'.",
].join("\n");

const NUMBER = /\d+(?:[.,]\d+)?/g;

/** Checks the model's text against the facts. Returns the problems found. */
export function checkExplanation(out: z.infer<typeof explanationWireSchema>, facts: ExplanationFacts): string[] {
  const problems: string[] = [];
  const known = new Set([...facts.criticalPath, ...facts.threats, ...facts.changes].map((x) => x.ref));
  const text = [out.headline, ...out.points].join(" ");
  for (const r of [...out.taskRefs, ...(text.match(/\bT\d+\b/g) ?? [])]) if (!known.has(r)) problems.push(`Unknown task ref ${r}.`);
  const allowed = new Set(JSON.stringify(facts).match(NUMBER) ?? []);
  for (const n of text.replace(/\bT\d+\b/g, "").match(NUMBER) ?? []) if (!allowed.has(n)) problems.push(`Number ${n} is not in the facts.`);
  if (out.points.length > 4) problems.push("Too many points.");
  if (out.headline.length > 300 || out.points.some((p) => p.length > 400)) problems.push("Too long.");
  return problems;
}

/**
 * Explain with AI when a provider is available; otherwise, or when the model's text
 * doesn't check out, use the deterministic explanation.
 */
export async function explainSchedule(provider: LLMProvider | null, facts: ExplanationFacts, opts: { style?: string; signal?: AbortSignal } = {}): Promise<Explanation> {
  const fallback = deterministicExplanation(facts);
  if (!provider) return fallback;
  try {
    const res = await provider.generateStructured({
      system: EXPLAINER_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            `Communication style: ${opts.style ?? "concise"}.`,
            "<facts>",
            JSON.stringify(facts, null, 2),
            "</facts>",
            "Explain where this goal stands, what sets its finish date, what threatens it, and (if any) the options.",
          ].join("\n"),
        },
      ],
      schema: explanationWireSchema,
      maxTokens: 2_000,
      signal: opts.signal,
    });
    if (res.stopReason !== "end") return fallback;
    const parsed = explanationWireSchema.safeParse(res.output);
    if (!parsed.success || checkExplanation(parsed.data, facts).length) return fallback;
    // Replace refs with titles for display.
    const titles = new Map([...facts.criticalPath, ...facts.threats, ...facts.changes].map((x) => [x.ref, x.title]));
    const show = (s: string) => s.replace(/\[?\b(T\d+)\b\]?/g, (_, r: string) => `"${titles.get(r) ?? r}"`);
    return { headline: show(parsed.data.headline), points: parsed.data.points.map(show), source: "ai", promptVersion: EXPLAINER_PROMPT_VERSION };
  } catch {
    return fallback;
  }
}
