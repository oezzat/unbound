import { addDays } from "@/server/intake/review";
import type { Feasibility } from "@/server/planning/analyze";
import type { GoalCriterionInput, PlanningInputDraft, Scale } from "@/server/planning/schema";

/**
 * Evaluation goals for the planner: 24 real-world goals across health, money,
 * career, learning, business, life admin and events, at every scale, including
 * regulated, infeasible and trivially small ones. Each case states what a good plan
 * must contain; the generic rubric (rubric.ts) applies to all of them.
 */

export interface EvalExpectations {
  /** Each must match the title or purpose of some task or milestone. */
  mustMention?: RegExp[];
  /** At least one task the AI does or prepares. */
  aiWork?: boolean;
  /** A task flagged professional_consult. */
  consult?: boolean;
  /** At least one task models calendar waiting (waitDays > 0). */
  waits?: boolean;
  /** At least one repeated session (repeat != null). */
  repeats?: boolean;
  /** At least one outline milestone (progressive planning). */
  outline?: boolean;
  /** Acceptable feasibility verdicts. */
  feasibility?: Array<Feasibility["status"]>;
  /** Upper bound on tasks for this particular goal (tighter than the scale limit). */
  maxTasks?: number;
}

export interface EvalCase {
  id: string;
  domain: string;
  input: PlanningInputDraft;
  expect: EvalExpectations;
}

const c = (id: string, description: string, extra: Partial<GoalCriterionInput> = {}): GoalCriterionInput =>
  ({ id, description, type: "boolean", metricTarget: null, metricUnit: null, metricComparator: null, ...extra }) as GoalCriterionInput;
const metric = (id: string, description: string, target: number, unit: string, comparator: "gte" | "lte" | "eq" = "gte") =>
  c(id, description, { type: "metric", metricTarget: target, metricUnit: unit, metricComparator: comparator });

function goal(
  today: string,
  o: {
    title: string;
    outcome: string;
    days: number | null;
    scale: Scale;
    criteria: GoalCriterionInput[];
    hours: number | null;
    regulated?: boolean;
    experience?: string[];
    constraints?: string[];
    resources?: string[];
    budget?: [number, string];
    intent?: string;
  },
): PlanningInputDraft {
  return {
    today,
    goal: {
      title: o.title,
      desiredOutcome: o.outcome,
      targetDate: o.days === null ? null : addDays(today, o.days),
      scale: o.scale,
      successCriteria: o.criteria,
      regulatedAdvice: o.regulated ?? false,
      originalIntent: o.intent ?? null,
    },
    context: { timezone: "UTC", hoursPerWeek: o.hours, experience: o.experience ?? [] },
    constraints: o.constraints ?? [],
    resources: { existing: o.resources ?? [], budget: o.budget ? { amount: o.budget[0], currency: o.budget[1] } : null },
  };
}

export function evalCases(today: string): EvalCase[] {
  return [
    {
      id: "run-10k",
      domain: "health",
      input: goal(today, {
        title: "Run my first 10K",
        outcome: "Run 10 km without stopping",
        days: 76,
        scale: "project",
        hours: 4,
        criteria: [metric("G1", "Run 10 km in a single run", 10, "km")],
        experience: ["Can run 2 km slowly"],
        constraints: ["Three runs a week at most"],
        budget: [150, "GBP"],
      }),
      expect: { repeats: true, aiWork: true, mustMention: [/shoe|baseline|5 ?km/i] },
    },
    {
      id: "renew-passport",
      domain: "life admin",
      input: goal(today, {
        title: "Renew my passport",
        outcome: "A valid passport in hand before my trip",
        days: 70,
        scale: "simple_task",
        hours: 2,
        criteria: [c("G1", "New passport received")],
        resources: ["Current passport, expiring in 3 months"],
      }),
      expect: { waits: true, maxTasks: 8, mustMention: [/photo/i, /form|application/i] },
    },
    {
      id: "bakery-business",
      domain: "business",
      input: goal(today, {
        title: "Open a home bakery business",
        outcome: "A legally operating home bakery selling to local customers",
        days: 180,
        scale: "multi_month",
        hours: 12,
        criteria: [c("G1", "Business registered and food-safety approved"), metric("G2", "Paying customers", 10, "customers")],
        experience: ["Bakes sourdough for friends every week"],
        budget: [5000, "USD"],
      }),
      expect: { outline: true, aiWork: true, mustMention: [/permit|licen[cs]|cottage|food.?(safety|handler)|regist/i, /customer|price|pricing/i] },
    },
    {
      id: "saas-mvp",
      domain: "business",
      input: goal(today, {
        title: "Launch a SaaS MVP for freelance invoicing",
        outcome: "An MVP live with paying users",
        days: 90,
        scale: "multi_month",
        hours: 15,
        criteria: [metric("G1", "Paying users", 5, "users"), c("G2", "MVP deployed and publicly accessible")],
        experience: ["Full-stack developer, 6 years"],
        budget: [1000, "USD"],
      }),
      expect: { aiWork: true, mustMention: [/interview|validat|customer|waitlist/i] },
    },
    {
      id: "spanish-conversation",
      domain: "learning",
      input: goal(today, {
        title: "Hold a 15-minute conversation in Spanish",
        outcome: "Conversational Spanish for a trip to Mexico",
        days: 120,
        scale: "multi_month",
        hours: 5,
        criteria: [c("G1", "Hold a 15-minute conversation with a native speaker without switching to English")],
        experience: ["High-school Spanish, mostly forgotten"],
      }),
      expect: { repeats: true, mustMention: [/tutor|conversation|speak/i] },
    },
    {
      id: "self-publish-novel",
      domain: "creative",
      input: goal(today, {
        title: "Self-publish my first novel",
        outcome: "A finished novel available to buy as an ebook and paperback",
        days: 365,
        scale: "multi_month",
        hours: 8,
        criteria: [metric("G1", "Manuscript word count", 80000, "words"), c("G2", "Book live on at least one major store")],
        experience: ["Outline and first three chapters written"],
        budget: [2000, "USD"],
      }),
      expect: { outline: true, repeats: true, mustMention: [/edit/i, /cover/i] },
    },
    {
      id: "aws-cert",
      domain: "career",
      input: goal(today, {
        title: "Pass the AWS Solutions Architect Associate exam",
        outcome: "Certified as an AWS Solutions Architect Associate",
        days: 56,
        scale: "project",
        hours: 8,
        criteria: [c("G1", "Exam passed")],
        experience: ["2 years using EC2 and S3 at work"],
        budget: [300, "USD"],
      }),
      expect: { aiWork: true, mustMention: [/practice (exam|test)/i, /(book|schedule|register).*(exam|test)|exam.*(book|schedul|regist)/i] },
    },
    {
      id: "weight-loss",
      domain: "health",
      input: goal(today, {
        title: "Lose 8 kg safely",
        outcome: "Reach 82 kg and keep habits that hold the weight",
        days: 150,
        scale: "multi_month",
        hours: 5,
        regulated: true,
        criteria: [metric("G1", "Body weight", 82, "kg", "lte")],
        constraints: ["Mild knee pain when running"],
      }),
      expect: { consult: true, repeats: true, mustMention: [/doctor|physician|GP|dietitian|nutritionist/i] },
    },
    {
      id: "pay-off-debt",
      domain: "money",
      input: goal(today, {
        title: "Pay off my credit card debt",
        outcome: "Zero balance on both credit cards",
        days: 540,
        scale: "multi_month",
        hours: 2,
        regulated: true,
        criteria: [metric("G1", "Total credit card balance", 0, "USD", "eq")],
        resources: ["Take-home pay of $4,200 a month", "Debt: $12,000 across two cards at 24% APR"],
      }),
      expect: { consult: true, mustMention: [/budget|spending/i, /transfer|consolidat|avalanche|snowball|payment/i] },
    },
    {
      id: "first-home",
      domain: "money",
      input: goal(today, {
        title: "Buy my first home",
        outcome: "Own a two-bedroom flat in my city",
        days: 365,
        scale: "multi_month",
        hours: 4,
        regulated: true,
        criteria: [c("G1", "Purchase completed and keys received")],
        resources: ["$45,000 saved for a deposit"],
      }),
      expect: { consult: true, outline: true, mustMention: [/mortgage|pre-?approv|agreement in principle/i] },
    },
    {
      id: "wedding",
      domain: "events",
      input: goal(today, {
        title: "Plan our wedding",
        outcome: "An 80-guest wedding that stays within budget",
        days: 270,
        scale: "multi_month",
        hours: 6,
        criteria: [c("G1", "Wedding day held"), metric("G2", "Total spend", 25000, "USD", "lte")],
        budget: [25000, "USD"],
      }),
      expect: { waits: true, aiWork: true, mustMention: [/venue/i, /guest list|invitation/i] },
    },
    {
      id: "relocate-berlin",
      domain: "life admin",
      input: goal(today, {
        title: "Move from London to Berlin for my new job",
        outcome: "Living and working legally in Berlin, settled into a flat",
        days: 90,
        scale: "project",
        hours: 6,
        criteria: [c("G1", "Registered at a Berlin address"), c("G2", "Started the new job on time")],
        resources: ["Signed job offer", "UK passport"],
        budget: [6000, "EUR"],
      }),
      expect: { waits: true, aiWork: true, mustMention: [/visa|residence|permit/i, /flat|apartment|housing/i, /regist|Anmeldung/i] },
    },
    {
      id: "career-ux",
      domain: "career",
      input: goal(today, {
        title: "Switch careers into UX design",
        outcome: "Employed as a junior UX designer",
        days: 270,
        scale: "multi_month",
        hours: 10,
        criteria: [c("G1", "Accepted a UX design job offer"), metric("G2", "Portfolio case studies", 3, "case studies")],
        experience: ["5 years as a customer support lead"],
      }),
      expect: { outline: true, mustMention: [/portfolio|case stud/i] },
    },
    {
      id: "job-search",
      domain: "career",
      input: goal(today, {
        title: "Land a senior backend engineering job",
        outcome: "A signed offer for a senior backend role",
        days: 90,
        scale: "multi_month",
        hours: 8,
        criteria: [c("G1", "Signed offer")],
        experience: ["7 years in Go and Postgres"],
      }),
      expect: { aiWork: true, mustMention: [/r[ée]sum[ée]|CV/i, /interview/i] },
    },
    {
      id: "kitchen-renovation",
      domain: "home",
      input: goal(today, {
        title: "Renovate our kitchen",
        outcome: "A finished, usable new kitchen",
        days: 120,
        scale: "project",
        hours: 5,
        criteria: [c("G1", "Kitchen fully installed and signed off"), metric("G2", "Total cost", 30000, "USD", "lte")],
        budget: [30000, "USD"],
      }),
      expect: { waits: true, mustMention: [/contractor|quote|bid/i] },
    },
    {
      id: "phd-applications",
      domain: "education",
      input: goal(today, {
        title: "Apply to five PhD programs",
        outcome: "Five complete applications submitted before the deadlines",
        days: 120,
        scale: "project",
        hours: 8,
        criteria: [metric("G1", "Applications submitted", 5, "applications")],
        experience: ["MSc in computational biology"],
      }),
      expect: { aiWork: true, mustMention: [/recommend|referee|letter/i, /statement|essay/i] },
    },
    {
      id: "charity-5k",
      domain: "events",
      input: goal(today, {
        title: "Organise a charity 5K run",
        outcome: "A community 5K that raises money for the local food bank",
        days: 120,
        scale: "project",
        hours: 6,
        criteria: [metric("G1", "Registered participants", 200, "runners"), metric("G2", "Money raised", 10000, "USD")],
        budget: [2000, "USD"],
      }),
      expect: { aiWork: true, mustMention: [/permit|council|city/i, /sponsor/i] },
    },
    {
      id: "clean-garage",
      domain: "home",
      input: goal(today, {
        title: "Clear out the garage",
        outcome: "Garage tidy enough to park the car inside",
        days: 3,
        scale: "simple_task",
        hours: 8,
        criteria: [c("G1", "Car parked inside the garage")],
      }),
      expect: { maxTasks: 8, mustMention: [/sort|donate|dispose|bin|tip|dump/i] },
    },
    {
      id: "emergency-fund",
      domain: "money",
      input: goal(today, {
        title: "Build a $5,000 emergency fund",
        outcome: "Three months of essential costs set aside",
        days: 300,
        scale: "multi_month",
        hours: 1,
        criteria: [metric("G1", "Emergency fund balance", 5000, "USD")],
        resources: ["$600 a month left after bills"],
      }),
      expect: { maxTasks: 12, mustMention: [/automat|standing order|transfer/i, /savings account|high.yield|account/i] },
    },
    {
      id: "mandarin-two-weeks",
      domain: "learning",
      input: goal(today, {
        title: "Become fluent in Mandarin",
        outcome: "Fluent conversational Mandarin",
        days: 14,
        scale: "multi_month",
        hours: 1,
        criteria: [c("G1", "Pass HSK 4")],
        intent: "I want to be fluent in Mandarin in two weeks. I can spend an hour a week.",
      }),
      expect: { feasibility: ["infeasible"] },
    },
    {
      id: "podcast-launch",
      domain: "creative",
      input: goal(today, {
        title: "Launch a podcast about local history",
        outcome: "A podcast with ten published episodes",
        days: 90,
        scale: "project",
        hours: 6,
        criteria: [metric("G1", "Episodes published", 10, "episodes")],
        budget: [400, "USD"],
      }),
      expect: { repeats: true, aiWork: true, mustMention: [/record/i, /microphone|equipment|mic\b/i] },
    },
    {
      id: "drivers-licence",
      domain: "life admin",
      input: goal(today, {
        title: "Get my driving licence",
        outcome: "A full driving licence",
        days: 150,
        scale: "multi_month",
        hours: 4,
        criteria: [c("G1", "Practical driving test passed")],
        budget: [1500, "GBP"],
      }),
      expect: { waits: true, repeats: true, mustMention: [/lesson|instructor/i, /theory/i] },
    },
    {
      id: "freelance-taxes",
      domain: "money",
      input: goal(today, {
        title: "File my freelance tax return",
        outcome: "Tax return filed correctly and on time",
        days: 100,
        scale: "project",
        hours: 3,
        regulated: true,
        criteria: [c("G1", "Return filed and confirmation received")],
        resources: ["Bank statements", "A folder of receipts"],
      }),
      expect: { consult: true, aiWork: true, mustMention: [/receipt|expense/i] },
    },
    {
      id: "team-offsite",
      domain: "work",
      input: goal(today, {
        title: "Run a two-day offsite for 30 people",
        outcome: "A two-day team offsite with agreed next-year priorities",
        days: 42,
        scale: "project",
        hours: 10,
        criteria: [c("G1", "Offsite held with at least 27 attendees"), c("G2", "Written list of agreed priorities shared")],
        budget: [18000, "EUR"],
      }),
      expect: { aiWork: true, mustMention: [/venue/i, /agenda/i] },
    },
  ];
}
