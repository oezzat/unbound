import {
  FIELD_LABELS,
  interpretationSchema,
  type Assumption,
  type Check,
  type ClarifyingQuestion,
  type FieldKey,
  type Interpretation,
  type InterpretationOutput,
  type Materiality,
  type Scale,
} from "./schema";

/**
 * Deterministic review of the model's interpretation. The model reads the goal; this
 * code decides what is worth asking, what is assumed, and what does not add up. It
 * never calls the model, so every rule here is unit-tested.
 */

export interface ReviewContext {
  /** Today in the user's time zone, YYYY-MM-DD. */
  today: string;
  /** From onboarding, when known. */
  weeklyAvailableMinutes: number | null;
  /** Clarification rounds the user has already answered. */
  roundsAnswered: number;
  /** Fields the user has already answered or skipped, so they are not asked again. */
  answeredFields: FieldKey[];
}

/** At most this many questions in one round, by scale. PRD FR-GOL-3 caps a goal at 5. */
export const QUESTION_CAP: Record<Scale, number> = { simple_task: 1, project: 3, multi_month: 4 };
/** After this many rounds, remaining unknowns become assumptions instead of questions. */
export const MAX_ROUNDS = 2;
/** Default weekly time when neither the user nor onboarding says. */
export const DEFAULT_HOURS_PER_WEEK = 5;

const MATERIALITY_RANK: Record<Materiality, number> = { plan_structure: 0, scope: 1, schedule: 2, budget: 3, minor: 9 };
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// Dates and capacity
// ---------------------------------------------------------------------------
export function isIsoDate(s: string | null | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY_MS);
}

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export interface CapacityAssessment {
  verdict: "past" | "unrealistic" | "tight" | "ok";
  weeks: number;
  capacityHours: number;
  /** The earliest date the low estimate fits, at the given weekly hours. */
  earliestRealistic: string | null;
}

/**
 * Compares the hours a deadline leaves (weeks × hours a week) with the effort estimate.
 * Below the optimistic estimate is unrealistic; below the realistic one is tight.
 */
export function assessCapacity(opts: {
  today: string;
  deadline: string;
  hoursPerWeek: number;
  lowHours: number;
  highHours: number;
}): CapacityAssessment {
  const days = daysBetween(opts.today, opts.deadline);
  if (days < 0) return { verdict: "past", weeks: 0, capacityHours: 0, earliestRealistic: null };
  const weeks = Math.max(days, 1) / 7;
  const capacityHours = weeks * opts.hoursPerWeek;
  const earliestRealistic =
    opts.hoursPerWeek > 0 ? addDays(opts.today, Math.ceil((opts.highHours / opts.hoursPerWeek) * 7)) : null;
  if (opts.hoursPerWeek <= 0 || capacityHours < opts.lowHours) {
    return { verdict: "unrealistic", weeks, capacityHours, earliestRealistic };
  }
  if (capacityHours < opts.highHours) return { verdict: "tight", weeks, capacityHours, earliestRealistic };
  return { verdict: "ok", weeks, capacityHours, earliestRealistic };
}

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------
const clean = (s: string | null | undefined, max: number): string | null => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
};

function dedupe<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const k = key(i).toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

type Draft = Omit<Interpretation, "checks" | "readiness" | "clarifyingQuestions"> & {
  clarifyingQuestions: Array<Omit<ClarifyingQuestion, "id">>;
};

/** Trim, cap and de-duplicate the model's output; drop values that are not well formed. */
export function normalize(out: InterpretationOutput): Draft {
  const items = (list: { text: string; source: Interpretation["constraints"][number]["source"] }[]) =>
    dedupe(
      list.flatMap((i) => {
        const text = clean(i.text, 500);
        return text ? [{ text, source: i.source }] : [];
      }),
      (i) => i.text,
    ).slice(0, 12);

  const deadlineDate = isIsoDate(out.deadline.date) ? out.deadline.date : null;
  const hours = out.availableTime.hoursPerWeek;
  const amount = out.budget.amount;
  const low = Math.max(0, Number.isFinite(out.effortEstimate.lowHours) ? out.effortEstimate.lowHours : 0);
  const high = Math.max(low, Number.isFinite(out.effortEstimate.highHours) ? out.effortEstimate.highHours : low);

  return {
    title: clean(out.title, 200) ?? "Untitled goal",
    scale: out.scale,
    desiredOutcome: { value: clean(out.desiredOutcome.value, 2000), source: out.desiredOutcome.value ? out.desiredOutcome.source : "unknown" },
    motivation: { value: clean(out.motivation.value, 2000), source: out.motivation.value ? out.motivation.source : "unknown" },
    successCriteria: dedupe(
      out.successCriteria.flatMap((c) => {
        const description = clean(c.description, 1000);
        if (!description) return [];
        const isMetric = c.type === "metric" && c.metricTarget !== null && Number.isFinite(c.metricTarget) && c.metricComparator !== null;
        return [
          {
            description,
            type: c.type === "metric" && !isMetric ? ("boolean" as const) : c.type,
            metricTarget: isMetric ? c.metricTarget : null,
            metricUnit: isMetric ? clean(c.metricUnit, 40) : null,
            metricComparator: isMetric ? c.metricComparator : null,
            source: c.source,
          },
        ];
      }),
      (c) => c.description,
    ).slice(0, 8),
    deadline: {
      date: deadlineDate,
      statedAs: clean(out.deadline.statedAs, 200),
      source: deadlineDate || out.deadline.statedAs ? out.deadline.source : "unknown",
    },
    budget: {
      amount: amount !== null && Number.isFinite(amount) && amount >= 0 ? amount : null,
      currency: clean(out.budget.currency, 8)?.toUpperCase() ?? null,
      statedAs: clean(out.budget.statedAs, 200),
      source: out.budget.source,
    },
    availableTime: {
      hoursPerWeek: hours !== null && Number.isFinite(hours) && hours >= 0 ? hours : null,
      statedAs: clean(out.availableTime.statedAs, 200),
      source: out.availableTime.source,
    },
    effortEstimate: { lowHours: low, highHours: high, basis: clean(out.effortEstimate.basis, 500) ?? "" },
    existingResources: items(out.existingResources),
    constraints: items(out.constraints),
    relevantExperience: items(out.relevantExperience),
    risks: dedupe(
      out.risks.flatMap((r) => {
        const description = clean(r.description, 500);
        return description ? [{ ...r, description, mitigation: clean(r.mitigation, 500) }] : [];
      }),
      (r) => r.description,
    ).slice(0, 10),
    assumptions: out.assumptions.flatMap((a) => {
      const statement = clean(a.statement, 500);
      return statement ? [{ field: a.field, statement, rationale: clean(a.rationale, 500) ?? "" }] : [];
    }),
    conflicts: out.conflicts.flatMap((c) => {
      const description = clean(c.description, 600);
      return description ? [{ description, fields: c.fields, resolution: clean(c.resolution, 600) ?? "" }] : [];
    }),
    ambiguity: {
      isAmbiguous: out.ambiguity.isAmbiguous,
      readings: dedupe(out.ambiguity.readings.flatMap((r) => clean(r, 300) ?? []), (r) => r).slice(0, 5),
    },
    feasibility: {
      verdict: out.feasibility.verdict,
      reasoning: clean(out.feasibility.reasoning, 1000) ?? "",
      suggestedDeadline: isIsoDate(out.feasibility.suggestedDeadline) ? out.feasibility.suggestedDeadline : null,
    },
    regulatedAdvice: out.regulatedAdvice,
    clarifyingQuestions: out.clarifyingQuestions.flatMap((q) => {
      const question = clean(q.question, 500);
      if (!question) return [];
      return [
        {
          field: q.field,
          question,
          whyItMatters: clean(q.whyItMatters, 500) ?? "",
          materiality: q.materiality,
          options: dedupe(q.options.flatMap((o) => clean(o, 120) ?? []), (o) => o).slice(0, 4),
          assumptionIfSkipped: clean(q.assumptionIfSkipped, 500) ?? "UNBOUND will pick a sensible default.",
        },
      ];
    }),
  };
}

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------
const fmtHours = (h: number) => (h >= 10 ? Math.round(h).toString() : (Math.round(h * 10) / 10).toString());
const hrs = (h: number) => `${fmtHours(h)} ${fmtHours(h) === "1" ? "hour" : "hours"}`;

function assume(list: Assumption[], a: Assumption) {
  const dup = list.some((x) => x.field === a.field && x.statement.toLowerCase() === a.statement.toLowerCase());
  if (!dup) list.push(a);
}

/**
 * Turns a normalized interpretation into what the user reviews: adds deterministic
 * checks, fills non-essential gaps with labelled assumptions, and keeps only the
 * clarifying questions whose answers would change the plan.
 */
export function review(draft: Draft, ctx: ReviewContext): Interpretation {
  const checks: Check[] = [];
  const assumptions: Assumption[] = [];
  for (const a of draft.assumptions) assume(assumptions, a);
  let questions = [...draft.clarifyingQuestions];
  const synthesized: Array<Omit<ClarifyingQuestion, "id">> = [];
  const d: Draft = structuredClone(draft);

  // --- Essential: what the user wants. Without it there is no plan to make. ---------
  if (!d.desiredOutcome.value) {
    checks.push({
      kind: "missing_outcome",
      severity: "blocker",
      message: "It isn't clear yet what you want to end up with.",
      fields: ["desiredOutcome"],
      suggestion: "Describe what will be true when this is done.",
    });
    synthesized.push({
      field: "desiredOutcome",
      question: "What will be true when this is done?",
      whyItMatters: "The whole plan is built backwards from the outcome.",
      materiality: "plan_structure",
      options: d.ambiguity.readings.slice(0, 4),
      assumptionIfSkipped: d.ambiguity.readings[0] ?? d.title,
    });
  }

  // --- Ambiguity: several materially different goals fit the words. ----------------
  if (d.ambiguity.isAmbiguous && d.ambiguity.readings.length >= 2) {
    checks.push({
      kind: "ambiguous",
      severity: "warning",
      message: `This could mean different things: ${d.ambiguity.readings.slice(0, 3).join("; ")}.`,
      fields: ["scope"],
      suggestion: null,
    });
    const covered = [...questions, ...synthesized].some((q) => q.field === "scope" || q.field === "desiredOutcome");
    if (!covered) {
      synthesized.push({
        field: "scope",
        question: "Which of these do you mean?",
        whyItMatters: "Each one leads to a different plan.",
        materiality: "plan_structure",
        options: d.ambiguity.readings.slice(0, 4),
        assumptionIfSkipped: d.ambiguity.readings[0],
      });
    }
  }

  // --- Success criteria: never leave the goal without a way to tell it's done. -------
  if (d.successCriteria.length === 0) {
    const outcome = d.desiredOutcome.value ?? d.title;
    d.successCriteria.push({
      description: outcome,
      type: "boolean",
      metricTarget: null,
      metricUnit: null,
      metricComparator: null,
      source: "assumed",
    });
    assume(assumptions, {
      field: "successCriteria",
      statement: `The goal is achieved when: ${outcome}`,
      rationale: "No measurable result was mentioned, so the outcome itself is the check. Make it more specific if you can.",
    });
  }

  // --- Available time: stated, else onboarding, else a modest default. --------------
  const profileHours = ctx.weeklyAvailableMinutes !== null ? ctx.weeklyAvailableMinutes / 60 : null;
  if (d.availableTime.hoursPerWeek === null) {
    const hours = profileHours !== null && profileHours > 0 ? profileHours : DEFAULT_HOURS_PER_WEEK;
    d.availableTime = { hoursPerWeek: hours, statedAs: null, source: "assumed" };
    assume(assumptions, {
      field: "availableTime",
      statement: `About ${hrs(hours)} a week`,
      rationale:
        profileHours !== null && profileHours > 0
          ? "Taken from the weekly time you gave during setup."
          : "You didn't say how much time you have, so the plan starts modest.",
    });
  } else if (d.availableTime.hoursPerWeek > 112) {
    checks.push({
      kind: "time_impossible",
      severity: "blocker",
      message: `${hrs(d.availableTime.hoursPerWeek)} a week leaves no time to sleep.`,
      fields: ["availableTime"],
      suggestion: "Enter the hours you can really give this each week.",
    });
  } else if (
    profileHours !== null &&
    profileHours > 0 &&
    d.availableTime.source === "stated" &&
    d.availableTime.hoursPerWeek > profileHours * 1.25
  ) {
    checks.push({
      kind: "time_exceeds_availability",
      severity: "warning",
      message: `You mentioned ${hrs(d.availableTime.hoursPerWeek)} a week, but your setup says ${hrs(profileHours)} a week in total.`,
      fields: ["availableTime", "constraints"],
      suggestion: "Lower the hours here, or update your availability in Settings.",
    });
  }

  // --- Deadline: past, unrealistic or tight. -----------------------------------------
  const hours = d.availableTime.hoursPerWeek ?? DEFAULT_HOURS_PER_WEEK;
  if (d.deadline.date) {
    const cap = assessCapacity({
      today: ctx.today,
      deadline: d.deadline.date,
      hoursPerWeek: hours,
      lowHours: d.effortEstimate.lowHours,
      highHours: d.effortEstimate.highHours,
    });
    if (cap.verdict === "past") {
      checks.push({
        kind: "deadline_past",
        severity: "blocker",
        message: `The target date (${d.deadline.date}) has already passed.`,
        fields: ["deadline"],
        suggestion: d.feasibility.suggestedDeadline ? `Try ${d.feasibility.suggestedDeadline}.` : "Pick a date in the future.",
      });
      if (!ctx.answeredFields.includes("deadline")) {
        synthesized.push({
          field: "deadline",
          question: `${d.deadline.date} has passed. When do you want this done by?`,
          whyItMatters: "Every milestone is scheduled back from the deadline.",
          materiality: "schedule",
          options: [],
          assumptionIfSkipped: "No fixed deadline; UNBOUND proposes one with the plan.",
        });
      }
    } else if (cap.verdict === "unrealistic") {
      const suggested = d.feasibility.suggestedDeadline ?? cap.earliestRealistic;
      checks.push({
        kind: "deadline_unrealistic",
        severity: "blocker",
        message: `By ${d.deadline.date} you'd have about ${hrs(cap.capacityHours)} at ${hrs(hours)} a week, but this usually takes ${fmtHours(d.effortEstimate.lowHours)}–${fmtHours(d.effortEstimate.highHours)} hours.`,
        fields: ["deadline", "availableTime", "scope"],
        suggestion:
          suggested && daysBetween(ctx.today, suggested) <= 3 * 365
            ? `Move the date to around ${suggested}, give it more hours a week, or narrow the scope.`
            : "Give it a lot more hours a week, or narrow the scope to a first step you can reach by then.",
      });
      d.feasibility = { ...d.feasibility, verdict: "unrealistic", suggestedDeadline: suggested };
    } else if (cap.verdict === "tight") {
      checks.push({
        kind: "deadline_tight",
        severity: "warning",
        message: `This fits by ${d.deadline.date} only if things go well: about ${hrs(cap.capacityHours)} available for ${fmtHours(d.effortEstimate.lowHours)}–${fmtHours(d.effortEstimate.highHours)} hours of work.`,
        fields: ["deadline", "availableTime"],
        suggestion: cap.earliestRealistic ? `A safer date is ${cap.earliestRealistic}.` : null,
      });
      if (d.feasibility.verdict === "realistic") d.feasibility = { ...d.feasibility, verdict: "ambitious" };
    } else if (d.feasibility.verdict === "unrealistic") {
      // The arithmetic fits; keep the model's concern visible but don't block on it.
      checks.push({
        kind: "deadline_tight",
        severity: "warning",
        message: d.feasibility.reasoning || "UNBOUND thinks this deadline is hard to meet.",
        fields: ["deadline"],
        suggestion: d.feasibility.suggestedDeadline ? `A safer date is ${d.feasibility.suggestedDeadline}.` : null,
      });
      d.feasibility = { ...d.feasibility, verdict: "ambitious" };
    }
  } else if (d.scale !== "simple_task") {
    assume(assumptions, {
      field: "deadline",
      statement: "No fixed deadline",
      rationale: "UNBOUND proposes target dates with the plan; you can set one now if there is a real date.",
    });
  }

  // --- Budget: unknown is fine; the plan flags costs instead of assuming spend. -------
  if (d.budget.amount === null && d.budget.source !== "stated" && d.scale !== "simple_task") {
    d.budget = { ...d.budget, source: "assumed" };
    assume(assumptions, {
      field: "budget",
      statement: "No set budget; the plan favours free or low-cost options and flags anything that costs money",
      rationale: "You didn't mention money.",
    });
  }

  // --- Conflicts the model found. ------------------------------------------------------
  for (const c of d.conflicts) {
    checks.push({ kind: "conflict", severity: "warning", message: c.description, fields: c.fields, suggestion: c.resolution || null });
  }

  if (d.regulatedAdvice) {
    checks.push({
      kind: "regulated",
      severity: "info",
      message: "Parts of this touch medical, legal or financial matters. The plan will include checking with a professional.",
      fields: [],
      suggestion: null,
    });
  }

  // --- Clarifying questions: only what changes the plan. -----------------------------
  questions = [...synthesized, ...questions];
  const keep: Array<Omit<ClarifyingQuestion, "id">> = [];
  const blockedFields = new Set(checks.filter((c) => c.severity === "blocker").flatMap((c) => c.fields));
  const toAssumption = (q: Omit<ClarifyingQuestion, "id">) =>
    assume(assumptions, { field: q.field, statement: q.assumptionIfSkipped, rationale: `Not asked: ${q.question}` });

  for (const q of questions) {
    if (q.materiality === "minor") {
      toAssumption(q);
      continue;
    }
    if (ctx.answeredFields.includes(q.field)) continue;
    const fieldStated = fieldSource(d, q.field) === "stated";
    if (fieldStated && !blockedFields.has(q.field) && !(q.field === "scope" && d.ambiguity.isAmbiguous)) continue;
    if (keep.some((k) => k.field === q.field)) continue;
    keep.push(q);
  }
  keep.sort((a, b) => MATERIALITY_RANK[a.materiality] - MATERIALITY_RANK[b.materiality]);

  const cap = ctx.roundsAnswered >= MAX_ROUNDS ? 0 : QUESTION_CAP[d.scale];
  const asked = keep.slice(0, cap);
  for (const q of keep.slice(cap)) toAssumption(q);

  // --- Every assumed value is listed as an assumption. -------------------------------
  for (const f of ["desiredOutcome", "motivation"] as const) {
    const v = d[f];
    if (v.source === "assumed" && v.value && !assumptions.some((a) => a.field === f)) {
      assume(assumptions, { field: f, statement: v.value, rationale: "Read between the lines of what you wrote." });
    }
  }
  for (const c of d.successCriteria) {
    if (c.source === "assumed" && !assumptions.some((a) => a.field === "successCriteria")) {
      assume(assumptions, { field: "successCriteria", statement: c.description, rationale: "A typical measure for this kind of goal." });
    }
  }
  for (const f of ["existingResources", "constraints", "relevantExperience"] as const) {
    for (const i of d[f]) {
      if (i.source === "assumed" && !assumptions.some((a) => a.field === f && a.statement === i.text)) {
        assume(assumptions, { field: f, statement: i.text, rationale: `${FIELD_LABELS[f]} you didn't mention.` });
      }
    }
  }

  return interpretationSchema.parse({
    ...d,
    assumptions: assumptions.slice(0, 20),
    clarifyingQuestions: asked.map((q, i) => ({ ...q, id: `q${ctx.roundsAnswered + 1}-${i + 1}` })),
    checks,
    readiness: asked.length ? "needs_answers" : "ready",
  });
}

function fieldSource(d: Draft, field: FieldKey) {
  switch (field) {
    case "desiredOutcome":
    case "motivation":
      return d[field].source;
    case "deadline":
    case "budget":
    case "availableTime":
      return d[field].source;
    case "successCriteria":
      return d.successCriteria.some((c) => c.source === "stated") ? "stated" : "inferred";
    case "existingResources":
    case "constraints":
    case "relevantExperience":
      return d[field].some((i) => i.source === "stated") ? "stated" : "unknown";
    default:
      return "unknown";
  }
}
