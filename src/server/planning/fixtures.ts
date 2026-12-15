import { addDays } from "@/server/intake/review";
import type { MilestoneOutput, MilestoneRegenerationOutput, PlanOutput, PlanningInputDraft, TaskOutput } from "./schema";

/**
 * Scripted planner inputs and outputs. Unit tests replay them through the real
 * normalization, validation and analysis, and they double as reference plans for the
 * eval rubric. Dates are relative to `today` so they don't age.
 */

export function task(over: Partial<TaskOutput> & Pick<TaskOutput, "key" | "milestoneKey" | "title">): TaskOutput {
  return {
    parentKey: null,
    purpose: "Moves the goal forward.",
    expectedOutcome: "The work is finished.",
    definitionOfDone: "A named artifact exists and is linked to the task.",
    kind: "action",
    executionOwner: "human",
    ownerRationale: "Needs the person.",
    aiContribution: null,
    effort: { humanMinutes: 30, aiMinutes: 0, waitDays: 0, confidence: "medium" },
    repeat: null,
    requiredResources: [],
    research: null,
    prerequisites: [],
    externalPrerequisites: [],
    verification: { method: "self_attest", evidence: "Marked done." },
    blockers: [],
    delivers: [],
    reducesUncertainty: false,
    flags: [],
    priority: 3,
    energy: "medium",
    dueDate: null,
    ...over,
  };
}

export function milestone(over: Partial<MilestoneOutput> & Pick<MilestoneOutput, "key" | "title" | "targetDate">): MilestoneOutput {
  return {
    purpose: "A checkpoint on the way to the goal.",
    detail: "detailed",
    supportsCriteria: ["G1"],
    completionCriteria: [
      { key: `${over.key}-C1`, description: "The milestone's outcome is observable.", type: "boolean", metricTarget: null, metricUnit: null, metricComparator: null, verificationMethod: "self_attest" },
    ],
    outline: null,
    ...over,
  };
}

// ---------------------------------------------------------------------------
// Run a first 10K (the vertical-slice demo goal from docs/ROADMAP.md)
// ---------------------------------------------------------------------------
export function tenKInput(today: string): PlanningInputDraft {
  return {
    today,
    goal: {
      title: "Run my first 10K",
      desiredOutcome: "Run 10 km without stopping",
      motivation: "Prove to myself I can stick with training",
      targetDate: addDays(today, 76),
      scale: "project",
      successCriteria: [{ id: "G1", description: "Run 10 km in a single run", type: "metric", metricTarget: 10, metricUnit: "km", metricComparator: "gte" }],
    },
    context: { timezone: "Europe/London", hoursPerWeek: 4, experience: ["Can run 2 km slowly"] },
    constraints: ["Can run three times a week, weekday evenings and Sunday"],
    resources: { existing: ["Old trainers", "Phone with a running app"], budget: { amount: 150, currency: "GBP" } },
  };
}

export function tenKPlan(today: string): PlanOutput {
  const d = (n: number) => addDays(today, n);
  return {
    summary: "Settle on a beginner plan and a baseline first, build to 5 km over four weeks, then plan the 10 km block once the 5 km test shows how training is going.",
    assumptions: ["Three runs a week fit around work."],
    milestones: [
      milestone({
        key: "M1",
        title: "Ready to train safely",
        targetDate: d(14),
        purpose: "Start training with the right plan and kit so early weeks aren't wasted or injurious.",
        completionCriteria: [
          { key: "M1-C1", description: "A week-by-week schedule is in the calendar", type: "artifact", metricTarget: null, metricUnit: null, metricComparator: null, verificationMethod: "evidence" },
          { key: "M1-C2", description: "Baseline 20-minute run distance recorded", type: "metric", metricTarget: 1, metricUnit: "km", metricComparator: "gte", verificationMethod: "metric" },
        ],
      }),
      milestone({
        key: "M2",
        title: "Running 5 km continuously",
        targetDate: d(45),
        purpose: "Halfway proof that the plan works before committing to the longer block.",
        completionCriteria: [
          { key: "M2-C1", description: "5 km run without walking", type: "metric", metricTarget: 5, metricUnit: "km", metricComparator: "gte", verificationMethod: "metric" },
        ],
      }),
      milestone({
        key: "M3",
        title: "10 km completed",
        targetDate: d(76),
        detail: "outline",
        purpose: "The goal itself.",
        completionCriteria: [
          { key: "M3-C1", description: "10 km run in one go", type: "metric", metricTarget: 10, metricUnit: "km", metricComparator: "gte", verificationMethod: "metric" },
        ],
        outline: {
          estimatedHoursLow: 14,
          estimatedHoursHigh: 18,
          scope: "Four more weeks of three runs a week with a long run growing to 9 km, a taper week, and the 10 km run.",
          openQuestions: ["How did the 5 km test feel?", "Is an organised 10K event available near the target date?"],
          expandWhen: "After the 5 km test in milestone M2.",
        },
      }),
    ],
    tasks: [
      task({
        key: "T1",
        milestoneKey: "M1",
        title: "Find a beginner 8-week 10K plan for three runs a week",
        kind: "research",
        executionOwner: "ai",
        ownerRationale: "Comparing published plans is research the agent can do.",
        aiContribution: "A cited comparison of three beginner plans and a recommendation.",
        purpose: "Pick a proven progression instead of guessing weekly distances.",
        expectedOutcome: "One recommended plan with its weekly sessions.",
        definitionOfDone: "Report compares at least 3 plans with sources and recommends one that uses 3 runs a week.",
        effort: { humanMinutes: 20, aiMinutes: 10, waitDays: 0, confidence: "high" },
        research: { question: "Which beginner 10K plans use three runs a week over about 8 weeks?", outputSpec: "Table of plans: weeks, runs per week, longest run, source.", depth: "standard" },
        verification: { method: "ai_assisted", evidence: "The research report." },
        reducesUncertainty: true,
        priority: 1,
        dueDate: d(3),
      }),
      task({
        key: "T2",
        milestoneKey: "M1",
        title: "Get fitted for running shoes at a running shop",
        purpose: "Old trainers raise injury risk once distance grows.",
        expectedOutcome: "A pair of running shoes that fit.",
        definitionOfDone: "New running shoes bought, receipt photo attached, cost within £120.",
        effort: { humanMinutes: 60, aiMinutes: 0, waitDays: 0, confidence: "medium" },
        requiredResources: [
          { name: "Up to £120", type: "money", status: "have", acquiredBy: null, costAmount: 120 },
          { name: "Running shop", type: "place", status: "external", acquiredBy: null, costAmount: null },
        ],
        verification: { method: "evidence", evidence: "Receipt photo." },
        priority: 2,
        dueDate: d(7),
      }),
      task({
        key: "T3",
        milestoneKey: "M1",
        title: "Run a 20-minute baseline and record the distance",
        purpose: "Know the real starting point so the plan can be adjusted.",
        expectedOutcome: "Baseline distance and how it felt.",
        definitionOfDone: "Distance covered in 20 minutes is logged from the running app.",
        effort: { humanMinutes: 30, aiMinutes: 0, waitDays: 0, confidence: "high" },
        requiredResources: [{ name: "Running shoes", type: "tool", status: "acquire_in_plan", acquiredBy: "T2", costAmount: null }],
        prerequisites: ["T2"],
        verification: { method: "metric", evidence: "Screenshot of the run." },
        delivers: ["M1-C2"],
        reducesUncertainty: true,
        priority: 1,
        dueDate: d(9),
      }),
      task({
        key: "T4",
        milestoneKey: "M1",
        title: "Fit the chosen plan to my week and add it to my calendar",
        kind: "draft",
        executionOwner: "collaborative",
        ownerRationale: "The agent drafts the schedule; only the person can commit the times.",
        aiContribution: "A dated week-by-week schedule adjusted to the baseline.",
        purpose: "Turn the plan into specific runs on specific days.",
        expectedOutcome: "Eight weeks of runs on the calendar.",
        definitionOfDone: "Calendar shows 3 runs a week for 8 weeks with distances; screenshot attached.",
        effort: { humanMinutes: 30, aiMinutes: 5, waitDays: 0, confidence: "high" },
        prerequisites: ["T1", "T3"],
        verification: { method: "evidence", evidence: "Calendar screenshot." },
        delivers: ["M1-C1"],
        priority: 2,
        dueDate: d(12),
      }),
      task({
        key: "T5",
        milestoneKey: "M2",
        title: "Do the weeks 1–4 training runs",
        purpose: "Build the aerobic base for 5 km.",
        expectedOutcome: "Twelve runs logged.",
        definitionOfDone: "12 runs logged in the app, at least 3 in each of 4 weeks.",
        effort: { humanMinutes: 40, aiMinutes: 0, waitDays: 0, confidence: "medium" },
        repeat: { count: 12, perWeek: 3 },
        prerequisites: ["T4"],
        verification: { method: "evidence", evidence: "Running app history." },
        blockers: [{ description: "Shin or knee pain from ramping up", likelihood: "medium", mitigation: "Repeat a week instead of skipping ahead." }],
        priority: 2,
        energy: "high",
        dueDate: d(42),
      }),
      task({
        key: "T6",
        milestoneKey: "M2",
        title: "Run a 5 km test without walking",
        purpose: "Check progress before planning the 10 km block.",
        expectedOutcome: "A 5 km run recorded.",
        definitionOfDone: "Running app shows a continuous run of at least 5.0 km.",
        effort: { humanMinutes: 45, aiMinutes: 0, waitDays: 0, confidence: "medium" },
        prerequisites: ["T5"],
        verification: { method: "metric", evidence: "Screenshot of the run." },
        delivers: ["M2-C1"],
        reducesUncertainty: true,
        flags: ["decision_point"],
        priority: 1,
        energy: "high",
        dueDate: d(45),
      }),
    ],
  };
}

/** Regenerating M1 of the 10K plan: swap the shop fitting for an online order, keep the rest. */
export function tenKRegenerateM1(today: string): MilestoneRegenerationOutput {
  const base = tenKPlan(today);
  const d = (n: number) => addDays(today, n);
  return {
    summary: "Replaced the shop fitting with an online order and merged the schedule step.",
    milestone: { ...base.milestones[0], targetDate: d(15) },
    tasks: [
      {
        ...task({
          key: "N1",
          milestoneKey: "M1",
          title: "Order running shoes online with free returns",
          definitionOfDone: "Order confirmation for running shoes under £120 is attached.",
          effort: { humanMinutes: 30, aiMinutes: 0, waitDays: 4, confidence: "medium" },
          requiredResources: [{ name: "Up to £120", type: "money", status: "have", acquiredBy: null, costAmount: 120 }],
          dueDate: d(6),
        }),
        replaces: ["T2"],
      },
      {
        ...task({
          key: "N2",
          milestoneKey: "M1",
          title: "Run a 20-minute baseline and record the distance",
          definitionOfDone: "Distance covered in 20 minutes is logged from the running app.",
          requiredResources: [{ name: "Running shoes", type: "tool", status: "acquire_in_plan", acquiredBy: "N1", costAmount: null }],
          prerequisites: ["N1"],
          delivers: ["M1-C2"],
          reducesUncertainty: true,
          dueDate: d(10),
        }),
        replaces: ["T3"],
      },
      {
        ...task({
          key: "N3",
          milestoneKey: "M1",
          title: "Put the adjusted plan in my calendar",
          kind: "draft",
          executionOwner: "collaborative",
          aiContribution: "A dated schedule adjusted to the baseline.",
          definitionOfDone: "Calendar shows 3 runs a week for 8 weeks with distances; screenshot attached.",
          prerequisites: ["T1", "N2"],
          delivers: ["M1-C1"],
          dueDate: d(13),
        }),
        replaces: ["T4"],
      },
    ],
  };
}

/** Expanding the outline M3 into detailed tasks once M2 is under way. */
export function tenKExpandM3(today: string): MilestoneRegenerationOutput {
  const base = tenKPlan(today);
  const d = (n: number) => addDays(today, n);
  return {
    summary: "Planned the 10 km block in detail.",
    milestone: { ...base.milestones[2], detail: "detailed", outline: null },
    tasks: [
      {
        ...task({
          key: "X1",
          milestoneKey: "M3",
          title: "Do the weeks 5–8 training runs",
          definitionOfDone: "12 runs logged, with a long run of at least 9 km in week 7.",
          effort: { humanMinutes: 55, aiMinutes: 0, waitDays: 0, confidence: "medium" },
          repeat: { count: 12, perWeek: 3 },
          prerequisites: ["T6"],
          dueDate: d(73),
        }),
        replaces: [],
      },
      {
        ...task({
          key: "X2",
          milestoneKey: "M3",
          title: "Run 10 km without stopping",
          definitionOfDone: "Running app shows a continuous run of at least 10.0 km.",
          effort: { humanMinutes: 75, aiMinutes: 0, waitDays: 0, confidence: "medium" },
          prerequisites: ["X1"],
          verification: { method: "metric", evidence: "Screenshot of the run." },
          delivers: ["M3-C1", "G1"],
          dueDate: d(76),
        }),
        replaces: [],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Renew a passport: a simple task with a long external wait
// ---------------------------------------------------------------------------
export function passportInput(today: string): PlanningInputDraft {
  return {
    today,
    goal: {
      title: "Renew my passport",
      desiredOutcome: "A valid passport in hand before my trip",
      targetDate: addDays(today, 70),
      scale: "simple_task",
      successCriteria: [{ id: "G1", description: "New passport received", type: "boolean" }],
    },
    context: { timezone: "America/New_York", hoursPerWeek: 2 },
    resources: { existing: ["Current passport, expiring in 3 months"] },
  };
}

export function passportPlan(today: string): PlanOutput {
  const d = (n: number) => addDays(today, n);
  return {
    summary: "Confirm the renewal route and documents first, then submit early because processing takes weeks.",
    assumptions: [],
    milestones: [
      milestone({
        key: "M1",
        title: "New passport received",
        targetDate: d(65),
        completionCriteria: [
          { key: "M1-C1", description: "Application submitted with tracking", type: "artifact", metricTarget: null, metricUnit: null, metricComparator: null, verificationMethod: "evidence" },
          { key: "M1-C2", description: "New passport in hand", type: "boolean", metricTarget: null, metricUnit: null, metricComparator: null, verificationMethod: "evidence" },
        ],
      }),
    ],
    tasks: [
      task({
        key: "T1",
        milestoneKey: "M1",
        title: "Check renewal eligibility, fees and processing times",
        kind: "research",
        executionOwner: "ai",
        aiContribution: "A checklist of documents, fee and current processing time, with official sources.",
        definitionOfDone: "Checklist lists the form, fee, photo rules and processing time, each with an official source link.",
        effort: { humanMinutes: 10, aiMinutes: 5, waitDays: 0, confidence: "high" },
        research: { question: "How do I renew an adult passport by mail, and what are the fee and processing time today?", outputSpec: "Checklist with sources.", depth: "quick" },
        reducesUncertainty: true,
        priority: 1,
        dueDate: d(2),
      }),
      task({
        key: "T2",
        milestoneKey: "M1",
        title: "Get a compliant passport photo taken",
        definitionOfDone: "Two printed photos that meet the listed size and background rules.",
        effort: { humanMinutes: 30, aiMinutes: 0, waitDays: 0, confidence: "high" },
        requiredResources: [{ name: "Photo fee", type: "money", status: "have", acquiredBy: null, costAmount: 15 }],
        prerequisites: ["T1"],
        dueDate: d(6),
      }),
      task({
        key: "T3",
        milestoneKey: "M1",
        title: "Fill in the renewal form",
        kind: "draft",
        executionOwner: "collaborative",
        aiContribution: "A field-by-field guide to the form with the person's known details filled in.",
        definitionOfDone: "Form completed, signed and dated, every required field filled.",
        effort: { humanMinutes: 30, aiMinutes: 5, waitDays: 0, confidence: "high" },
        prerequisites: ["T1"],
        dueDate: d(6),
      }),
      task({
        key: "T4",
        milestoneKey: "M1",
        title: "Mail the application with tracking",
        definitionOfDone: "Envelope with form, old passport, photo and fee mailed; tracking number saved.",
        effort: { humanMinutes: 30, aiMinutes: 0, waitDays: 0, confidence: "high" },
        requiredResources: [{ name: "Fee", type: "money", status: "have", acquiredBy: null, costAmount: 130 }],
        prerequisites: ["T2", "T3"],
        verification: { method: "evidence", evidence: "Tracking number." },
        delivers: ["M1-C1"],
        dueDate: d(8),
      }),
      task({
        key: "T5",
        milestoneKey: "M1",
        title: "Receive the new passport and check its details",
        definitionOfDone: "New passport received; name, birth date and expiry checked against the application.",
        effort: { humanMinutes: 10, aiMinutes: 0, waitDays: 42, confidence: "low" },
        prerequisites: ["T4"],
        verification: { method: "evidence", evidence: "Photo of the passport data page with numbers covered." },
        blockers: [{ description: "Processing takes longer than published", likelihood: "medium", mitigation: "Pay for expedited service if not received by day 50." }],
        delivers: ["M1-C2", "G1"],
        dueDate: d(65),
      }),
    ],
  };
}
