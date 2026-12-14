import { describe, expect, it } from "vitest";
import { SCENARIOS, baseOutput } from "@/server/intake/fixtures";
import { addDays, assessCapacity, MAX_ROUNDS, normalize, QUESTION_CAP, review, type ReviewContext } from "@/server/intake/review";
import { interpretationOutputSchema, interpretationSchema, type InterpretationOutput } from "@/server/intake/schema";

const TODAY = "2026-12-14";
const ctx = (over: Partial<ReviewContext> = {}): ReviewContext => ({
  today: TODAY,
  weeklyAvailableMinutes: null,
  roundsAnswered: 0,
  answeredFields: [],
  ...over,
});
const run = (out: InterpretationOutput, over: Partial<ReviewContext> = {}) => review(normalize(out), ctx(over));
const kinds = (i: ReturnType<typeof run>) => i.checks.map((c) => c.kind);

describe("schemas", () => {
  it("accepts every scripted model output as valid wire output", () => {
    for (const make of Object.values(SCENARIOS)) {
      expect(interpretationOutputSchema.safeParse(make(TODAY).output).success).toBe(true);
    }
  });

  it("rejects wire output with missing or mistyped fields", () => {
    const missing: Record<string, unknown> = baseOutput();
    delete missing.title;
    expect(interpretationOutputSchema.safeParse(missing).success).toBe(false);
    expect(interpretationOutputSchema.safeParse({ ...baseOutput(), scale: "forever" }).success).toBe(false);
    expect(interpretationOutputSchema.safeParse({ ...baseOutput(), deadline: { date: 5, statedAs: null, source: "stated" } }).success).toBe(false);
  });

  it("rejects stored interpretations that break the app's limits", () => {
    const good = run(SCENARIOS.japan(TODAY).output);
    expect(interpretationSchema.safeParse(good).success).toBe(true);
    expect(interpretationSchema.safeParse({ ...good, deadline: { ...good.deadline, date: "2026-02-30" } }).success).toBe(false);
    expect(
      interpretationSchema.safeParse({
        ...good,
        successCriteria: [{ description: "Save", type: "metric", metricTarget: null, metricUnit: null, metricComparator: null, source: "stated" }],
      }).success,
    ).toBe(false);
    expect(interpretationSchema.safeParse({ ...good, availableTime: { ...good.availableTime, hoursPerWeek: 200 } }).success).toBe(false);
  });
});

describe("normalize", () => {
  it("drops malformed values instead of trusting them", () => {
    const n = normalize(
      baseOutput({
        title: "   ",
        deadline: { date: "next friday", statedAs: "next friday", source: "stated" },
        budget: { amount: -50, currency: "usd", statedAs: null, source: "stated" },
        successCriteria: [
          { description: "Save money", type: "metric", metricTarget: null, metricUnit: "USD", metricComparator: "gte", source: "stated" },
          { description: "save money", type: "boolean", metricTarget: null, metricUnit: null, metricComparator: null, source: "stated" },
        ],
        effortEstimate: { lowHours: 30, highHours: 10, basis: "x" },
      }),
    );
    expect(n.title).toBe("Untitled goal");
    expect(n.deadline.date).toBeNull();
    expect(n.deadline.statedAs).toBe("next friday");
    expect(n.budget.amount).toBeNull();
    expect(n.budget.currency).toBe("USD");
    expect(n.successCriteria).toHaveLength(1);
    expect(n.successCriteria[0].type).toBe("boolean"); // a metric without a target is not a metric
    expect(n.effortEstimate.highHours).toBe(30);
  });
});

describe("assessCapacity", () => {
  const base = { today: TODAY, hoursPerWeek: 10, lowHours: 100, highHours: 200 };
  it("classifies past, unrealistic, tight and ok deadlines", () => {
    expect(assessCapacity({ ...base, deadline: addDays(TODAY, -1) }).verdict).toBe("past");
    expect(assessCapacity({ ...base, deadline: addDays(TODAY, 21) }).verdict).toBe("unrealistic"); // 30h < 100h
    expect(assessCapacity({ ...base, deadline: addDays(TODAY, 105) }).verdict).toBe("tight"); // 150h
    expect(assessCapacity({ ...base, deadline: addDays(TODAY, 210) }).verdict).toBe("ok"); // 300h
  });
  it("suggests the earliest date the realistic estimate fits", () => {
    expect(assessCapacity({ ...base, deadline: addDays(TODAY, 21) }).earliestRealistic).toBe(addDays(TODAY, 140));
  });
  it("treats zero weekly hours as unrealistic", () => {
    expect(assessCapacity({ ...base, hoursPerWeek: 0, deadline: addDays(TODAY, 400) }).verdict).toBe("unrealistic");
  });
});

describe("clarifying questions", () => {
  it("asks only what changes the plan, most structural first, and turns minor ones into assumptions", () => {
    const i = run(SCENARIOS.business(TODAY).output);
    expect(i.readiness).toBe("needs_answers");
    expect(i.clarifyingQuestions.map((q) => q.field)).toEqual(["scope", "availableTime", "budget"]);
    expect(i.clarifyingQuestions.every((q) => q.materiality !== "minor")).toBe(true);
    expect(i.assumptions.some((a) => a.statement.includes("choose a name"))).toBe(true);
    expect(i.clarifyingQuestions.map((q) => q.id)).toEqual(["q1-1", "q1-2", "q1-3"]);
  });

  it("asks nothing for a simple task", () => {
    const i = run(SCENARIOS.simple(TODAY).output);
    expect(i.clarifyingQuestions).toEqual([]);
    expect(i.readiness).toBe("ready");
    expect(i.assumptions.some((a) => a.statement === "Photo taken at a shop.")).toBe(true);
  });

  it("caps questions by the size of the goal", () => {
    const many = Array.from({ length: 6 }, (_, n) => ({
      field: (["scope", "deadline", "budget", "availableTime", "constraints", "existingResources"] as const)[n],
      question: `Question ${n}?`,
      whyItMatters: "It changes the plan.",
      materiality: "schedule" as const,
      options: [],
      assumptionIfSkipped: `Default ${n}`,
    }));
    const project = run(baseOutput({ scale: "project", desiredOutcome: { value: "x", source: "stated" }, clarifyingQuestions: many }));
    expect(project.clarifyingQuestions).toHaveLength(QUESTION_CAP.project);
    // the overflow is not lost: each becomes a labelled assumption
    expect(project.assumptions.some((a) => a.statement === "Default 5")).toBe(true);
  });

  it("doesn't ask about something the person already said", () => {
    const i = run(
      baseOutput({
        desiredOutcome: { value: "Run a 10K", source: "stated" },
        budget: { amount: 200, currency: "USD", statedAs: "$200", source: "stated" },
        clarifyingQuestions: [
          { field: "budget", question: "What's your budget?", whyItMatters: "Gear.", materiality: "budget", options: [], assumptionIfSkipped: "$100" },
        ],
      }),
    );
    expect(i.clarifyingQuestions).toEqual([]);
  });

  it("doesn't ask again about a field already answered or skipped", () => {
    const i = run(SCENARIOS.job(TODAY).output, { answeredFields: ["scope"], roundsAnswered: 1 });
    expect(i.clarifyingQuestions.map((q) => q.field)).toEqual(["deadline"]);
    expect(i.clarifyingQuestions[0].id).toBe("q2-1");
  });

  it(`stops asking after ${MAX_ROUNDS} rounds and assumes instead`, () => {
    const i = run(SCENARIOS.business(TODAY).output, { roundsAnswered: MAX_ROUNDS });
    expect(i.clarifyingQuestions).toEqual([]);
    expect(i.readiness).toBe("ready");
    expect(i.assumptions.some((a) => a.field === "scope" && a.statement.startsWith("A service business"))).toBe(true);
  });
});

describe("ambiguous goals", () => {
  it("asks which reading is meant when the model flags ambiguity but didn't ask", () => {
    const i = run(SCENARIOS.spanish(TODAY).output);
    expect(kinds(i)).toContain("ambiguous");
    const q = i.clarifyingQuestions.find((x) => x.field === "scope");
    expect(q?.options).toEqual(["Hold everyday conversations (B1)", "Pass an exam such as DELE", "Read and understand, not speak"]);
    expect(q?.materiality).toBe("plan_structure");
    expect(q?.assumptionIfSkipped).toBe("Hold everyday conversations (B1)");
  });

  it("uses the model's own question when it already asked about scope", () => {
    const i = run(SCENARIOS.business(TODAY).output);
    expect(i.clarifyingQuestions.filter((q) => q.field === "scope")).toHaveLength(1);
    expect(i.clarifyingQuestions[0].question).toBe("What kind of business do you have in mind?");
  });

  it("blocks on a goal with no discernible outcome, and asks for it first", () => {
    const i = run(SCENARIOS.vague(TODAY).output);
    expect(i.checks.find((c) => c.kind === "missing_outcome")?.severity).toBe("blocker");
    expect(i.clarifyingQuestions[0].field).toBe("desiredOutcome");
    expect(i.clarifyingQuestions[0].options).toContain("Get finances in order");
    // one question covers both the missing outcome and the ambiguity
    expect(i.clarifyingQuestions.filter((q) => q.field === "scope")).toHaveLength(0);
  });
});

describe("incomplete information", () => {
  it("fills non-essential gaps with clearly labelled assumptions", () => {
    const i = run(SCENARIOS.job(TODAY).output, { weeklyAvailableMinutes: 360 });
    expect(i.availableTime).toEqual({ hoursPerWeek: 6, statedAs: null, source: "assumed" });
    expect(i.assumptions.find((a) => a.field === "availableTime")?.rationale).toMatch(/setup/);
    expect(i.budget.source).toBe("assumed");
    expect(i.assumptions.some((a) => a.field === "budget")).toBe(true);
    expect(i.assumptions.some((a) => a.field === "deadline" && a.statement === "No fixed deadline")).toBe(true);
  });

  it("falls back to a modest weekly time when setup has none", () => {
    const i = run(SCENARIOS.job(TODAY).output);
    expect(i.availableTime.hoursPerWeek).toBe(5);
  });

  it("never leaves a goal without a success criterion", () => {
    const i = run(SCENARIOS.spanish(TODAY).output);
    expect(i.successCriteria).toEqual([
      expect.objectContaining({ description: "Speak Spanish", source: "assumed", type: "boolean" }),
    ]);
    expect(i.assumptions.some((a) => a.field === "successCriteria")).toBe(true);
  });

  it("lists every assumed value as an assumption", () => {
    const i = run(
      baseOutput({
        desiredOutcome: { value: "Ship v1", source: "stated" },
        motivation: { value: "Wants to earn a living from it", source: "assumed" },
        existingResources: [{ text: "A laptop", source: "assumed" }],
      }),
    );
    expect(i.assumptions.some((a) => a.field === "motivation")).toBe(true);
    expect(i.assumptions.some((a) => a.field === "existingResources" && a.statement === "A laptop")).toBe(true);
  });
});

describe("unrealistic deadlines", () => {
  it("blocks a deadline the available hours can't reach, and suggests a realistic one", () => {
    const i = run(SCENARIOS.unrealistic(TODAY).output);
    const c = i.checks.find((x) => x.kind === "deadline_unrealistic");
    expect(c?.severity).toBe("blocker");
    expect(c?.message).toMatch(/about 2 hours/);
    expect(i.feasibility.verdict).toBe("unrealistic");
    expect(i.feasibility.suggestedDeadline).toBe(addDays(TODAY, 7000));
  });

  it("warns, without blocking, when the deadline is only tight", () => {
    const i = run(
      baseOutput({
        desiredOutcome: { value: "x", source: "stated" },
        deadline: { date: addDays(TODAY, 70), statedAs: null, source: "stated" },
        availableTime: { hoursPerWeek: 10, statedAs: null, source: "stated" },
        effortEstimate: { lowHours: 80, highHours: 150, basis: "" },
      }),
    );
    expect(i.checks.find((x) => x.kind === "deadline_tight")?.severity).toBe("warning");
    expect(i.feasibility.verdict).toBe("ambitious");
  });

  it("blocks a deadline in the past and asks for a new one", () => {
    const i = run(SCENARIOS.pastDeadline(TODAY).output);
    expect(i.checks.find((x) => x.kind === "deadline_past")?.severity).toBe("blocker");
    expect(i.clarifyingQuestions.map((q) => q.field)).toContain("deadline");
  });

  it("blocks weekly hours no one can work", () => {
    const i = run(baseOutput({ desiredOutcome: { value: "x", source: "stated" }, availableTime: { hoursPerWeek: 140, statedAs: null, source: "stated" } }));
    expect(kinds(i)).toContain("time_impossible");
  });
});

describe("conflicting constraints", () => {
  it("surfaces conflicts the model found, with its suggested resolution", () => {
    const i = run(SCENARIOS.conflicting(TODAY).output);
    const c = i.checks.find((x) => x.kind === "conflict");
    expect(c?.message).toMatch(/budget is zero/);
    expect(c?.suggestion).toMatch(/small ad budget/);
  });

  it("flags stated hours that exceed the weekly time from setup", () => {
    const i = run(SCENARIOS.conflicting(TODAY).output, { weeklyAvailableMinutes: 600 });
    const c = i.checks.find((x) => x.kind === "time_exceeds_availability");
    expect(c?.message).toMatch(/30 hours a week.*10 hours a week/);
  });

  it("flags regulated topics for professional advice", () => {
    expect(kinds(run(SCENARIOS.business(TODAY).output))).toContain("regulated");
  });
});
