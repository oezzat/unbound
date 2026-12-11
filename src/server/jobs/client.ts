import "server-only";
import { Inngest } from "inngest";
import { eventSchemas, type EventName, type EventPayload } from "./events";

export const inngest = new Inngest({ id: "unbound" });

/** Validate and send a domain event to the job runner. */
export async function sendEvent<N extends EventName>(event: EventPayload<N>) {
  const data = eventSchemas[event.name].parse(event.data);
  return inngest.send({ name: event.name, data });
}
