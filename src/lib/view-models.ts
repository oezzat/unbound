/**
 * Read models the screens render. Loaders in src/server/views build them from the
 * database (RLS-scoped) or, in local preview mode, from sample data. Components
 * depend only on these shapes, never on table rows.
 */
import type { ExecutionOwner, TaskStatus, WorkState } from "./work-state";

export interface Ref {
  id: string;
  title: string;
}

export interface TaskItem {
  id: string;
  title: string;
  state: WorkState;
  status: TaskStatus;
  owner: ExecutionOwner;
  kind: "action" | "research" | "draft" | "review";
  version: number;
  goal: Ref | null;
  milestone: Ref | null;
  dueAt: string | null;
  estimateMinutes: number | null;
  priority: number;
  definitionOfDone: string | null;
  /** Unfinished tasks this one waits on. */
  waitingOn: Ref[];
  /** Tasks that wait on this one. */
  unlocks: Ref[];
}

export type ApprovalAction =
  | "apply_plan"
  | "apply_replan"
  | "change_target_date"
  | "bulk_cancel"
  | "waive_criterion"
  | "accept_ai_verification"
  | "assign_to_ai"
  | "create_subtasks";

export interface ApprovalItem {
  id: string;
  version: number;
  action: ApprovalAction;
  title: string;
  rationale: string | null;
  changes: string[];
  risk: "low" | "medium" | "high";
  requestedBy: string;
  createdAt: string;
  expiresAt: string;
  href: string | null;
  /**
   * Whether this approval can be decided from the interface today. Applying approved
   * proposals (apply_approved, DATA_MODEL.md §6) ships with AI planning in M3.
   */
  canDecide: boolean;
}

/** AI output the user reviews: a task in awaiting_review. Decided with task transitions. */
export interface ReviewItem {
  taskId: string;
  taskVersion: number;
  title: string;
  goalTitle: string | null;
  summary: string | null;
  readyAt: string;
}

export interface InboxData {
  approvals: ApprovalItem[];
  reviews: ReviewItem[];
}

export type AgentName = "planner" | "researcher" | "drafter" | "replanner" | "verifier";
export type RunStatus = "queued" | "running" | "succeeded" | "partial" | "failed" | "cancelled";

export interface AgentRunItem {
  id: string;
  agent: AgentName;
  status: RunStatus;
  task: Ref | null;
  goal: Ref | null;
  headline: string;
  detail: string | null;
  at: string;
  steps: { label: string; ok: boolean; at: string }[];
}

export interface Criterion {
  id: string;
  description: string;
  status: "unverified" | "pending_verification" | "verified" | "rejected" | "waived";
  method: "self_attest" | "evidence" | "metric" | "ai_assisted";
  required: boolean;
}

export interface Progress {
  verified: number;
  total: number;
}

export interface GoalSummary {
  id: string;
  title: string;
  outcome: string | null;
  status: "draft" | "planning" | "active" | "paused" | "achieved" | "abandoned";
  targetDate: string | null;
  progress: Progress;
  counts: Record<WorkState, number>;
  nextMilestone: { title: string; targetDate: string | null; risk: "on_track" | "at_risk" | "late" } | null;
}

export interface MilestoneView {
  id: string;
  title: string;
  description: string | null;
  targetDate: string | null;
  status: "pending" | "in_progress" | "done" | "cancelled";
  risk: "on_track" | "at_risk" | "late";
  tasks: TaskItem[];
  criteria: Criterion[];
}

export interface GoalWorkspace {
  goal: GoalSummary & { motivation: string | null; originalIntent: string | null; version: number };
  criteria: Criterion[];
  milestones: MilestoneView[];
  looseTasks: TaskItem[];
  nextActions: TaskItem[];
  runs: AgentRunItem[];
  approvals: ApprovalItem[];
}

export interface Resource {
  id: string;
  type: "link" | "file" | "note" | "contact" | "source";
  title: string;
  url: string | null;
  note: string | null;
  addedByAi: boolean;
}

export interface Artifact {
  id: string;
  type: "research_report" | "document" | "checklist" | "plan_proposal";
  title: string;
  status: "draft" | "accepted" | "rejected";
  summary: string;
  body: string;
  createdAt: string;
}

export interface TaskWorkspace {
  task: TaskItem & {
    description: string | null;
    desiredOutcome: string | null;
    researchQuestion: string | null;
    energy: "low" | "medium" | "high";
    startAt: string | null;
  };
  criteria: Criterion[];
  subtasks: TaskItem[];
  resources: Resource[];
  artifacts: Artifact[];
  runs: AgentRunItem[];
  approval: ApprovalItem | null;
}

export interface Conversation {
  id: string;
  title: string;
  kind: "goal_intake" | "coaching" | "task";
  goal: Ref | null;
  updatedAt: string;
}

export interface Message {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
}

export interface AssistantData {
  conversations: Conversation[];
  active: Conversation | null;
  messages: Message[];
  runs: AgentRunItem[];
  /** Whether an AI model is connected to answer. False until M3 wires the LLM. */
  connected: boolean;
}

export interface TimelineEntry {
  key: string;
  kind: "block" | "due";
  task: TaskItem;
  startsAt: string | null;
  endsAt: string | null;
  /** A scheduled block on the same day the task is due. */
  dueSameDay?: boolean;
}

export interface TimelineData {
  weekStart: string;
  days: { date: string; entries: TimelineEntry[] }[];
  milestones: { id: string; title: string; goalTitle: string; date: string; risk: "on_track" | "at_risk" | "late" }[];
  unscheduled: TaskItem[];
  blocked: TaskItem[];
}

export interface TodayData {
  displayName: string | null;
  hasGoals: boolean;
  /** Objectives from onboarding that aren't goals yet, offered as one-tap starts. */
  suggestions: string[];
  next: TaskItem | null;
  alsoToday: TaskItem[];
  upcoming: TaskItem[];
  aiUpdates: AgentRunItem[];
  inbox: InboxData;
}

export interface ShellData {
  userLabel: string;
  timezone: string;
  inbox: InboxData;
  /** The inbox couldn't be read; the shell says so instead of showing "all clear". */
  inboxFailed: boolean;
  preview: boolean;
}
