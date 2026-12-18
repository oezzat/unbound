import { Calendar } from "./calendar";
import { schedulingConfigSchema, schedulingInputSchema, type Risk, type ScheduleResult, type SchedulingInput, type SchedulingInputDraft } from "./types";
import { daysBetween, localDate, parseInstant } from "./time";

/**
 * The day's action list: what to work on, in order, sized to the day's capacity.
 * It reads the engine's blocks for one local date (so it never exceeds the caps the
 * engine enforced), and adds overdue work that couldn't fit and agent work landing.
 */

export type ActionReason = "overdue" | "critical" | "due_soon" | "review" | "pinned" | "scheduled";

export interface DailyAction {
  taskId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  minutes: number;
  blockType: "work" | "review";
  pinned: boolean;
  critical: boolean;
  overdue: boolean;
  risk: Risk | null;
  reason: ActionReason;
  goalId: string | null;
}

export interface DailyPlan {
  date: string;
  timezone: string;
  /** Minutes the engine may fill on this day (after the daily load cap and weekly share). */
  capacityMinutes: number;
  plannedMinutes: number;
  freeMinutes: number;
  /** True when the plan fits the capacity: it always should, unless pins overfill the day. */
  manageable: boolean;
  actions: DailyAction[];
  /** Agent work finishing today, which will need the person's review. */
  agentWork: { taskId: string; title: string; finishesAt: string }[];
  /** Overdue tasks with no time today: they need a decision (reschedule, shrink, drop). */
  overdueNotToday: string[];
}

const DUE_SOON_MS = 48 * 3_600_000;

export function dailyActionList(result: ScheduleResult, raw: SchedulingInput | SchedulingInputDraft, date?: string): DailyPlan {
  const input = schedulingInputSchema.parse(raw);
  const cfg = schedulingConfigSchema.parse(input.config);
  const tz = input.timezone;
  const now = parseInstant(input.now);
  const day = date ?? localDate(now, tz);
  const titles = new Map(input.tasks.map((t) => [t.id, t]));

  const today = localDate(now, tz);
  const ahead = daysBetween(today, day);
  const cal = new Calendar(input.availability, {
    timezone: tz,
    now,
    horizonDays: Math.max(0, ahead),
    granularityMinutes: cfg.granularityMinutes,
    pins: [],
  });
  const capacityMinutes = ahead < 0 ? 0 : cal.capacityOn(day).capMinutes;

  const actions: DailyAction[] = result.blocks
    .filter((b) => b.date === day && parseInstant(b.endsAt) > now)
    .map((b) => {
      const t = titles.get(b.taskId);
      const p = result.tasks[b.taskId];
      const minutes = Math.round((parseInstant(b.endsAt) - parseInstant(b.startsAt)) / 60_000);
      const dueSoon = !!p?.recommendedDueAt && parseInstant(p.recommendedDueAt) - now < DUE_SOON_MS;
      const reason: ActionReason = p?.overdue
        ? "overdue"
        : p?.critical
          ? "critical"
          : dueSoon
            ? "due_soon"
            : b.blockType === "review"
              ? "review"
              : b.pinned
                ? "pinned"
                : "scheduled";
      return {
        taskId: b.taskId,
        title: t?.title ?? b.taskId,
        startsAt: b.startsAt,
        endsAt: b.endsAt,
        minutes,
        blockType: b.blockType,
        pinned: b.pinned,
        critical: p?.critical ?? false,
        overdue: p?.overdue ?? false,
        risk: p?.risk ?? null,
        reason,
        goalId: t?.goalId ?? null,
      };
    });

  const plannedMinutes = actions.reduce((n, a) => n + a.minutes, 0);
  const todayIds = new Set(actions.map((a) => a.taskId));
  const overdueNotToday = Object.values(result.tasks)
    .filter((p) => p.overdue && !todayIds.has(p.taskId) && p.state !== "done" && p.state !== "cancelled")
    .map((p) => p.taskId)
    .sort();
  const agentWork = Object.values(result.tasks)
    .filter((p) => p.agentFinishesAt && localDate(parseInstant(p.agentFinishesAt), tz) === day)
    .map((p) => ({ taskId: p.taskId, title: titles.get(p.taskId)?.title ?? p.taskId, finishesAt: p.agentFinishesAt! }))
    .sort((a, b) => a.finishesAt.localeCompare(b.finishesAt));

  return {
    date: day,
    timezone: tz,
    capacityMinutes,
    plannedMinutes,
    freeMinutes: Math.max(0, capacityMinutes - plannedMinutes),
    manageable: plannedMinutes <= capacityMinutes,
    actions,
    agentWork,
    overdueNotToday,
  };
}
