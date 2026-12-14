import { addDays } from "./review";
import type { InterpretationOutput } from "./schema";

/**
 * Scripted model outputs for goal capture. Tests replay them through the real
 * validation and review code, and preview mode renders them, so neither needs the
 * network. Dates are relative to `today` so the scenarios don't age.
 */

type Out = InterpretationOutput;
const s = (value: string | null, source: Out["motivation"]["source"] = "stated") => ({ value, source });

export function baseOutput(overrides: Partial<Out> = {}): Out {
  return {
    title: "Untitled",
    scale: "project",
    desiredOutcome: s(null, "unknown"),
    motivation: s(null, "unknown"),
    successCriteria: [],
    deadline: { date: null, statedAs: null, source: "unknown" },
    budget: { amount: null, currency: null, statedAs: null, source: "unknown" },
    availableTime: { hoursPerWeek: null, statedAs: null, source: "unknown" },
    effortEstimate: { lowHours: 10, highHours: 20, basis: "Typical for this kind of goal." },
    existingResources: [],
    constraints: [],
    relevantExperience: [],
    risks: [],
    assumptions: [],
    conflicts: [],
    ambiguity: { isAmbiguous: false, readings: [] },
    feasibility: { verdict: "realistic", reasoning: "Fits the time available.", suggestedDeadline: null },
    regulatedAdvice: false,
    clarifyingQuestions: [],
    ...overrides,
  };
}

type Scenario = (today: string) => { intent: string; output: Out };
const defineScenarios = <T extends Record<string, Scenario>>(s: T): { [K in keyof T]: Scenario } => s;

export const SCENARIOS = defineScenarios({
  /** "I want to start a business in 90 days." Clear deadline, unclear business, unknown time and money. */
  business: (today: string) => ({
    intent: "I want to start a business in 90 days.",
    output: baseOutput({
      title: "Start a business in 90 days",
      scale: "multi_month",
      desiredOutcome: s("A registered business that is open and has made its first sale", "inferred"),
      motivation: s(null, "unknown"),
      successCriteria: [
        { description: "Business is legally registered", type: "boolean", metricTarget: null, metricUnit: null, metricComparator: null, source: "inferred" },
        { description: "First paying customer", type: "metric", metricTarget: 1, metricUnit: "customers", metricComparator: "gte", source: "inferred" },
      ],
      deadline: { date: addDays(today, 90), statedAs: "in 90 days", source: "stated" },
      effortEstimate: { lowHours: 120, highHours: 300, basis: "Registration, offer, first customers; part-time founder." },
      risks: [
        { description: "Spending the 90 days on setup instead of finding customers", likelihood: "high", impact: "high", mitigation: "Talk to customers in the first two weeks." },
      ],
      ambiguity: {
        isAmbiguous: true,
        readings: ["An online business selling a product", "A service business using your skills", "A local shop or food business"],
      },
      feasibility: { verdict: "ambitious", reasoning: "Possible for a simple service business.", suggestedDeadline: null },
      regulatedAdvice: true,
      clarifyingQuestions: [
        {
          field: "scope",
          question: "What kind of business do you have in mind?",
          whyItMatters: "A service, an online shop and a café need completely different first steps.",
          materiality: "plan_structure",
          options: ["A service using my skills", "An online shop", "A local shop or food business", "Not sure yet"],
          assumptionIfSkipped: "A service business using your existing skills, the fastest kind to start.",
        },
        {
          field: "availableTime",
          question: "How many hours a week can you put into this?",
          whyItMatters: "Decides whether 90 days is realistic and how the work is paced.",
          materiality: "schedule",
          options: ["Under 5", "5–10", "10–20", "Full time"],
          assumptionIfSkipped: "About 10 hours a week alongside other work.",
        },
        {
          field: "budget",
          question: "How much money can you put in to start?",
          whyItMatters: "Changes whether the plan relies on free tools or paid help.",
          materiality: "budget",
          options: ["Nothing", "Under $1,000", "$1,000–$10,000", "More"],
          assumptionIfSkipped: "Under $1,000, so the plan favours low-cost options.",
        },
        {
          field: "scope",
          question: "What should the business be called?",
          whyItMatters: "Needed for registration.",
          materiality: "minor",
          options: [],
          assumptionIfSkipped: "You'll choose a name during the registration step.",
        },
      ],
    }),
  }),

  /** "I need to find a new job." Incomplete: no role, no timeline. */
  job: () => ({
    intent: "I need to find a new job.",
    output: baseOutput({
      title: "Find a new job",
      scale: "multi_month",
      desiredOutcome: s("Accept an offer for a new job", "inferred"),
      successCriteria: [
        { description: "Signed offer letter", type: "artifact", metricTarget: null, metricUnit: null, metricComparator: null, source: "inferred" },
      ],
      effortEstimate: { lowHours: 40, highHours: 120, basis: "CV, applications, interviews over 2–4 months." },
      clarifyingQuestions: [
        {
          field: "scope",
          question: "What kind of role are you looking for?",
          whyItMatters: "Targets the CV, the companies and the skills to brush up on.",
          materiality: "scope",
          options: ["Same role, new company", "A step up", "A career change"],
          assumptionIfSkipped: "A similar role at a new company.",
        },
        {
          field: "deadline",
          question: "Is there a date you need to start by?",
          whyItMatters: "A hard date means applying wider and faster.",
          materiality: "schedule",
          options: ["Within a month", "In 2–3 months", "No rush"],
          assumptionIfSkipped: "Within about three months.",
        },
      ],
    }),
  }),

  /** "I want to learn Spanish." Ambiguous level; the model asks nothing itself. */
  spanish: () => ({
    intent: "I want to learn Spanish.",
    output: baseOutput({
      title: "Learn Spanish",
      scale: "multi_month",
      desiredOutcome: s("Speak Spanish", "inferred"),
      effortEstimate: { lowHours: 150, highHours: 600, basis: "A1 to B1 is roughly 300–600 hours." },
      ambiguity: { isAmbiguous: true, readings: ["Hold everyday conversations (B1)", "Pass an exam such as DELE", "Read and understand, not speak"] },
    }),
  }),

  /** "I want to plan a two-week trip to Japan." */
  japan: (today: string) => ({
    intent: "I want to plan a two-week trip to Japan.",
    output: baseOutput({
      title: "Plan a two-week trip to Japan",
      scale: "project",
      desiredOutcome: s("A booked two-week itinerary in Japan", "stated"),
      successCriteria: [
        { description: "Flights and all 13 nights booked", type: "boolean", metricTarget: null, metricUnit: null, metricComparator: null, source: "inferred" },
        { description: "Day-by-day itinerary", type: "artifact", metricTarget: null, metricUnit: null, metricComparator: null, source: "inferred" },
      ],
      constraints: [{ text: "Trip lasts two weeks", source: "stated" }],
      effortEstimate: { lowHours: 8, highHours: 20, basis: "Research, bookings and an itinerary." },
      clarifyingQuestions: [
        {
          field: "deadline",
          question: "When are you travelling?",
          whyItMatters: "Booking windows and seasons (cherry blossom, holidays) depend on it.",
          materiality: "schedule",
          options: ["In spring", "In summer", "In autumn", "Not decided"],
          assumptionIfSkipped: "Travel in about four months; bookings done within six weeks.",
        },
        {
          field: "budget",
          question: "Roughly what's your budget for the trip?",
          whyItMatters: "Decides hotels vs. ryokan, rail pass, and how many cities.",
          materiality: "budget",
          options: ["Under $3,000", "$3,000–$6,000", "Over $6,000"],
          assumptionIfSkipped: "A mid-range budget of about $4,000 per person.",
        },
      ],
      feasibility: { verdict: "realistic", reasoning: "Plenty of time to plan.", suggestedDeadline: addDays(today, 60) },
    }),
  }),

  /** "Renew my passport." A simple task: no questions. */
  simple: () => ({
    intent: "Renew my passport",
    output: baseOutput({
      title: "Renew my passport",
      scale: "simple_task",
      desiredOutcome: s("A valid new passport", "inferred"),
      successCriteria: [
        { description: "New passport received", type: "boolean", metricTarget: null, metricUnit: null, metricComparator: null, source: "inferred" },
      ],
      effortEstimate: { lowHours: 1, highHours: 3, basis: "Form, photo, submission." },
      clarifyingQuestions: [
        {
          field: "constraints",
          question: "Do you want the photo taken at a shop or at home?",
          whyItMatters: "Minor.",
          materiality: "minor",
          options: [],
          assumptionIfSkipped: "Photo taken at a shop.",
        },
      ],
    }),
  }),

  /** Unrealistic deadline: fluent Spanish in two weeks at an hour a week. */
  unrealistic: (today: string) => ({
    intent: "I want to be fluent in Spanish in two weeks. I have about an hour a week.",
    output: baseOutput({
      title: "Become fluent in Spanish",
      scale: "multi_month",
      desiredOutcome: s("Speak Spanish fluently", "stated"),
      successCriteria: [
        { description: "Reach C1 level", type: "boolean", metricTarget: null, metricUnit: null, metricComparator: null, source: "inferred" },
      ],
      deadline: { date: addDays(today, 14), statedAs: "in two weeks", source: "stated" },
      availableTime: { hoursPerWeek: 1, statedAs: "about an hour a week", source: "stated" },
      effortEstimate: { lowHours: 600, highHours: 1000, basis: "C1 takes many hundreds of hours." },
      feasibility: { verdict: "realistic", reasoning: "", suggestedDeadline: null },
    }),
  }),

  /** Conflicting constraints: zero budget but paid ads; more hours than setup allows. */
  conflicting: (today: string) => ({
    intent: "Launch my app next month with zero budget. I'll run paid ads for launch. I can work 30 hours a week on it.",
    output: baseOutput({
      title: "Launch my app",
      scale: "project",
      desiredOutcome: s("The app is live in the app stores", "stated"),
      successCriteria: [
        { description: "App published", type: "boolean", metricTarget: null, metricUnit: null, metricComparator: null, source: "inferred" },
      ],
      deadline: { date: addDays(today, 30), statedAs: "next month", source: "stated" },
      budget: { amount: 0, currency: "USD", statedAs: "zero budget", source: "stated" },
      availableTime: { hoursPerWeek: 30, statedAs: "30 hours a week", source: "stated" },
      constraints: [
        { text: "No budget", source: "stated" },
        { text: "Paid ads for launch", source: "stated" },
      ],
      effortEstimate: { lowHours: 40, highHours: 80, basis: "Final polish, store listing, launch." },
      conflicts: [
        {
          description: "Paid ads need money, but the budget is zero.",
          fields: ["budget", "constraints"],
          resolution: "Set a small ad budget, or launch with free channels instead.",
        },
      ],
    }),
  }),

  /** A deadline that has already passed. */
  pastDeadline: (today: string) => ({
    intent: "Finish my thesis by last Friday.",
    output: baseOutput({
      title: "Finish my thesis",
      scale: "project",
      desiredOutcome: s("Thesis submitted", "stated"),
      successCriteria: [
        { description: "Thesis submitted", type: "boolean", metricTarget: null, metricUnit: null, metricComparator: null, source: "stated" },
      ],
      deadline: { date: addDays(today, -3), statedAs: "by last Friday", source: "stated" },
      effortEstimate: { lowHours: 20, highHours: 60, basis: "Depends on how much is written." },
    }),
  }),

  /** Too vague to tell what the person wants. */
  vague: () => ({
    intent: "Sort my life out",
    output: baseOutput({
      title: "Sort my life out",
      scale: "multi_month",
      desiredOutcome: s(null, "unknown"),
      ambiguity: { isAmbiguous: true, readings: ["Get finances in order", "Get fitter and healthier", "Get on top of home and admin"] },
    }),
  }),
});

export type ScenarioName = keyof typeof SCENARIOS;
