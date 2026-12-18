import type { Availability } from "./types";
import { MINUTE, addDays, dayOfWeek, localDate, parseClock, parseInstant, weekStart, zonedTime } from "./time";

/**
 * The person's capacity as concrete time: one entry per local day over the planning
 * horizon, holding free slots (UTC ms) and how many minutes may still be booked.
 *
 * Free time = availability windows (or working hours) + `extra` exceptions
 *           − `unavailable` exceptions − existing commitments − pinned blocks.
 * Daily cap = free minutes × max daily load %, and at most an even share of the weekly
 *             budget. A weekly cap applies too. Pins count against both caps.
 *
 * `base*` fields keep the contention-free view used for latest-finish and slack.
 */

export interface Slot {
  start: number;
  end: number;
}

interface Day {
  date: string;
  week: string;
  start: number;
  end: number;
  slots: Slot[];
  baseSlots: Slot[];
  cap: number;
  used: number;
}

export interface CalendarOptions {
  timezone: string;
  now: number;
  horizonDays: number;
  granularityMinutes: number;
  pins: Slot[];
}

const minutes = (s: Slot) => (s.end - s.start) / MINUTE;
const total = (slots: Slot[]) => slots.reduce((n, s) => n + minutes(s), 0);

function normalize(slots: Slot[]): Slot[] {
  const sorted = slots.filter((s) => s.end > s.start).sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Slot[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

function subtract(slots: Slot[], cut: Slot): Slot[] {
  const out: Slot[] = [];
  for (const s of slots) {
    if (cut.end <= s.start || cut.start >= s.end) {
      out.push(s);
      continue;
    }
    if (cut.start > s.start) out.push({ start: s.start, end: cut.start });
    if (cut.end < s.end) out.push({ start: cut.end, end: s.end });
  }
  return out;
}

export class Calendar {
  readonly days: Day[] = [];
  private readonly weekCap = new Map<string, number>();
  private readonly weekUsed = new Map<string, number>();
  private readonly gran: number;
  /** Minutes of pinned work counted against each day. */
  readonly pinnedMinutesByDate = new Map<string, number>();

  constructor(
    private readonly availability: Availability,
    readonly opts: CalendarOptions,
  ) {
    this.gran = opts.granularityMinutes * MINUTE;
    const tz = opts.timezone;
    const today = localDate(opts.now, tz);
    const windowsByDow = new Map<number, Slot[]>();
    const windows = availability.windows.length
      ? availability.windows
      : availability.workingHours
        ? availability.workingDays.map((d) => ({ dayOfWeek: d, ...availability.workingHours! }))
        : [];
    for (const w of windows) {
      const list = windowsByDow.get(w.dayOfWeek) ?? [];
      list.push({ start: parseClock(w.start), end: parseClock(w.end) });
      windowsByDow.set(w.dayOfWeek, list);
    }
    const extras = availability.exceptions.filter((e) => e.kind === "extra").map(toSlot);
    const removed = [
      ...availability.exceptions.filter((e) => e.kind === "unavailable").map(toSlot),
      ...availability.commitments.map(toSlot),
    ];

    for (let i = 0; i <= opts.horizonDays; i++) {
      const date = addDays(today, i);
      const start = zonedTime(date, 0, tz);
      const end = zonedTime(addDays(date, 1), 0, tz);
      let slots: Slot[] = (windowsByDow.get(dayOfWeek(date)) ?? []).map((w) => ({
        start: zonedTime(date, w.start, tz),
        end: zonedTime(date, w.end, tz),
      }));
      for (const x of extras) if (x.end > start && x.start < end) slots.push({ start: Math.max(x.start, start), end: Math.min(x.end, end) });
      slots = normalize(slots);
      for (const r of removed) if (r.end > start && r.start < end) slots = subtract(slots, r);
      // Cap from the whole day's free time, before clipping to now and before pins.
      const freeMinutes = total(slots);
      slots = slots.map((s) => ({ start: Math.max(s.start, opts.now), end: s.end }));
      slots = this.round(normalize(slots));
      this.days.push({
        date,
        week: weekStart(date, availability.weekStartsOn),
        start,
        end,
        slots,
        baseSlots: [],
        cap: Math.floor((freeMinutes * availability.maxDailyLoadPct) / 100),
        used: 0,
      });
    }

    // Spread a weekly budget evenly over a typical week's available days.
    if (availability.weeklyMinutes !== null) {
      const typicalDays = windowsByDow.size || 7;
      const share = Math.ceil(availability.weeklyMinutes / typicalDays / opts.granularityMinutes) * opts.granularityMinutes;
      for (const d of this.days) {
        d.cap = Math.min(d.cap, share);
        this.weekCap.set(d.week, availability.weeklyMinutes);
      }
    }

    // Pins are fixed: take their time out and count it against the caps.
    for (const p of opts.pins) {
      for (const d of this.days) {
        if (p.end <= d.start || p.start >= d.end) continue;
        const part = { start: Math.max(p.start, d.start), end: Math.min(p.end, d.end) };
        d.slots = subtract(d.slots, part);
        if (part.end > opts.now) {
          const m = minutes({ start: Math.max(part.start, opts.now), end: part.end });
          d.used += m;
          this.weekUsed.set(d.week, (this.weekUsed.get(d.week) ?? 0) + m);
          this.pinnedMinutesByDate.set(d.date, (this.pinnedMinutesByDate.get(d.date) ?? 0) + m);
        }
      }
    }
    for (const d of this.days) d.baseSlots = d.slots.map((s) => ({ ...s }));
  }

  get horizonEnd(): number {
    return this.days[this.days.length - 1].end;
  }

  get hasAnyCapacity(): boolean {
    return this.days.some((d) => d.cap > 0 && d.slots.length > 0);
  }

  private round(slots: Slot[]): Slot[] {
    const g = this.gran;
    return slots
      .map((s) => ({ start: Math.ceil(s.start / g) * g, end: Math.floor(s.end / g) * g }))
      .filter((s) => s.end > s.start);
  }

  private dayIndex(ms: number): number {
    let lo = 0;
    let hi = this.days.length - 1;
    if (ms < this.days[0].start) return 0;
    if (ms >= this.days[hi].end) return -1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.days[mid].start <= ms) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  dayOf(date: string): Day | undefined {
    return this.days.find((d) => d.date === date);
  }

  private weekRemaining(d: Day): number {
    const cap = this.weekCap.get(d.week);
    return cap === undefined ? Infinity : cap - (this.weekUsed.get(d.week) ?? 0);
  }

  /** Minutes still bookable on a day. */
  remainingOn(d: Day): number {
    return Math.max(0, Math.min(d.cap - d.used, this.weekRemaining(d)));
  }

  /**
   * Book `need` minutes of work starting no earlier than `from`, earliest first.
   * Returns the blocks booked (possibly fewer minutes than asked, at the horizon).
   */
  place(from: number, need: number, opts: { minBlock: number; maxPerDay: number }): Slot[] {
    const out: Slot[] = [];
    const g = this.gran;
    let left = need;
    let i = this.dayIndex(from);
    if (i < 0) return out;
    for (; i < this.days.length && left > 0; i++) {
      const d = this.days[i];
      let budget = Math.min(this.remainingOn(d), opts.maxPerDay);
      if (budget <= 0) continue;
      for (let k = 0; k < d.slots.length && left > 0 && budget > 0; k++) {
        const s = d.slots[k];
        const start = Math.ceil(Math.max(s.start, from) / g) * g;
        if (start >= s.end) continue;
        const room = (s.end - start) / MINUTE;
        const len = Math.min(room, budget, left);
        if (len < opts.minBlock && len < left) continue;
        const block = { start, end: start + len * MINUTE };
        out.push(block);
        // Split the slot around the booked block.
        const pieces = [
          { start: s.start, end: block.start },
          { start: block.end, end: s.end },
        ].filter((p) => p.end > p.start);
        d.slots.splice(k, 1, ...pieces);
        k += pieces.length - 1;
        d.used += len;
        this.weekUsed.set(d.week, (this.weekUsed.get(d.week) ?? 0) + len);
        budget -= len;
        left -= len;
      }
    }
    return mergeAdjacent(out);
  }

  /** Contention-free working minutes (respecting the daily cap) in [a, b). */
  workingMinutesBetween(a: number, b: number): number {
    if (b <= a) return 0;
    let sum = 0;
    for (const d of this.days) {
      if (d.end <= a || d.start >= b) continue;
      let m = 0;
      for (const s of d.baseSlots) m += Math.max(0, (Math.min(s.end, b) - Math.max(s.start, a)) / MINUTE);
      sum += Math.min(m, Math.max(0, d.cap - (this.pinnedMinutesByDate.get(d.date) ?? 0)));
    }
    return Math.round(sum);
  }

  /**
   * The latest instant from which `need` minutes of contention-free capacity fit
   * before `end`. When they don't fit before now, the result is before now by the
   * missing minutes (so slack comes out negative).
   */
  retreat(end: number, need: number): number {
    if (need <= 0) return end;
    let left = need;
    let i = this.dayIndex(end - 1);
    if (i < 0) {
      if (end > this.horizonEnd) i = this.days.length - 1;
      else return end - need * MINUTE;
    }
    for (; i >= 0; i--) {
      const d = this.days[i];
      let budget = Math.max(0, d.cap - (this.pinnedMinutesByDate.get(d.date) ?? 0));
      for (let k = d.baseSlots.length - 1; k >= 0 && budget > 0; k--) {
        const s = d.baseSlots[k];
        const top = Math.min(s.end, end);
        if (top <= s.start) continue;
        const room = (top - s.start) / MINUTE;
        const take = Math.min(room, budget, left);
        left -= take;
        budget -= take;
        if (left <= 0) return top - take * MINUTE;
      }
    }
    return this.days[0].start - left * MINUTE;
  }

  /** The earliest instant by which `need` minutes of contention-free capacity after `start` are used. */
  advance(start: number, need: number): number | null {
    if (need <= 0) return start;
    let left = need;
    let i = this.dayIndex(start);
    if (i < 0) return null;
    for (; i < this.days.length; i++) {
      const d = this.days[i];
      let budget = Math.max(0, d.cap - (this.pinnedMinutesByDate.get(d.date) ?? 0));
      for (const s of d.baseSlots) {
        if (budget <= 0) break;
        const from = Math.max(s.start, start);
        if (from >= s.end) continue;
        const take = Math.min((s.end - from) / MINUTE, budget, left);
        left -= take;
        budget -= take;
        if (left <= 0) return from + take * MINUTE;
      }
    }
    return null;
  }

  /** Free capacity on a local date, for the daily action list. */
  capacityOn(date: string): { capMinutes: number; pinnedMinutes: number } {
    const d = this.dayOf(date);
    return { capMinutes: d?.cap ?? 0, pinnedMinutes: this.pinnedMinutesByDate.get(date) ?? 0 };
  }
}

function toSlot(e: { startsAt: string; endsAt: string }): Slot {
  return { start: parseInstant(e.startsAt), end: parseInstant(e.endsAt) };
}

function mergeAdjacent(blocks: Slot[]): Slot[] {
  const out: Slot[] = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (last && last.end === b.start) last.end = b.end;
    else out.push({ ...b });
  }
  return out;
}
