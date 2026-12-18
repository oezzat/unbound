/** Date formatting in the user's own time zone. Pure; safe on server and client. */

const DAY_MS = 86_400_000;

/** YYYY-MM-DD of an instant in a time zone. */
export function dayKey(d: Date | string, timeZone: string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Whole calendar days from `now` to `d` in the user's zone (0 = today, -1 = yesterday). */
export function dayDiff(d: Date | string, now: Date, timeZone: string): number {
  const a = Date.parse(dayKey(d, timeZone) + "T00:00:00Z");
  const b = Date.parse(dayKey(now, timeZone) + "T00:00:00Z");
  return Math.round((a - b) / DAY_MS);
}

export function formatTime(d: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(new Date(d));
}

export function formatDate(d: Date | string, timeZone: string, opts: { weekday?: boolean } = {}): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    weekday: opts.weekday ? "short" : undefined,
    timeZone,
  }).format(new Date(d));
}

/** Plain-language due phrase: "Overdue by 2 days", "Due today", "Due tomorrow", "Due Fri", "Due Mar 1". */
export function dueLabel(dueAt: string, now: Date, timeZone: string): { text: string; tone: "overdue" | "soon" | "later" } {
  const diff = dayDiff(dueAt, now, timeZone);
  if (diff < 0) return { text: diff === -1 ? "Overdue since yesterday" : `Overdue by ${-diff} days`, tone: "overdue" };
  if (diff === 0) return { text: "Due today", tone: "soon" };
  if (diff === 1) return { text: "Due tomorrow", tone: "soon" };
  if (diff < 7)
    return { text: `Due ${new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone }).format(new Date(dueAt))}`, tone: "later" };
  return { text: `Due ${formatDate(dueAt, timeZone)}`, tone: "later" };
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "Mar 1". */
export function relativePast(d: string, now: Date, timeZone: string): string {
  const mins = Math.round((now.getTime() - new Date(d).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  if (dayDiff(d, now, timeZone) === -1) return "yesterday";
  return formatDate(d, timeZone);
}

export function formatMinutes(m: number | null | undefined): string | null {
  if (!m) return null;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** Monday of the week containing `d` in the user's zone, as YYYY-MM-DD. */
export function weekStartKey(d: Date, timeZone: string): string {
  const key = dayKey(d, timeZone);
  const utc = new Date(key + "T00:00:00Z");
  const dow = (utc.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(utc.getTime() - dow * DAY_MS).toISOString().slice(0, 10);
}

export function addDaysKey(key: string, days: number): string {
  return new Date(Date.parse(key + "T00:00:00Z") + days * DAY_MS).toISOString().slice(0, 10);
}

/** Display a YYYY-MM-DD key (a calendar date, not an instant). */
export function formatDayKey(key: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) {
  return new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" }).format(new Date(key + "T00:00:00Z"));
}

export function greeting(now: Date, timeZone: string): string {
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone }).format(now));
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}
