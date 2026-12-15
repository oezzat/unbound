# Evals

Quality checks for UNBOUND's agents against the real model. They are run on demand, before changing a prompt or a model, and are not a CI gate (docs/AGENT_DESIGN.md §8).

## Planner (`evals/planning/`)

- `cases.ts`: 24 real-world goals across health, money, career, learning, business, life admin, home, creative work and events, at every scale. Some are regulated (a professional must be consulted), one has an impossible deadline, one is a weekend chore that should get a handful of tasks. Each case says what a good plan must contain.
- `rubric.ts`: deterministic checks applied to every plan: no repairable validation errors, no loops, every goal criterion addressed, milestone and task counts that fit the goal, focused-session sizing, specific definitions of done, verb-first titles, no unused or duplicate tasks, uncertainty reduced early, distant work left high level, fits the deadline; plus the case's own expectations.

```bash
ANTHROPIC_API_KEY=... pnpm eval:plan                       # all cases
EVAL_CASES=run-10k,renew-passport pnpm eval:plan           # some cases
AI_PLANNER_MODEL=... AI_PLANNER_EFFORT=high pnpm eval:plan # compare a model or effort
```

Each run writes `evals/results/planning-<timestamp>.json` with a summary (cases fully passing, mean score, most common failed checks) and every plan, so runs can be compared. `tests/unit/planning-evals.test.ts` checks the cases and the rubric offline.
