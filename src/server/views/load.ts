import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { addDaysKey, dayKey, weekStartKey } from "@/lib/format";
import type {
  AgentName,
  AgentRunItem,
  ApprovalAction,
  ApprovalItem,
  Artifact,
  AssistantData,
  Criterion,
  GoalSummary,
  GoalWorkspace,
  InboxData,
  MilestoneView,
  Ref,
  ReviewItem,
  RunStatus,
  ShellData,
  TaskItem,
  TaskWorkspace,
  TimelineData,
  TimelineEntry,
  TodayData,
} from "@/lib/view-models";
import { countByState, deriveWorkState, rankNextActions, type ExecutionOwner, type TaskStatus } from "@/lib/work-state";
import type { Json } from "@/lib/database.types";
import type { Row } from "@/server/repo/types";
import { logger } from "@/server/logger";
import { titleFromIntent } from "@/server/workspace/schemas";
import { isPreviewMode } from "./preview";
import { getSource } from "./source";

/* ------------------------------------------------------------------------- */
/* Shared graph of goals, milestones, tasks and readiness                     */
/* ------------------------------------------------------------------------- */

const ACTIVE_RUN: RunStatus[] = ["queued", "running"];

const getGraph = cache(async () => {
  const s = await getSource();
  const [goals, milestones, tasks, readiness, deps, runs] = await Promise.all([
    s.goals(),
    s.milestones(),
    s.tasks(),
    s.readiness(),
    s.dependencies(),
    s.agentRuns(),
  ]);
  const goalById = new Map(goals.map((g) => [g.id, g]));
  const milestoneById = new Map(milestones.map((m) => [m.id, m]));
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const blocked = new Set(readiness.filter((r) => r.is_blocked).map((r) => r.task_id));
  const agentActive = new Set(
    runs.filter((r) => r.task_id && ACTIVE_RUN.includes(r.status as RunStatus)).map((r) => r.task_id as string),
  );
  const preds = new Map<string, string[]>();
  const succs = new Map<string, string[]>();
  for (const d of deps) {
    (preds.get(d.successor_id) ?? preds.set(d.successor_id, []).get(d.successor_id)!).push(d.predecessor_id);
    (succs.get(d.predecessor_id) ?? succs.set(d.predecessor_id, []).get(d.predecessor_id)!).push(d.successor_id);
  }

  const ref = (id: string): Ref | null => {
    const t = taskById.get(id);
    return t ? { id: t.id, title: t.title } : null;
  };

  const toItem = (t: Row<"tasks">): TaskItem => {
    const goal = t.goal_id ? goalById.get(t.goal_id) : undefined;
    const ms = t.milestone_id ? milestoneById.get(t.milestone_id) : undefined;
    return {
      id: t.id,
      title: t.title,
      state: deriveWorkState({
        status: t.status as TaskStatus,
        executionOwner: t.execution_owner as ExecutionOwner,
        pendingApprovalId: t.pending_approval_id,
        isBlocked: blocked.has(t.id),
        agentActive: agentActive.has(t.id),
      }),
      status: t.status as TaskStatus,
      owner: t.execution_owner as ExecutionOwner,
      kind: t.kind as TaskItem["kind"],
      version: t.version,
      goal: goal ? { id: goal.id, title: goal.title } : null,
      milestone: ms ? { id: ms.id, title: ms.title } : null,
      dueAt: t.due_at,
      estimateMinutes: t.estimated_human_minutes ?? t.estimated_ai_minutes,
      priority: t.priority,
      definitionOfDone: t.definition_of_done,
      waitingOn: (preds.get(t.id) ?? [])
        .filter((id) => taskById.get(id)?.status !== "done")
        .map(ref)
        .filter((r): r is Ref => r !== null),
      unlocks: (succs.get(t.id) ?? []).map(ref).filter((r): r is Ref => r !== null),
    };
  };

  const items = tasks.map(toItem);
  const itemById = new Map(items.map((i) => [i.id, i]));
  return { goals, milestones, tasks, taskById, goalById, milestoneById, items, itemById, runs, succs };
});

function rank(items: TaskItem[], graph: Awaited<ReturnType<typeof getGraph>>, now: Date): TaskItem[] {
  const rankable = items.map((i) => {
    const row = graph.taskById.get(i.id)!;
    return {
      id: i.id,
      state: i.state,
      status: i.status,
      dueAt: i.dueAt,
      priority: i.priority,
      goalPriority: row.goal_id ? (graph.goalById.get(row.goal_id)?.priority ?? 3) : 3,
      unlocks: i.unlocks.length,
      deferrals: row.deferral_count,
      estimateMinutes: i.estimateMinutes,
    };
  });
  return rankNextActions(rankable, now).map((r) => graph.itemById.get(r.id)!);
}

/* ------------------------------------------------------------------------- */
/* Agent runs, approvals, reviews                                             */
/* ------------------------------------------------------------------------- */

const AGENT_LABEL: Record<AgentName, string> = {
  planner: "Planner",
  researcher: "Researcher",
  drafter: "Writer",
  replanner: "Planner",
  verifier: "Verifier",
};

function jsonString(j: Json | null | undefined, key: string): string | null {
  if (j && typeof j === "object" && !Array.isArray(j)) {
    const v = (j as Record<string, Json | undefined>)[key];
    return typeof v === "string" && v.trim() ? v : null;
  }
  return null;
}

function runHeadline(agent: AgentName, status: RunStatus, subject: string | null): string {
  const s = subject ? `“${subject}”` : "your plan";
  const verb: Record<AgentName, [string, string]> = {
    planner: ["Drafting a plan for", "Drafted a plan for"],
    replanner: ["Reworking the plan for", "Proposed changes to"],
    researcher: ["Researching", "Finished researching"],
    drafter: ["Writing a draft for", "Wrote a draft for"],
    verifier: ["Checking evidence for", "Checked evidence for"],
  };
  switch (status) {
    case "queued":
      return `Will start on ${s}`;
    case "running":
      return `${verb[agent][0]} ${s}`;
    case "succeeded":
      return `${verb[agent][1]} ${s}`;
    case "partial":
      return `Partly finished ${s}`;
    case "failed":
      return `Couldn’t finish ${s}`;
    case "cancelled":
      return `Stopped work on ${s}`;
  }
}

async function toRunItems(runs: Row<"agent_runs">[], withSteps: boolean): Promise<AgentRunItem[]> {
  const graph = await getGraph();
  const actions = withSteps ? await (await getSource()).agentActions(runs.map((r) => r.id)) : [];
  return runs.map((r) => {
    const agent = r.agent as AgentName;
    const status = r.status as RunStatus;
    const task = r.task_id ? graph.taskById.get(r.task_id) : undefined;
    const goalId = r.goal_id ?? task?.goal_id ?? null;
    const goal = goalId ? graph.goalById.get(goalId) : undefined;
    return {
      id: r.id,
      agent,
      status,
      task: task ? { id: task.id, title: task.title } : null,
      goal: goal ? { id: goal.id, title: goal.title } : null,
      headline: runHeadline(agent, status, task?.title ?? goal?.title ?? null),
      detail:
        status === "failed" || status === "partial"
          ? (jsonString(r.error, "message") ?? jsonString(r.result, "summary"))
          : jsonString(r.result, "summary"),
      at: r.finished_at ?? r.started_at ?? r.created_at,
      steps: actions
        .filter((a) => a.agent_run_id === r.id)
        .map((a) => ({
          label: jsonString(a.output_summary, "label") ?? a.tool_name ?? a.action_type.replace("_", " "),
          ok: a.status === "ok",
          at: a.created_at,
        })),
    };
  });
}

const APPROVAL_TITLE: Record<ApprovalAction, string> = {
  apply_plan: "Approve the plan for",
  apply_replan: "Approve plan changes for",
  change_target_date: "Move the target date of",
  bulk_cancel: "Cancel several tasks in",
  waive_criterion: "Waive a requirement in",
  accept_ai_verification: "Accept UNBOUND’s check of",
  assign_to_ai: "Let UNBOUND take over",
  create_subtasks: "Add steps to",
};

function approvalItem(a: Row<"approval_requests">, graph: Awaited<ReturnType<typeof getGraph>>): ApprovalItem {
  const action = a.action_type as ApprovalAction;
  let label = "an item";
  let href: string | null = null;
  if (a.target_type === "goal") {
    const g = graph.goalById.get(a.target_id);
    if (g) [label, href] = [g.title, `/goals/${g.id}`];
  } else if (a.target_type === "milestone") {
    const m = graph.milestoneById.get(a.target_id);
    if (m) [label, href] = [m.title, `/goals/${m.goal_id}#m-${m.id}`];
  } else if (a.target_type === "task") {
    const t = graph.taskById.get(a.target_id);
    if (t) [label, href] = [t.title, `/tasks/${t.id}`];
  } else if (a.target_type === "criterion") {
    label = "a completion requirement";
  }
  const changes = Array.isArray(a.diff)
    ? a.diff
        .map((d) => (typeof d === "string" ? d : (jsonString(d, "summary") ?? jsonString(d, "label"))))
        .filter((x): x is string => !!x)
    : [];
  const agent = a.requested_by.startsWith("agent:") ? (a.requested_by.slice(6) as AgentName) : null;
  return {
    id: a.id,
    version: a.version,
    action,
    title: `${APPROVAL_TITLE[action] ?? "Decide on"} “${label}”`,
    rationale: a.rationale,
    changes,
    risk: a.risk_level as ApprovalItem["risk"],
    requestedBy: agent ? (AGENT_LABEL[agent] ?? "UNBOUND") : "UNBOUND",
    createdAt: a.created_at,
    expiresAt: a.expires_at,
    href,
    canDecide: false,
  };
}

function artifactSummary(a: Row<"task_artifacts">): string {
  const fromData = jsonString(a.data, "summary");
  if (fromData) return fromData;
  const firstPara = a.content_md
    .split(/\n\s*\n/)
    .map((p) => p.replace(/^#+\s.*$/gm, "").trim())
    .find(Boolean);
  return firstPara ? firstPara.slice(0, 280) : "";
}

export const loadInbox = cache(async (): Promise<InboxData> => {
  const s = await getSource();
  const [graph, pending, artifacts] = await Promise.all([getGraph(), s.pendingApprovals(), s.artifacts()]);
  const reviews: ReviewItem[] = graph.tasks
    .filter((t) => t.status === "awaiting_review")
    .map((t) => {
      const art = artifacts.find((a) => a.task_id === t.id && a.status === "draft");
      return {
        taskId: t.id,
        taskVersion: t.version,
        title: t.title,
        goalTitle: t.goal_id ? (graph.goalById.get(t.goal_id)?.title ?? null) : null,
        summary: art ? artifactSummary(art) : null,
        readyAt: art?.created_at ?? t.updated_at,
      };
    });
  return { approvals: pending.map((a) => approvalItem(a, graph)), reviews };
});

/* ------------------------------------------------------------------------- */
/* Screens                                                                    */
/* ------------------------------------------------------------------------- */

export const loadShell = cache(async (): Promise<ShellData> => {
  const s = await getSource();
  const account = await s.account();
  // The shell must survive a failed inbox read, so navigation keeps working and the
  // page's own error boundary can explain the problem.
  let inbox: InboxData;
  let inboxFailed = false;
  try {
    inbox = await loadInbox();
  } catch (err) {
    logger.warn({ err }, "inbox unavailable");
    inbox = { approvals: [], reviews: [] };
    inboxFailed = true;
  }
  return { userLabel: account.userLabel, timezone: account.timezone, inbox, inboxFailed, preview: isPreviewMode() };
});

export async function loadTimezone(): Promise<string> {
  return (await (await getSource()).account()).timezone;
}

export async function loadToday(now = new Date()): Promise<TodayData> {
  const s = await getSource();
  const [account, graph, inbox] = await Promise.all([s.account(), getGraph(), loadInbox()]);
  const open = graph.items.filter((i) => i.state !== "done");
  const ranked = rank(open, graph, now);
  const [next = null, ...rest] = ranked;
  const alsoToday = rest.slice(0, 4);
  const shown = new Set([next?.id, ...alsoToday.map((t) => t.id)]);
  const weekAhead = now.getTime() + 7 * 86_400_000;
  const upcoming = open
    .filter((t) => t.dueAt && new Date(t.dueAt).getTime() <= weekAhead && !shown.has(t.id))
    .sort((a, b) => a.dueAt!.localeCompare(b.dueAt!))
    .slice(0, 6);

  const dayAgo = now.getTime() - 48 * 3_600_000;
  const recentRuns = graph.runs
    .filter((r) => ACTIVE_RUN.includes(r.status as RunStatus) || new Date(r.finished_at ?? r.created_at).getTime() >= dayAgo)
    .sort((a, b) => Number(ACTIVE_RUN.includes(b.status as RunStatus)) - Number(ACTIVE_RUN.includes(a.status as RunStatus)))
    .slice(0, 5);

  return {
    displayName: account.displayName,
    hasGoals: graph.goals.some((g) => g.status !== "abandoned"),
    suggestions: account.objectives.filter(
      (o) => !graph.goals.some((g) => g.title.toLowerCase() === titleFromIntent(o).toLowerCase()),
    ),
    next,
    alsoToday,
    upcoming,
    aiUpdates: await toRunItems(recentRuns, false),
    inbox,
  };
}

function criterion(c: Row<"criteria">): Criterion {
  return {
    id: c.id,
    description: c.description,
    status: c.status as Criterion["status"],
    method: c.verification_method as Criterion["method"],
    required: c.required,
  };
}

function progressOf(criteria: Row<"criteria">[]) {
  const counted = criteria.filter((c) => c.required && c.status !== "waived");
  return { verified: counted.filter((c) => c.status === "verified").length, total: counted.length };
}

async function goalSummaries(): Promise<GoalSummary[]> {
  const s = await getSource();
  const [graph, criteria] = await Promise.all([getGraph(), s.criteria()]);
  return graph.goals
    .filter((g) => g.status !== "abandoned")
    .map((g) => {
      const next = graph.milestones
        .filter((m) => m.goal_id === g.id && (m.status === "pending" || m.status === "in_progress"))
        .sort((a, b) => a.position - b.position)[0];
      return {
        id: g.id,
        title: g.title,
        outcome: g.desired_outcome,
        status: g.status as GoalSummary["status"],
        targetDate: g.target_date,
        progress: progressOf(criteria.filter((c) => c.goal_id === g.id)),
        counts: countByState(graph.items.filter((i) => i.goal?.id === g.id)),
        nextMilestone: next
          ? { title: next.title, targetDate: next.target_date, risk: next.risk as "on_track" | "at_risk" | "late" }
          : null,
      };
    });
}

export const loadGoals = goalSummaries;

export async function loadGoalWorkspace(goalId: string, now = new Date()): Promise<GoalWorkspace> {
  const s = await getSource();
  const [graph, criteria, summaries, inbox] = await Promise.all([getGraph(), s.criteria(), goalSummaries(), loadInbox()]);
  const g = graph.goalById.get(goalId);
  const summary = summaries.find((x) => x.id === goalId);
  if (!g || !summary) notFound();

  const goalItems = graph.items.filter((i) => i.goal?.id === goalId && !graph.taskById.get(i.id)!.parent_task_id);
  const milestones: MilestoneView[] = graph.milestones
    .filter((m) => m.goal_id === goalId && m.status !== "cancelled")
    .sort((a, b) => a.position - b.position)
    .map((m) => ({
      id: m.id,
      title: m.title,
      description: m.description,
      targetDate: m.target_date,
      status: m.status as MilestoneView["status"],
      risk: m.risk as MilestoneView["risk"],
      tasks: goalItems.filter((i) => i.milestone?.id === m.id),
      criteria: criteria.filter((c) => c.milestone_id === m.id).map(criterion),
    }));
  const taskIds = new Set(graph.items.filter((i) => i.goal?.id === goalId).map((i) => i.id));
  const runs = graph.runs.filter((r) => r.goal_id === goalId || (r.task_id && taskIds.has(r.task_id))).slice(0, 6);
  const milestoneIds = new Set(milestones.map((m) => m.id));
  const approvals = inbox.approvals.filter(
    (a) => a.href?.startsWith(`/goals/${goalId}`) || [...taskIds, ...milestoneIds].some((id) => a.href?.includes(id)),
  );

  return {
    goal: { ...summary, motivation: g.motivation, originalIntent: g.original_intent, version: g.version },
    criteria: criteria.filter((c) => c.goal_id === goalId).map(criterion),
    milestones,
    looseTasks: goalItems.filter((i) => !i.milestone),
    nextActions: rank(
      goalItems.filter((i) => i.state !== "done"),
      graph,
      now,
    ).slice(0, 3),
    runs: await toRunItems(runs, false),
    approvals,
  };
}

export async function loadTaskWorkspace(taskId: string): Promise<TaskWorkspace> {
  const s = await getSource();
  const graph = await getGraph();
  const row = graph.taskById.get(taskId);
  const item = graph.itemById.get(taskId);
  if (!row || !item) notFound();
  const [criteria, resources, artifacts, inbox] = await Promise.all([
    s.criteria(),
    s.resources(taskId),
    s.artifacts(),
    loadInbox(),
  ]);
  const research = row.research_requirements;
  return {
    task: {
      ...item,
      description: row.description,
      desiredOutcome: row.desired_outcome,
      researchQuestion: row.research_required ? jsonString(research, "question") : null,
      energy: row.energy as "low" | "medium" | "high",
      startAt: row.start_at,
    },
    criteria: criteria.filter((c) => c.task_id === taskId).map(criterion),
    subtasks: graph.items.filter((i) => graph.taskById.get(i.id)!.parent_task_id === taskId),
    resources: resources.map((r) => ({
      id: r.id,
      type: r.resource_type as TaskWorkspace["resources"][number]["type"],
      title: r.title,
      url: r.url,
      note: r.content,
      addedByAi: r.added_by.startsWith("agent:"),
    })),
    artifacts: artifacts
      .filter((a) => a.task_id === taskId)
      .map(
        (a): Artifact => ({
          id: a.id,
          type: a.artifact_type as Artifact["type"],
          title: a.title,
          status: a.status as Artifact["status"],
          summary: artifactSummary(a),
          body: a.content_md,
          createdAt: a.created_at,
        }),
      ),
    runs: await toRunItems(
      graph.runs.filter((r) => r.task_id === taskId),
      true,
    ),
    approval: inbox.approvals.find((a) => a.id === row.pending_approval_id || a.href === `/tasks/${taskId}`) ?? null,
  };
}

export async function loadAssistant(conversationId?: string): Promise<AssistantData> {
  const s = await getSource();
  const [graph, conversations] = await Promise.all([getGraph(), s.conversations()]);
  const list = conversations.map((c) => {
    const goal = c.goal_id ? graph.goalById.get(c.goal_id) : undefined;
    return {
      id: c.id,
      title: c.title ?? goal?.title ?? "Conversation",
      kind: c.kind as AssistantData["conversations"][number]["kind"],
      goal: goal ? { id: goal.id, title: goal.title } : null,
      updatedAt: c.updated_at,
    };
  });
  const active = (conversationId ? list.find((c) => c.id === conversationId) : list[0]) ?? null;
  const messages = active ? await s.messages(active.id) : [];
  const runs = graph.runs.slice(0, 20);
  return {
    conversations: list,
    active,
    messages: messages.map((m) => ({
      id: m.id,
      role: m.role as "user" | "assistant" | "system",
      content: m.content,
      createdAt: m.created_at,
    })),
    runs: await toRunItems(runs, false),
    // The model connection arrives with M3 (docs/ROADMAP.md). Until then nothing
    // pretends to answer: messages are saved and the screen says so.
    connected: isPreviewMode(),
  };
}

export async function loadTimeline(week: string | undefined, now = new Date()): Promise<TimelineData> {
  const s = await getSource();
  const [account, graph] = await Promise.all([s.account(), getGraph()]);
  const tz = account.timezone;
  const weekStart = week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? weekStartKey(new Date(week + "T12:00:00Z"), "UTC") : weekStartKey(now, tz);
  const keys = Array.from({ length: 7 }, (_, i) => addDaysKey(weekStart, i));
  // Query a day of margin on each side, then bucket by the user's local day.
  const schedules = await s.schedules(
    new Date(Date.parse(weekStart + "T00:00:00Z") - 86_400_000).toISOString(),
    new Date(Date.parse(addDaysKey(weekStart, 8) + "T00:00:00Z")).toISOString(),
  );

  const entries: TimelineEntry[] = [];
  for (const b of schedules) {
    const task = graph.itemById.get(b.task_id);
    if (task) entries.push({ key: b.id, kind: "block", task, startsAt: b.starts_at, endsAt: b.ends_at });
  }
  for (const t of graph.items) {
    if (t.dueAt && t.state !== "done") entries.push({ key: `due-${t.id}`, kind: "due", task: t, startsAt: t.dueAt, endsAt: null });
  }
  const days = keys.map((date) => {
    const onDay = entries.filter((e) => e.startsAt && dayKey(e.startsAt, tz) === date);
    // A deadline on a day the task is already scheduled is folded into its block.
    const blocked = new Set(onDay.filter((e) => e.kind === "block").map((e) => e.task.id));
    return {
      date,
      entries: onDay
        .filter((e) => e.kind === "block" || !blocked.has(e.task.id))
        .map((e) => (e.kind === "block" && onDay.some((d) => d.kind === "due" && d.task.id === e.task.id) ? { ...e, dueSameDay: true } : e))
        .sort((a, b) => a.startsAt!.localeCompare(b.startsAt!)),
    };
  });
  const inWeek = new Set(days.flatMap((d) => d.entries.map((e) => e.task.id)));

  return {
    weekStart,
    days,
    milestones: graph.milestones
      .filter((m) => m.target_date && m.status !== "done" && m.status !== "cancelled")
      .sort((a, b) => a.target_date!.localeCompare(b.target_date!))
      .slice(0, 6)
      .map((m) => ({
        id: m.id,
        title: m.title,
        goalTitle: graph.goalById.get(m.goal_id)?.title ?? "",
        date: m.target_date!,
        risk: m.risk as "on_track" | "at_risk" | "late",
      })),
    unscheduled: graph.items.filter((t) => (t.state === "you" || t.state === "ai") && !inWeek.has(t.id)).slice(0, 8),
    blocked: graph.items.filter((t) => t.state === "blocked"),
  };
}
