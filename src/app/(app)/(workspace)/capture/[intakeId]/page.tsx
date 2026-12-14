import type { Metadata } from "next";
import { AssumptionList, CheckList } from "@/components/intake/parts";
import { QuestionsForm } from "@/components/intake/questions-form";
import { RetryPanel } from "@/components/intake/retry-panel";
import { ReviewForm } from "@/components/intake/review-form";
import { Disclosure, PageHeader, Section } from "@/components/work/primitives";
import { loadCapture } from "@/server/views/capture";

export const metadata: Metadata = { title: "Review your goal" };
// Answering questions re-reads the goal with Claude, which can take a while.
export const maxDuration = 300;

const SCALE = { simple_task: "A quick task", project: "A project of a few weeks", multi_month: "A goal of several months" } as const;

export default async function CapturePage({ params }: PageProps<"/capture/[intakeId]">) {
  const { intakeId } = await params;
  const c = await loadCapture(intakeId);
  const i = c.interpretation;
  const asking = c.status === "needs_answers" && i && i.clarifyingQuestions.length > 0;
  const blocked = i?.checks.some((x) => x.kind === "deadline_unrealistic") ?? false;

  return (
    <div className="grid gap-10">
      <PageHeader eyebrow="New goal" title={asking ? "A few questions first" : i ? "Here’s what I understood" : "Your goal"}>
        {asking
          ? "Only what changes the plan. Skip any you like: UNBOUND will use the assumption shown."
          : i
            ? "Check it, change anything that’s off, then approve. UNBOUND plans from this."
            : null}
      </PageHeader>

      <figure className="grid gap-1.5">
        <figcaption className="text-muted-foreground text-[0.8125rem] font-medium">In your words</figcaption>
        <blockquote className="border-primary/40 border-l-2 pl-4 text-lg leading-relaxed text-pretty whitespace-pre-wrap">
          {c.originalIntent}
        </blockquote>
      </figure>

      {c.status === "failed" || !i ? (
        <RetryPanel
          intakeId={c.id}
          goalId={c.goalId}
          message={c.error?.message ?? "Something went wrong."}
          canRetry={c.error?.code !== "not_configured" && !c.preview}
        />
      ) : (
        <>
          {asking ? (
            <Section title="Questions" id="questions">
              <QuestionsForm intakeId={c.id} revision={c.revision} questions={i.clarifyingQuestions} />
            </Section>
          ) : null}

          {i.checks.length ? (
            <Section title="Before you approve" id="checks">
              <CheckList checks={i.checks} />
            </Section>
          ) : null}

          <Section
            title={asking ? "Draft so far" : "Your goal"}
            id="review"
            description={`${SCALE[i.scale]}. ${asking ? "You can approve now; skipped questions use the assumptions below." : ""}`}
          >
            <ReviewForm
              key={c.revision}
              intakeId={c.id}
              revision={c.revision}
              interpretation={i}
              needsAcknowledgement={blocked}
              disabled={c.preview}
            />
          </Section>

          <Section
            title="Assumptions"
            id="assumptions"
            description="What UNBOUND filled in because you didn’t say. Change the matching field above if any is wrong."
          >
            <AssumptionList assumptions={i.assumptions} />
          </Section>

          {i.feasibility.reasoning || i.effortEstimate.basis ? (
            <Disclosure summary="How UNBOUND sized this">
              <div className="text-muted-foreground grid gap-2 text-sm">
                <p>
                  Roughly {Math.round(i.effortEstimate.lowHours)}–{Math.round(i.effortEstimate.highHours)} hours of your time
                  in total. {i.effortEstimate.basis}
                </p>
                {i.feasibility.reasoning ? <p>{i.feasibility.reasoning}</p> : null}
                {c.answers.length ? (
                  <ul className="grid gap-1">
                    {c.answers.map((a) => (
                      <li key={a.questionId}>
                        <span className="text-foreground/80">{a.question}</span> {a.answer ?? `Skipped (${a.assumptionIfSkipped})`}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </Disclosure>
          ) : null}
        </>
      )}
    </div>
  );
}
