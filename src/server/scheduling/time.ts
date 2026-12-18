/**
 * Time-zone arithmetic for the scheduler, built on Intl only (no I/O, no globals
 * beyond the ICU data in the runtime). Instants are epoch milliseconds in UTC; local
 * calendar days are ISO dates ("2027-03-14") in the person's IANA zone.
 *
 * DST rules: a local time that doesn't exist (spring-forward gap) maps to the first
 * instant after the gap; a local time that happens twice (fall-back) maps to the
 * earlier instant. Both are tested.
 */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

/** True when the runtime knows the IANA zone. */
export function isValidTimeZone(tz: string): boolean {
  try {
    formatter(tz).format(0);
    return true;
  } catch {
    return false;
  }
}

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function localParts(ms: number, tz: string): LocalParts {
  const out: Record<string, number> = {};
  for (const p of formatter(tz).formatToParts(ms)) if (p.type !== "literal") out[p.type] = Number(p.value);
  return { year: out.year, month: out.month, day: out.day, hour: out.hour % 24, minute: out.minute, second: out.second };
}

/** Offset of the zone from UTC at an instant, in ms (e.g. +1h for Paris in winter). */
export function offsetAt(ms: number, tz: string): number {
  const p = localParts(ms, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** The person's calendar date at an instant. */
export function localDate(ms: number, tz: string): string {
  const p = localParts(ms, tz);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

/** Minutes since local midnight at an instant. */
export function localMinuteOfDay(ms: number, tz: string): number {
  const p = localParts(ms, tz);
  return p.hour * 60 + p.minute;
}

function parseDate(date: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new RangeError(`Not an ISO date: ${date}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** "HH:MM" or "HH:MM:SS" → minutes since midnight. "24:00" is allowed as end of day. */
export function parseClock(clock: string): number {
  const m = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(clock);
  if (!m) throw new RangeError(`Not a clock time: ${clock}`);
  const v = Number(m[1]) * 60 + Number(m[2]);
  if (v > 24 * 60 || Number(m[2]) > 59) throw new RangeError(`Not a clock time: ${clock}`);
  return v;
}

/**
 * The instant at which the local wall clock in `tz` reads `date` + `minuteOfDay`.
 * minuteOfDay may be 1440 (the next local midnight).
 */
export function zonedTime(date: string, minuteOfDay: number, tz: string): number {
  const [y, m, d] = parseDate(date);
  const wall = Date.UTC(y, m - 1, d, 0, minuteOfDay);
  // The real instant is within ±14 h of `wall`, and zones never change offset twice
  // within two days, so the offsets a day either side are the only candidates.
  const before = offsetAt(wall - DAY, tz);
  const after = offsetAt(wall + DAY, tz);
  const shows = (t: number) => t + offsetAt(t, tz) === wall;
  const candidates = [wall - before, wall - after].filter(shows).sort((a, b) => a - b);
  // Overlap → two candidates; take the earlier. Normal → one.
  if (candidates.length) return candidates[0];
  // Gap: read the wall time with the pre-transition offset, which lands just after the jump.
  return wall - Math.min(before, after);
}

/** Local midnight that starts `date`. */
export function startOfLocalDay(date: string, tz: string): number {
  return zonedTime(date, 0, tz);
}

/** The last instant (exclusive) of `date`: the next local midnight. */
export function endOfLocalDay(date: string, tz: string): number {
  return zonedTime(addDays(date, 1), 0, tz);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = parseDate(date);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** 0 = Sunday … 6 = Saturday, for a calendar date (zone-independent). */
export function dayOfWeek(date: string): number {
  const [y, m, d] = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Whole days from a to b (b − a). */
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = parseDate(a);
  const [by, bm, bd] = parseDate(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / DAY);
}

/** The first day of the week containing `date`, where weeks start on `weekStartsOn`. */
export function weekStart(date: string, weekStartsOn: number): string {
  return addDays(date, -((dayOfWeek(date) - weekStartsOn + 7) % 7));
}

export const iso = (ms: number) => new Date(ms).toISOString();

export function parseInstant(value: string): number {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new RangeError(`Not an instant: ${value}`);
  return ms;
}
