import "server-only";
import type { Row, ViewRow } from "@/server/repo/types";
import type { Source } from "./source";

/**
 * Sample data for local preview mode (preview.ts). Rows have the exact database
 * shapes so the same mapping code runs; times are relative to the request so the
 * screens always look current. Never used outside `next dev` with UNBOUND_PREVIEW=1.
 */

const USER = "00000000-0000-4000-8000-00000000a11e";
const TZ = "America/New_York";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function buildPreviewData(now = new Date()) {
  const at = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString();
  const day = (days: number) => at(days * 24).slice(0, 10);
  // A local time of day on a day relative to today, in the preview time zone (UTC-5 in winter, close enough for a demo).
  const local = (days: number, hh: number, mm = 0) => {
    const d = new Date(now.getTime() + days * 86_400_000);
    const key = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
    return new Date(`${key}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00-05:00`).toISOString();
  };
  const base = { user_id: USER, created_at: at(-24 * 10), updated_at: at(-2) };

  const goal = (g: Partial<Row<"goals">> & Pick<Row<"goals">, "id" | "title">): Row<"goals"> => ({
    ...base,
    version: 1,
    description: null,
    desired_outcome: null,
    motivation: null,
    original_intent: null,
    target_date: null,
    priority: 3,
    status: "active",
    achieved_at: null,
    source: "manual",
    ...g,
  });
  const milestone = (
    m: Partial<Row<"milestones">> & Pick<Row<"milestones">, "id" | "title" | "goal_id" | "position">,
  ): Row<"milestones"> => ({
    ...base,
    version: 1,
    description: null,
    target_date: null,
    target_date_locked: false,
    status: "pending",
    risk: "on_track",
    completed_at: null,
    ...m,
  });
  const task = (t: Partial<Row<"tasks">> & Pick<Row<"tasks">, "id" | "title">): Row<"tasks"> => ({
    ...base,
    version: 3,
    goal_id: null,
    milestone_id: null,
    parent_task_id: null,
    wait_minutes: 0,
    due_locked: false,
    description: null,
    desired_outcome: null,
    definition_of_done: null,
    kind: "action",
    execution_owner: "human",
    priority: 3,
    status: "ready",
    estimated_human_minutes: null,
    estimated_ai_minutes: null,
    start_at: null,
    due_at: null,
    research_required: false,
    research_requirements: null,
    agent_instructions: null,
    energy: "medium",
    pending_approval_id: null,
    deferral_count: 0,
    started_at: null,
    completed_at: t.status === "done" ? at(-72) : null,
    created_by: "user",
    ...t,
  });
  const crit = (c: Partial<Row<"criteria">> & Pick<Row<"criteria">, "id" | "description" | "scope">): Row<"criteria"> => ({
    ...base,
    version: 1,
    goal_id: null,
    milestone_id: null,
    task_id: null,
    criterion_type: "boolean",
    metric_target: null,
    metric_unit: null,
    metric_comparator: null,
    verification_method: "self_attest",
    required: true,
    status: "unverified",
    ...c,
  });
  const run = (r: Partial<Row<"agent_runs">> & Pick<Row<"agent_runs">, "id" | "agent" | "status">): Row<"agent_runs"> => ({
    ...base,
    task_id: null,
    goal_id: null,
    criterion_id: null,
    trigger: "task.ready",
    idempotency_key: r.id,
    cancel_requested: false,
    budget: {},
    usage: {},
    result: null,
    error: null,
    provider: "anthropic",
    model: null,
    prompt_version: "v1",
    started_at: null,
    finished_at: null,
    ...r,
  });

  /* Goals ---------------------------------------------------------------- */
  const G10K = id(1);
  const GPOT = id(2);
  const GESP = id(3);
  const GBOOK = id(4);
  const goals = [
    goal({
      id: G10K,
      title: "Run my first 10K",
      desired_outcome: "Finish a 10 km race without walking.",
      motivation: "Prove to myself I can stick with something hard.",
      target_date: day(77),
      priority: 1,
    }),
    goal({
      id: GPOT,
      title: "Launch my pottery side business",
      desired_outcome: "Sell 20 pieces online to people I don't know.",
      target_date: day(190),
      priority: 2,
    }),
    goal({
      id: GESP,
      title: "Hold a 20-minute conversation in Spanish",
      desired_outcome: "Talk with a native speaker for 20 minutes without switching to English.",
      target_date: day(160),
      status: "planning",
      created_at: at(-3),
    }),
    goal({
      id: GBOOK,
      title: "Read 12 books this year",
      desired_outcome: "Finish 12 books by Dec 31.",
      status: "achieved",
      achieved_at: at(-24 * 6),
      priority: 4,
    }),
  ];

  /* Milestones ----------------------------------------------------------- */
  const M1 = id(11);
  const M2 = id(12);
  const M3 = id(13);
  const M4 = id(14);
  const P1 = id(15);
  const P2 = id(16);
  const milestones = [
    milestone({ id: M1, goal_id: G10K, position: 0, title: "Get set up", status: "done", target_date: day(-3), completed_at: at(-80) }),
    milestone({
      id: M2,
      goal_id: G10K,
      position: 1,
      title: "Run 5 km without stopping",
      description: "Build an easy aerobic base three times a week.",
      status: "in_progress",
      target_date: day(24),
    }),
    milestone({ id: M3, goal_id: G10K, position: 2, title: "Reach an 8 km long run", target_date: day(55) }),
    milestone({ id: M4, goal_id: G10K, position: 3, title: "Race day", target_date: day(77) }),
    milestone({
      id: P1,
      goal_id: GPOT,
      position: 0,
      title: "Confirm people want to buy",
      status: "in_progress",
      target_date: day(12),
      risk: "at_risk",
    }),
    milestone({ id: P2, goal_id: GPOT, position: 1, title: "Open the online shop", target_date: day(60) }),
  ];

  /* Tasks ---------------------------------------------------------------- */
  const T = (n: number) => id(100 + n);
  const tasks = [
    task({ id: T(1), goal_id: G10K, milestone_id: M1, title: "Get running shoes fitted", status: "done", definition_of_done: "Shoes bought after a gait check." }),
    task({
      id: T(2),
      goal_id: G10K,
      milestone_id: M1,
      title: "Find a beginner 8-week 10K plan for 3 runs a week",
      kind: "research",
      execution_owner: "ai",
      status: "awaiting_review",
      due_at: local(1, 18),
      estimated_ai_minutes: 20,
      estimated_human_minutes: 10,
      research_required: true,
      research_requirements: {
        question: "Which beginner 10K plans fit 3 runs a week over 8 weeks, and how do they compare?",
      },
      definition_of_done: "Two or three credible plans compared, with a recommendation and sources.",
      desired_outcome: "Pick a plan with confidence instead of guessing.",
    }),
    task({
      id: T(3),
      goal_id: G10K,
      milestone_id: M2,
      title: "Choose your training plan",
      definition_of_done: "One plan picked and its weeks added to your calendar.",
      estimated_human_minutes: 15,
      due_at: local(2, 20),
      priority: 2,
    }),
    task({
      id: T(4),
      goal_id: G10K,
      milestone_id: M2,
      title: "Easy run: 20 minutes",
      status: "scheduled",
      definition_of_done: "20 minutes at a pace where you can still talk. Log it.",
      estimated_human_minutes: 30,
      due_at: local(0, 21),
      priority: 2,
      energy: "high",
    }),
    task({
      id: T(5),
      goal_id: G10K,
      milestone_id: M4,
      title: "Find a 10K race near you in early March",
      kind: "research",
      execution_owner: "collaborative",
      status: "in_progress",
      due_at: local(4, 18),
      estimated_ai_minutes: 15,
      estimated_human_minutes: 10,
      definition_of_done: "A shortlist of 3 races with date, distance from home and price.",
    }),
    task({
      id: T(6),
      goal_id: G10K,
      milestone_id: M2,
      title: "Run with walk breaks: 25 minutes",
      status: "scheduled",
      estimated_human_minutes: 35,
      due_at: local(2, 21),
      definition_of_done: "25 minutes total, alternating 4 min running and 1 min walking.",
    }),
    task({
      id: T(7),
      goal_id: G10K,
      milestone_id: M2,
      title: "First 5 km run",
      estimated_human_minutes: 45,
      due_at: local(24, 12),
      definition_of_done: "5 km without stopping, any pace.",
    }),
    task({
      id: T(8),
      goal_id: G10K,
      milestone_id: M4,
      title: "Prepare a race-day checklist",
      kind: "draft",
      execution_owner: "ai",
      status: "ready",
      due_at: local(70, 12),
      definition_of_done: "A one-page checklist: kit, food, timing, warm-up.",
    }),
    task({
      id: T(9),
      goal_id: G10K,
      milestone_id: M4,
      title: "Register for the race",
      status: "ready",
      pending_approval_id: id(901),
      due_at: local(10, 18),
      definition_of_done: "Registration confirmed by email.",
    }),
    task({
      id: T(10),
      goal_id: GPOT,
      milestone_id: P1,
      title: "Interview 5 potential customers",
      status: "in_progress",
      due_at: local(3, 18),
      estimated_human_minutes: 150,
      priority: 1,
      definition_of_done: "Notes from 5 conversations with people who buy handmade ceramics.",
      started_at: at(-30),
    }),
    task({
      id: T(11),
      goal_id: GPOT,
      milestone_id: P1,
      title: "Summarize what customers said",
      kind: "draft",
      execution_owner: "ai",
      status: "ready",
      due_at: local(5, 18),
      definition_of_done: "Top 3 buying reasons and price expectations, quoted from your notes.",
    }),
    task({
      id: T(12),
      goal_id: GPOT,
      milestone_id: P2,
      title: "Compare online shop platforms",
      kind: "research",
      execution_owner: "ai",
      status: "ready",
      due_at: local(9, 18),
      definition_of_done: "Fees, setup effort and audience compared for 3 platforms.",
    }),
    task({
      id: T(13),
      goal_id: GPOT,
      milestone_id: P2,
      title: "Photograph your first 10 pieces",
      status: "ready",
      estimated_human_minutes: 90,
      due_at: local(14, 18),
      energy: "low",
      definition_of_done: "10 well-lit photos per listing standards.",
    }),
  ];
  const dependencies: Row<"task_dependencies">[] = [
    [T(2), T(3)],
    [T(4), T(7)],
    [T(6), T(7)],
    [T(10), T(11)],
    [T(5), T(9)],
  ].map(([p, s], i) => ({ id: id(500 + i), user_id: USER, predecessor_id: p, successor_id: s, created_at: base.created_at }));

  const done = new Set(tasks.filter((t) => t.status === "done").map((t) => t.id));
  const readiness: ViewRow<"task_readiness">[] = tasks.map((t) => {
    const unmet = dependencies.filter((d) => d.successor_id === t.id && !done.has(d.predecessor_id)).length;
    return {
      task_id: t.id,
      user_id: USER,
      status: t.status,
      unmet_predecessor_count: unmet,
      is_actionable: ["ready", "scheduled"].includes(t.status) && unmet === 0,
      is_blocked: !["done", "cancelled"].includes(t.status) && unmet > 0,
    };
  });

  /* Criteria ------------------------------------------------------------- */
  const criteria = [
    crit({
      id: id(201),
      scope: "goal",
      goal_id: G10K,
      description: "Run 10 km in one go",
      criterion_type: "metric",
      metric_target: 10,
      metric_unit: "km",
      metric_comparator: "gte",
      verification_method: "metric",
    }),
    crit({ id: id(202), scope: "goal", goal_id: G10K, description: "Doctor's OK to start training", status: "verified" }),
    crit({ id: id(203), scope: "goal", goal_id: G10K, description: "Finish an official race", verification_method: "evidence" }),
    crit({ id: id(204), scope: "milestone", milestone_id: M2, description: "Log a 5 km run without walking", verification_method: "evidence" }),
    crit({ id: id(205), scope: "task", task_id: T(4), description: "Run logged with time and how it felt" }),
    crit({ id: id(206), scope: "task", task_id: T(2), description: "At least 2 plans compared with sources", status: "pending_verification" }),
    crit({ id: id(207), scope: "goal", goal_id: GPOT, description: "20 pieces sold to strangers", criterion_type: "metric", metric_target: 20, metric_unit: "sales", metric_comparator: "gte", verification_method: "metric" }),
    crit({ id: id(208), scope: "goal", goal_id: GPOT, description: "Shop is live and taking orders", status: "unverified" }),
    crit({ id: id(209), scope: "goal", goal_id: GBOOK, description: "12 books finished", status: "verified" }),
  ];

  /* Agent work ----------------------------------------------------------- */
  const R1 = id(301);
  const R2 = id(302);
  const R3 = id(303);
  const R4 = id(304);
  const agentRuns = [
    run({ id: R2, agent: "researcher", status: "running", task_id: T(5), started_at: at(-0.2), created_at: at(-0.2) }),
    run({
      id: R4,
      agent: "planner",
      status: "succeeded",
      goal_id: GESP,
      trigger: "goal.intake_completed",
      started_at: at(-1.2),
      finished_at: at(-1),
      created_at: at(-1.2),
      result: { summary: "4 milestones and 14 tasks over 22 weeks, built around 3 short sessions a week." },
    }),
    run({
      id: R1,
      agent: "researcher",
      status: "succeeded",
      task_id: T(2),
      started_at: at(-3.4),
      finished_at: at(-3),
      created_at: at(-3.4),
      result: { summary: "Compared 3 plans. Recommends a run/walk plan that builds to 10 km in week 8." },
    }),
    run({
      id: R3,
      agent: "researcher",
      status: "failed",
      task_id: T(12),
      started_at: at(-20),
      finished_at: at(-19.8),
      created_at: at(-20),
      error: { message: "The search service didn’t respond. UNBOUND will retry tonight, or you can retry now." },
    }),
  ];
  const step = (run: string, seq: number, label: string, hoursAgo: number, ok = true): Row<"agent_actions"> => ({
    id: id(400 + seq + (run === R1 ? 0 : 50)),
    user_id: USER,
    agent_run_id: run,
    seq,
    action_type: "tool_call",
    tool_name: "web_search",
    permission_class: "read",
    input: {},
    output_summary: { label },
    status: ok ? "ok" : "error",
    tokens_in: 0,
    tokens_out: 0,
    cost_usd: 0,
    latency_ms: 0,
    created_at: at(-hoursAgo),
  });
  const agentActions = [
    step(R1, 0, "Searched for beginner 10K plans with 3 runs a week", 3.35),
    step(R1, 1, "Read 7 sources, kept 4", 3.25),
    step(R1, 2, "Compared weekly load and long-run progression", 3.15),
    step(R1, 3, "Wrote a report with a recommendation", 3.05),
    step(R2, 0, "Searching race calendars near you", 0.15),
    step(R2, 1, "Checking dates against your target", 0.05),
  ];

  const approvals: Row<"approval_requests">[] = [
    {
      ...base,
      id: id(902),
      version: 1,
      action_type: "apply_plan",
      target_type: "goal",
      target_id: GESP,
      target_version: 1,
      payload: {},
      edited_payload: null,
      diff: [
        { summary: "4 milestones: basics, everyday phrases, listening, first conversation" },
        { summary: "14 tasks, 9 for you and 5 for UNBOUND" },
        { summary: "3 sessions a week, about 25 minutes each" },
      ],
      rationale: "Built from your answers: 3 short sessions a week fit your evenings, and you learn best by speaking early.",
      risk_level: "medium",
      requested_by: "agent:planner",
      agent_run_id: R4,
      status: "pending",
      expires_at: at(24 * 7 - 1),
      decided_at: null,
      created_at: at(-1),
    },
    {
      ...base,
      id: id(903),
      version: 1,
      action_type: "change_target_date",
      target_type: "milestone",
      target_id: P2,
      target_version: 1,
      payload: {},
      edited_payload: null,
      diff: [{ summary: `Target moves from ${day(60)} to ${day(74)}` }],
      rationale: "Customer interviews are running late, and the shop setup depends on what you learn from them.",
      risk_level: "low",
      requested_by: "agent:replanner",
      agent_run_id: null,
      status: "pending",
      expires_at: at(24 * 4),
      decided_at: null,
      created_at: at(-5),
    },
    {
      ...base,
      id: id(901),
      version: 1,
      action_type: "assign_to_ai",
      target_type: "task",
      target_id: T(9),
      target_version: 3,
      payload: {},
      edited_payload: null,
      diff: [{ summary: "UNBOUND fills in the registration form for you to submit" }],
      rationale: "Registration is mostly copying details you already gave. You would only review and pay.",
      risk_level: "low",
      requested_by: "system",
      agent_run_id: null,
      status: "pending",
      expires_at: at(24 * 6),
      decided_at: null,
      created_at: at(-26),
    },
  ];

  const artifacts: Row<"task_artifacts">[] = [
    {
      ...base,
      id: id(601),
      task_id: T(2),
      agent_run_id: R1,
      artifact_type: "research_report",
      title: "Beginner 10K plans compared",
      content_md: [
        "## Recommendation",
        "Start with a run/walk plan that adds about 10% a week and reaches a 10 km long run in week 8. It fits three runs a week and leaves rest days between runs.",
        "",
        "## Plans compared",
        "- **Run/walk 8-week plan**: starts at 20 minutes, gentle progression, one long run a week.",
        "- **Couch-to-10K extension**: assumes you can already run 5 km; too steep for week 1.",
        "- **Time-based plan**: runs measured in minutes, not distance; good if you dislike tracking pace.",
        "",
        "## Things to watch",
        "Keep easy runs conversational. If a week felt hard, repeat it rather than pushing on.",
      ].join("\n"),
      data: { summary: "Recommends a run/walk plan that reaches a 10 km long run in week 8, with three runs a week." },
      status: "draft",
      created_at: at(-3),
    },
  ];

  const resources: Row<"task_resources">[] = [
    {
      ...base,
      id: id(701),
      task_id: T(2),
      resource_type: "source",
      title: "Beginner 10K training principles",
      url: "https://example.org/running/beginner-10k",
      storage_path: null,
      content: null,
      added_by: "agent:researcher",
      agent_run_id: R1,
      fetched_at: at(-3.2),
      excluded: false,
      exclusion_reason: null,
    },
    {
      ...base,
      id: id(702),
      task_id: T(2),
      resource_type: "source",
      title: "How fast should beginners increase mileage?",
      url: "https://example.org/sports-medicine/mileage",
      storage_path: null,
      content: null,
      added_by: "agent:researcher",
      agent_run_id: R1,
      fetched_at: at(-3.2),
      excluded: false,
      exclusion_reason: null,
    },
    {
      ...base,
      id: id(703),
      task_id: T(2),
      resource_type: "note",
      title: "Your constraint",
      url: null,
      storage_path: null,
      content: "Mornings before work only, Tuesday, Thursday and Saturday.",
      added_by: "user",
      agent_run_id: null,
      fetched_at: null,
      excluded: false,
      exclusion_reason: null,
    },
  ];

  const C1 = id(801);
  const C2 = id(802);
  const conversations: Row<"conversations">[] = [
    { ...base, id: C1, goal_id: GESP, task_id: null, kind: "goal_intake", title: "Spanish conversation goal", updated_at: at(-1) },
    { ...base, id: C2, goal_id: G10K, task_id: null, kind: "coaching", title: "Fitting runs into busy weeks", updated_at: at(-26) },
  ];
  const msg = (conv: string, n: number, role: "user" | "assistant", content: string, hoursAgo: number): Row<"messages"> => ({
    id: id(850 + n),
    user_id: USER,
    conversation_id: conv,
    role,
    content,
    metadata: {},
    agent_run_id: null,
    created_at: at(-hoursAgo),
  });
  const messages = [
    msg(C1, 1, "user", "I want to be able to have a real conversation in Spanish by the summer.", 1.6),
    msg(
      C1,
      2,
      "assistant",
      "Good goal. Three quick questions so the plan fits you:\n\n1. Where are you starting from: none, some school Spanish, or you can get by?\n2. How much time can you give it each week?\n3. What would “a real conversation” look like for you?",
      1.58,
    ),
    msg(C1, 3, "user", "Some school Spanish. About an hour a week, in short sessions. I'd like to chat with a native speaker for 20 minutes without switching to English.", 1.4),
    msg(
      C1,
      4,
      "assistant",
      "That's specific enough to measure. I drafted a plan: 4 milestones over about 22 weeks, three 20 to 25 minute sessions a week, and speaking practice from week 3. It's waiting for your approval in the inbox. Nothing changes until you approve it.",
      1,
    ),
    msg(C2, 5, "user", "Some weeks I can't do three runs. What should I do?", 26.2),
    msg(
      C2,
      6,
      "assistant",
      "Keep the long run and drop one easy run. If you miss two weeks, repeat the last week you finished instead of jumping ahead. I'll suggest a new schedule when that happens, and you decide.",
      26,
    ),
  ];

  const schedules: Row<"task_schedules">[] = [
    [T(4), 0, 7, 0, 30],
    [T(2), 0, 12, 30, 15],
    [T(10), 1, 18, 0, 60],
    [T(6), 2, 7, 0, 35],
    [T(3), 2, 20, 0, 15],
    [T(10), 3, 18, 30, 60],
    [T(13), 5, 10, 0, 90],
  ].map(([task, d, h, m, len], i) => {
    const starts = local(d as number, h as number, m as number);
    return {
      ...base,
      id: id(950 + i),
      task_id: task as string,
      starts_at: starts,
      ends_at: new Date(Date.parse(starts) + (len as number) * 60_000).toISOString(),
      block_type: task === T(2) ? "review" : "work",
      pinned: false,
      schedule_run_id: null,
      status: "planned",
    };
  });

  return {
    goals,
    milestones,
    tasks,
    dependencies,
    readiness,
    criteria,
    agentRuns,
    agentActions,
    approvals,
    artifacts,
    resources,
    conversations,
    messages,
    schedules,
  };
}

export function previewSource(scenario: "sample" | "empty" | "error" = "sample"): Source {
  const full = buildPreviewData();
  const d: typeof full =
    scenario === "sample"
      ? full
      : (Object.fromEntries(Object.keys(full).map((k) => [k, []])) as unknown as typeof full);
  const ok = <T>(v: T): Promise<T> =>
    scenario === "error" ? Promise.reject(new Error("Preview: simulated failure to load data.")) : Promise.resolve(v);
  return {
    // The account always loads, so the shell renders and only page content fails in the "error" scenario.
    account: () => Promise.resolve({
        userLabel: "alex@example.com",
        displayName: "Alex",
        timezone: TZ,
        objectives: ["Run my first 10K", "Launch my pottery side business", "Learn conversational Spanish"],
      }),
    goals: () => ok(d.goals),
    milestones: () => ok(d.milestones),
    tasks: () => ok(d.tasks),
    readiness: () => ok(d.readiness),
    dependencies: () => ok(d.dependencies),
    criteria: () => ok(d.criteria),
    agentRuns: () => ok(d.agentRuns),
    agentActions: (ids) => ok(d.agentActions.filter((a) => ids.includes(a.agent_run_id))),
    pendingApprovals: () => ok(d.approvals),
    resources: (taskId) => ok(d.resources.filter((r) => r.task_id === taskId)),
    artifacts: () => ok(d.artifacts),
    conversations: () => ok(d.conversations),
    messages: (c) => ok(d.messages.filter((m) => m.conversation_id === c)),
    schedules: (from, to) => ok(d.schedules.filter((s) => s.starts_at >= from && s.starts_at < to)),
  };
}
