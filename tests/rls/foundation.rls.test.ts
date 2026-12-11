import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, anonClient, createTestUser, deleteTestUser, type Client } from "../helpers/supabase";

let a: { id: string; client: Client };
let b: { id: string; client: Client };

const onboardingArgs = {
  p_timezone: "Europe/London",
  p_working_hours_start: "09:00",
  p_working_hours_end: "17:00",
  p_working_days: [1, 2, 3],
  p_weekly_available_minutes: 300,
  p_communication_style: "direct",
  p_primary_objectives: ["Run a 10K"],
};

beforeAll(async () => {
  a = await createTestUser("rls-a");
  b = await createTestUser("rls-b");
  const { error } = await a.client.rpc("complete_onboarding", onboardingArgs);
  expect(error).toBeNull();
});

afterAll(async () => {
  await Promise.all([deleteTestUser(a.id), deleteTestUser(b.id)]);
});

describe("new user bootstrap", () => {
  it("creates profile and preferences rows on signup", async () => {
    const { data: profile } = await b.client.from("profiles").select("*").single();
    const { data: prefs } = await b.client.from("user_preferences").select("*").single();
    expect(profile?.id).toBe(b.id);
    expect(profile?.timezone).toBe("UTC");
    expect(prefs?.autonomy_level).toBe("consequential_only");
  });
});

describe("complete_onboarding", () => {
  it("writes profile, preferences, availability and an audit entry atomically", async () => {
    const { data: profile } = await a.client.from("profiles").select("*").single();
    expect(profile?.timezone).toBe("Europe/London");
    expect(profile?.onboarding_completed_at).not.toBeNull();
    const { data: windows } = await a.client.from("availability_windows").select("day_of_week").order("day_of_week");
    expect(windows?.map((w) => w.day_of_week)).toEqual([1, 2, 3]);
    const { data: audit } = await a.client.from("audit_logs").select("action").eq("action", "profile.onboarding_completed");
    expect(audit).toHaveLength(1);
  });

  it("rejects an invalid time zone and leaves data unchanged", async () => {
    const { error } = await a.client.rpc("complete_onboarding", { ...onboardingArgs, p_timezone: "Mars/Olympus" });
    expect(error).not.toBeNull();
    const { data: windows } = await a.client.from("availability_windows").select("id");
    expect(windows).toHaveLength(3);
  });

  it("is not callable anonymously", async () => {
    const { error } = await anonClient().rpc("complete_onboarding", onboardingArgs);
    expect(error).not.toBeNull();
  });
});

describe("tenant isolation", () => {
  const tables = ["profiles", "user_preferences", "availability_windows", "audit_logs"] as const;

  it.each(tables)("user B cannot read user A's %s", async (table) => {
    const { data, error } = await b.client.from(table).select("user_id").eq("user_id", a.id);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it.each(tables)("anon cannot read %s", async (table) => {
    const { data, error } = await anonClient().from(table).select("user_id");
    // Either permission denied or zero rows: never data.
    expect(error ? [] : data).toEqual([]);
  });

  it("user B cannot update user A's profile", async () => {
    await b.client.from("profiles").update({ display_name: "hacked" }).eq("id", a.id);
    const { data } = await adminClient().from("profiles").select("display_name").eq("id", a.id).single();
    expect(data?.display_name).not.toBe("hacked");
  });

  it("user B cannot update user A's preferences", async () => {
    await b.client.from("user_preferences").update({ communication_style: "detailed" }).eq("user_id", a.id);
    const { data } = await adminClient().from("user_preferences").select("communication_style").eq("user_id", a.id).single();
    expect(data?.communication_style).toBe("direct");
  });

  it("user B cannot insert availability for user A", async () => {
    const { error } = await b.client
      .from("availability_windows")
      .insert({ user_id: a.id, day_of_week: 1, start_time: "09:00", end_time: "10:00" });
    expect(error).not.toBeNull();
  });

  it("user B cannot delete user A's availability", async () => {
    await b.client.from("availability_windows").delete().eq("user_id", a.id);
    const { data } = await adminClient().from("availability_windows").select("id").eq("user_id", a.id);
    expect(data).toHaveLength(3);
  });

  it("users cannot insert profiles directly", async () => {
    const { error } = await b.client.from("profiles").insert({ id: b.id });
    expect(error).not.toBeNull();
  });
});

describe("audit log is append-only", () => {
  it("users cannot update or delete their own audit entries", async () => {
    const { data: before } = await a.client.from("audit_logs").select("id, action");
    expect(before?.length).toBeGreaterThan(0);
    const id = before![0].id;
    const upd = await a.client.from("audit_logs").update({ action: "tampered" }).eq("id", id);
    expect(upd.error).not.toBeNull();
    const del = await a.client.from("audit_logs").delete().eq("id", id);
    expect(del.error).not.toBeNull();
    const { data: after } = await adminClient().from("audit_logs").select("action").eq("id", id).single();
    expect(after?.action).toBe(before![0].action);
  });

  it("users cannot forge system or agent actors", async () => {
    const { error } = await a.client
      .from("audit_logs")
      .insert({ user_id: a.id, actor: "agent:planner", action: "forged" });
    expect(error).not.toBeNull();
  });
});
