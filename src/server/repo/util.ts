import type { PostgrestError } from "@supabase/supabase-js";
import { ConflictError, fromPostgresError, NotFoundError } from "@/server/errors";
import type { Db, Row, Update } from "./types";

/** Unwrap a Supabase result, mapping database errors to AppErrors. */
export function unwrap<T>(res: { data: T | null; error: PostgrestError | null }, what = "That item"): NonNullable<T> {
  if (res.error) throw fromPostgresError(res.error);
  if (res.data === null || res.data === undefined) throw NotFoundError(what);
  return res.data as NonNullable<T>;
}

/**
 * Optimistic-concurrency update: applies `patch` only if the row's version still
 * equals `expectedVersion`. Distinguishes "changed since loaded" from "not found".
 */
export async function updateVersioned<T extends "goals" | "milestones" | "tasks" | "criteria">(
  db: Db,
  table: T,
  id: string,
  expectedVersion: number,
  patch: Record<string, unknown>,
  what: string,
): Promise<Row<T>> {
  // The generic table union defeats supabase-js's column typing; the shape is uniform here.
  const t = db.from(table as "tasks");
  const res = await t.update(patch as Update<"tasks">).eq("id", id).eq("version", expectedVersion).select().maybeSingle();
  if (res.error) throw fromPostgresError(res.error);
  if (res.data) return res.data as unknown as Row<T>;
  const exists = await db.from(table as "tasks").select("id").eq("id", id).maybeSingle();
  if (exists.error) throw fromPostgresError(exists.error);
  if (!exists.data) throw NotFoundError(what);
  throw ConflictError(`This ${what.toLowerCase()} changed since you loaded it. Refresh and try again.`);
}
