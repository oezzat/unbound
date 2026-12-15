import type { ApprovalPayload } from "@/server/intake/approve";
import { planningInputSchema, type PlanningInput } from "./schema";

/**
 * Build the planner's input from a goal the person approved at goal capture, plus
 * what onboarding recorded about them.
 */
export function planningInputFromApproval(opts: {
  approval: Pick<ApprovalPayload, "goal" | "approved">;
  today: string;
  timezone: string;
  weeklyAvailableMinutes: number | null;
  communicationStyle?: string | null;
}): PlanningInput {
  const { goal, approved } = opts.approval;
  const i = approved.interpretation;
  const hours = i.availableTime.hoursPerWeek ?? (opts.weeklyAvailableMinutes !== null ? opts.weeklyAvailableMinutes / 60 : null);
  return planningInputSchema.parse({
    today: opts.today,
    goal: {
      title: goal.title,
      desiredOutcome: goal.desiredOutcome,
      motivation: goal.motivation,
      targetDate: goal.targetDate,
      scale: i.scale,
      successCriteria: i.successCriteria.map((c, n) => ({
        id: `G${n + 1}`,
        description: c.description,
        type: c.type,
        metricTarget: c.metricTarget,
        metricUnit: c.metricUnit,
        metricComparator: c.metricComparator,
      })),
      regulatedAdvice: i.regulatedAdvice,
      originalIntent: approved.originalIntent,
    },
    context: {
      timezone: opts.timezone,
      hoursPerWeek: hours,
      communicationStyle: opts.communicationStyle ?? null,
      experience: i.relevantExperience.map((x) => x.text),
      effortEstimate: { lowHours: i.effortEstimate.lowHours, highHours: i.effortEstimate.highHours },
    },
    constraints: i.constraints.map((x) => x.text),
    resources: {
      existing: i.existingResources.map((x) => x.text),
      budget: i.budget.amount !== null && i.budget.currency ? { amount: i.budget.amount, currency: i.budget.currency } : null,
    },
    assumptions: approved.acceptedAssumptions.map((a) => a.statement),
    risks: i.risks.map((r) => (r.mitigation ? `${r.description} (mitigation: ${r.mitigation})` : r.description)),
    acknowledgedDeadlineRisk: approved.acknowledgedRisk,
  });
}
