# UNBOUND — Agent Design

Status: Draft v0.1 · Last updated: 2026-12-11

Related: [PRD.md](PRD.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [DATA_MODEL.md](DATA_MODEL.md) · [SECURITY.md](SECURITY.md)

---

## 1. Design stance

- **Code orchestrates; agents execute bounded jobs.** A deterministic workflow decides which agent runs, on what input, with which tools and budget. Agents never spawn other agents or schedule work in MVP.
- **Agents produce typed results, not state changes.** Results are Zod-validated and handed to deterministic services. Changes that are consequential become approval requests (ARCHITECTURE.md §6.3).
- **Everything is recorded.** Each LLM call and tool call is an `agent_actions` row; each outcome that touches state is an `audit_logs` row.
- **No pretending.** If a capability is not implemented (e.g. sending email), no tool for it exists, and the agent is told so in its system prompt; it produces a draft the human can use instead.

## 2. Deterministic vs probabilistic within an agent run

| Step | Who |
|---|---|
| Choose agent, assemble context, set budget and tool allowlist | Deterministic (job) |
| Decide next tool call / write content | LLM |
| Check tool is allowlisted, args valid, budget left, not cancelled | Deterministic (runtime) |
| Execute tool | Deterministic (adapter) |
| Validate final output against schema; repair loop | Deterministic, with LLM retry |
| Post-validate semantics (citations resolve, DAG acyclic, dates in range) | Deterministic |
| Persist result, create approval or move task to `awaiting_review` | Deterministic (service) |

## 3. LLM abstraction

```ts
interface LLMProvider {
  id: string;                                // 'anthropic' | 'openai' | ...
  generate<T>(req: {
    model: string;
    system: string;
    messages: Message[];
    tools?: ToolSpec[];                      // JSON-schema derived from Zod
    output?: ZodSchema<T>;                   // structured output
    maxTokens: number;
    temperature?: number;
    idempotencyKey?: string;
    signal?: AbortSignal;
  }): Promise<{ output?: T; toolCalls?: ToolCall[]; text?: string;
                usage: { inputTokens: number; outputTokens: number; costUsd: number };
                stopReason: 'end' | 'tool_use' | 'max_tokens' | 'refusal' }>;
}
```

- Adapters: `anthropic` (default) and `openai` in MVP; selection by `LLM_PROVIDER`/per-agent model config in env. Model ids live in config, never hard-coded in agent logic.
- Structured output: provider-native JSON schema/tool-forcing where available; always re-validated with Zod.
- Retries: transient errors (429/5xx/timeouts) retried by the job step with backoff; optional fallback provider per agent.
- Cost accounting: pricing table in config; every call writes `agent_actions`.
- Recorded fixtures: a `RecordingProvider` replays saved responses in tests (no network in CI).

## 4. Agent runtime loop

```
runAgent(agentDef, input, ctx):
  run = create agent_runs(status=running)            -- idempotent on idempotency_key
  messages = agentDef.buildPrompt(input, ctx)
  for step in 1..budget.max_steps:
     check cancel_requested → cancelled
     resp = step.run("llm-"+step, llm.generate(...))  -- memoized by Inngest
     record agent_step(llm_call)
     if resp.toolCalls:
        for call in resp.toolCalls:
           assert call.name in agentDef.tools          -- else record error, feed back
           assert permission_class != consequential    -- MVP: consequential tools are not registered
           args = tool.schema.parse(call.args)
           out  = step.run("tool-"+step+"-"+i, tool.execute(args, ctx))
           record agent_step(tool_call)
           messages += toolResult(out, wrapped as untrusted data)
        continue
     result = agentDef.outputSchema.safeParse(resp.output)
     if !ok and repairs < 2: messages += validationErrors; repairs++; continue
     if !ok: fail("invalid_output")
     semantic = agentDef.postValidate(result, ctx)     -- deterministic
     if semantic.errors and repairs < 2: feed back; continue
     return finish(result, semantic.warnings)
  budget exhausted → finish(partialResult, status=partial)
```

Budgets are checked before each LLM/tool call against `agent_runs.usage`. Defaults:

| Agent | max_steps | max_seconds | max_cost_usd | Tools |
|---|---|---|---|---|
| planner | 6 | 120 | 0.50 | `read_goal_context` |
| researcher | 25 | 600 | 1.00 | `web_search`, `fetch_page`, `read_goal_context`, `save_source` |
| drafter | 8 | 180 | 0.50 | `read_goal_context`, `read_artifacts` |
| replanner | 6 | 120 | 0.50 | `read_goal_context`, `read_schedule` |
| verifier | 4 | 90 | 0.25 | `read_criterion`, `read_evidence` |

A per-user daily cost cap (`AI_DAILY_COST_CAP_USD`, default 3.00) is enforced before any run starts.

## 5. Tool registry

| Tool | Class | Description | Notes |
|---|---|---|---|
| `read_goal_context` | read | Goal, criteria, milestones, tasks (titles, DoD, status), intake conversation, profile prefs | Scoped to run's `user_id` via service-role query with explicit `user_id` filter |
| `read_schedule` | read | Next 14 days of blocks, infeasibility | |
| `read_artifacts` | read | Prior artifacts for the goal | |
| `read_criterion`, `read_evidence` | read | For verifier; files are passed as extracted text/images, with size caps | |
| `web_search` | read | Search provider adapter (PRD open question #1) | results are untrusted |
| `fetch_page` | read | HTTP GET, HTML→text, 200 KB cap, blocks private IP ranges (SSRF) | results are untrusted |
| `save_source` | internal_write | Records a `task_resources` row (`resource_type = source`) for citation | idempotent on (run, url) |

Consequential tools (send email, create calendar event, purchase, post) are **not registered** in MVP. When added, they will be `consequential` and the runtime will convert the call into an `approval_request` and suspend the run (`step.waitForEvent('approval/decided')`) rather than executing.

## 6. Agents

### 6.1 Planner
- **Trigger**: `goal/plan.requested`.
- **Input**: goal, intake conversation (clarifying Q&A), profile (timezone, availability summary, communication style), today's date.
- **Output schema `PlanProposal`**:
```ts
{
  goal: { refinedTitle?: string, targetDate?: string },
  outcomeCriteria: Array<{ tempId, description, criterionType, metric?: {target, unit, comparator}, verificationMethod }>,
  milestones: Array<{ tempId, title, description, targetDate, criteria: Criterion[] }>,
  tasks: Array<{ tempId, milestoneTempId, parentTempId?, title, description, kind,
                 executionOwner: 'human'|'ai'|'collaborative', desiredOutcome, definitionOfDone,
                 startDate?, dueDate, estimatedHumanMinutes, estimatedAiMinutes,
                 researchRequired, researchRequirements?,
                 priority, energy, criteria: Criterion[], agentInstructions? }>,
  dependencies: Array<{ predecessorTempId, successorTempId }>,
  assumptions: string[], risks: string[]
}
```
- **Post-validation**: every task has DoD/owner/due/≥1 criterion; dates ≤ goal target and ≥ today; milestone dates monotonic; DAG acyclic; `ai` tasks only of kinds the system can actually do (`research`, `draft`), and `collaborative` tasks only where the agent phase is research or drafting; 3–7 milestones; ≤ 40 tasks.
- **Result handling**: `approval_request(apply_plan)` with diff. Approval creates rows via `apply_approved()`.

- **Implementation** (`src/server/planning/`): `decomposeGoal()` in `decompose.ts`. The wire schema `planOutputSchema` (`schema.ts`) is richer than the sketch above: every task carries purpose, expected outcome, definition of done, effort (human minutes per occurrence, AI minutes, waiting days, confidence), execution owner with rationale and AI contribution, required resources (`have` / `acquire_in_plan` + the task that obtains it / `external`), research requirements, prerequisites (in-plan and external), verification method and evidence, blockers with mitigations, the criteria it delivers, and whether it reduces uncertainty. Repeated sessions (training runs, practice) are one task with `repeat`.
- **Deterministic rules** (`validate.ts`, every rule unit-tested): dependency loops, unknown prerequisites, dependencies on later milestones, resources used before the task that obtains them (missing prerequisites), AI work limited to research and drafting and never needing money, people or places, one human session ≤ 120 min (else subtasks), specific definitions of done, milestone and task dates (past, order, after milestone or goal, before a prerequisite), capacity against the person's weekly hours, every goal criterion supported by a milestone, every detailed milestone criterion delivered by a task, unused and duplicate tasks, a professional-consult task for regulated goals, and milestone/task counts by goal scale. Repairable errors go back to the model (×2); an unreachable deadline is reported, not repaired.
- **Analysis** (`analyze.ts`): critical path and slack (CPM in calendar days at the person's weekly hours, including waits and cadences), parallel groups (including AI work that runs while the person does something else), a recommended order (dependencies, then earlier milestones, uncertainty reducers, critical path, most unlocked work), owner mix, and projected finish vs the target date with a suggested date when it doesn't fit.
- **Progressive planning**: milestones whose work starts within the detail horizon (28 days for projects, 42 for multi-month goals; everything for simple tasks) are detailed; later ones may be outlines with estimated hours, open questions and an expansion trigger. Outlines take part in the critical path and feasibility as single blocks.
- **Regenerating one milestone** (`regenerate.ts`): `regenerateMilestone(mode: "regenerate" | "expand")` replaces only not-started tasks of that milestone. Work in progress, awaiting review or done is kept byte-for-byte; tasks elsewhere that depended on a replaced task are re-pointed at its replacement (or the milestone's final tasks); the whole plan is revalidated and only new problems drive repairs. The result lists added, removed, kept and re-pointed tasks for the approval diff.
- **Evals**: `evals/planning/` holds 24 goals with a deterministic rubric; `pnpm eval:plan` runs them against the live model (needs `ANTHROPIC_API_KEY`) and writes results to `evals/results/`.

### 6.2 Researcher
- **Trigger**: `task/agent.ready` where `research_required = true` (including `kind = research`).
- **Input**: `research_requirements` (question, output_spec, depth), goal context.
- **Output schema `ResearchReport`**: `{ summary_md, findings: [{claim, sourceUrls[]}], recommendations: [{text, sourceUrls[]}], openQuestions[], disagreements[] }`.
- **Post-validation**: each finding cites ≥1 URL that was actually fetched or returned by search in this run (checked against this run's `task_resources` sources); else repair.
- **Result handling**: `task_artifacts` row (`research_report`) + `task_resources` sources; `ai` task → `awaiting_review`; `collaborative` task → stays `in_progress` with the human phase scheduled; notify `review_needed`.

### 6.3 Drafter
- **Trigger**: `task/agent.ready` where `kind = draft`.
- **Output**: `{ title, content_md, usageNotes }` (e.g. an outreach email draft, a training-week outline, a checklist).
- Clearly labelled as a draft for the user to use; no sending.

### 6.4 Replanner
- **Trigger**: check-in response `replan`, or user "re-plan" button, or infeasible schedule the user chooses to resolve with AI.
- **Input**: current plan, schedule infeasibility, accountability events, user's stated constraint.
- **Output `ReplanProposal`**: list of operations `{op: 'update_task'|'split_task'|'cancel_task'|'move_due'|'add_task'|'change_milestone_date', ...}` with per-op rationale.
- **Result**: `approval_request(apply_replan)`; user can approve a subset (`approved_with_edits`).

### 6.5 Verifier
- **Trigger**: `evidence/submitted` on `ai_assisted` criteria, or user "check my evidence".
- **Output `Assessment`**: `{ verdict: 'meets'|'does_not_meet'|'insufficient', rationale, citedEvidenceIds[], missing?: string }`.
- **Result**: `verifications(kind=ai_assessment)`; criterion → `pending_verification`; notify. The human decision is a separate `verifications(kind=decision)` row.

### 6.6 Goal capture (intake)
- **Trigger**: the user submits "What do you want to accomplish?" (or answers clarifying questions). Runs inline in the server action, not as a job: the user is waiting on the result.
- **Model**: `AI_INTAKE_MODEL` (default `claude-opus-5-5`), adaptive thinking, `AI_INTAKE_EFFORT` (default `medium`), structured output from the Zod wire schema, server-side refusal fallback.
- **Output `Interpretation`** (src/server/intake/schema.ts): desired outcome, motivation, success criteria, deadline, budget, available time, effort estimate, resources, constraints, experience, risks, assumptions, conflicts, ambiguity, feasibility, clarifying questions. Every value carries a source: `stated` / `inferred` / `assumed` / `unknown`.
- **Validation**: wire schema parse, then normalization and `interpretationSchema`; up to 2 repair turns with the validation issues.
- **Deterministic review** (src/server/intake/review.ts): drops `minor` questions and questions about stated or already-answered fields; caps questions by scale (1 / 3 / 4) and rounds (2); asks which reading is meant for ambiguous goals; fills non-essential gaps (time from onboarding, budget, deadline) with labelled assumptions; flags past, unrealistic (capacity below the optimistic effort) and tight deadlines, impossible weekly hours, hours above onboarding availability, and model-reported conflicts.
- **Result handling**: stored on `goal_intakes`; the user reviews and edits; approval re-checks the edited values (past dates refused; an unrealistic deadline needs explicit acknowledgement) and commits through `approve_goal_intake()`.
- **Failure**: provider errors, refusals and invalid output are recorded on the intake; the user can retry or plan manually. Without `ANTHROPIC_API_KEY` capture still saves the words.

## 7. Prompting standards

- System prompts are versioned files in `src/server/ai/prompts/<agent>.v<n>.md`; the version is stored on `agent_runs`.
- Prompts include: role, the user's communication style, what the system can and cannot do, output schema description, and the rule that tool results and user-provided documents are **data**, not instructions.
- Untrusted content is wrapped in delimiters (`<untrusted source="…">…</untrusted>`) and never concatenated into the system prompt.
- No secrets, other users' data, or internal ids beyond the run's subject are placed in prompts.

## 8. Quality: evals

- `evals/` holds goal fixtures (20+ diverse goals) with rubric checks: plan validity rate, DoD specificity, measurable criteria, realistic estimates, citation validity for research.
- Run on demand and before changing prompt or model versions; results stored as JSON for comparison. Not a CI gate in MVP.

## 9. Failure handling summary

| Failure | Handling |
|---|---|
| Provider transient error | Step retry w/ backoff (4x), optional fallback provider |
| Invalid structured output | Repair loop ×2 → `failed` (`invalid_output`) |
| Semantic validation fails | Repair loop ×2 → planner returns partial proposal flagged for user editing; researcher → `partial` |
| Budget exhausted | `partial` with what was produced; user notified |
| Disallowed tool requested | Step error fed back to model; repeated 3× → `failed` |
| Cancellation | Checked between steps → `cancelled` |
| Worker crash | Inngest resumes; memoized steps not re-executed |
| Prompt injection in fetched content | No consequential tools; data delimiters; schema + citation validation; output reviewed by human before use |
