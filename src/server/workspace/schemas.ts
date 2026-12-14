import { z } from "zod";
import { TASK_STATUSES } from "@/server/repo/types";

export const intentSchema = z.object({
  intent: z
    .string()
    .trim()
    .min(3, "Tell UNBOUND a little more about what you want to accomplish.")
    .max(2000, "Keep it under 2,000 characters. You can add detail in the conversation."),
});

export const messageSchema = z.object({
  conversationId: z.uuid(),
  content: z.string().trim().min(1, "Write a message first.").max(20000),
});

export const moveTaskSchema = z.object({
  taskId: z.uuid(),
  to: z.enum(TASK_STATUSES),
  version: z.coerce.number().int().min(1),
});

/** A goal title from free text: first sentence or line, at most 200 characters. */
export function titleFromIntent(intent: string): string {
  const first = intent.split(/(?<=[.!?])\s|\n/)[0]?.trim() || intent.trim();
  const cleaned = first.replace(/[.!?]+$/, "");
  const capped = cleaned.length > 200 ? cleaned.slice(0, 199).trimEnd() + "…" : cleaned;
  return capped.charAt(0).toUpperCase() + capped.slice(1);
}
