"use client";

import { useState } from "react";
import { readRemembered, writeRemembered } from "@/core/remember";
import { Button, inputClass } from "@/core/ui";
import { checkAnswers, errorText, newCheckpoint, type Checkpoint, type StudyPath } from "./goals";
import g from "./goals.module.css";

const VERDICT = { right: "Right", partly: "Partly right", wrong: "Not right" };

interface Props {
  goalId: string;
  /** The stage's place in the path, and its name. */
  stage: number;
  name: string;
  checkpoint: Checkpoint | undefined;
  model: string;
  /** Every video of the stage is watched. */
  watchedAll: boolean;
  disabled: boolean;
  onPath: (p: StudyPath) => void;
}

// The checkpoint at the end of a stage: a few questions and a task, your answers, and what the model says about them.
// Unsent answers are kept in this browser.
export function CheckpointCard({ goalId, stage, name, checkpoint, model, watchedAll, disabled, onPath }: Props) {
  const draftKey = `goal.checkpoint|${goalId}|${name}`;
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<string[] | null>(null); // null: show what is saved
  const [busy, setBusy] = useState<"new" | "check" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answers = drafts ?? readRemembered<string[]>(draftKey) ?? checkpoint?.answers ?? [];
  const checked = checkpoint?.results.filter((r) => r !== null) ?? [];

  function write(n: number, text: string) {
    const next = (checkpoint?.questions ?? []).map((_, i) => (i === n ? text : (answers[i] ?? "")));
    setDrafts(next);
    writeRemembered(draftKey, next);
  }

  async function run(what: "new" | "check") {
    setBusy(what);
    setError(null);
    try {
      const next = await (what === "new" ? newCheckpoint(goalId, stage, model) : checkAnswers(goalId, stage, (checkpoint?.questions ?? []).map((_, i) => answers[i] ?? ""), model));
      writeRemembered(draftKey, null);
      setDrafts(null);
      if (next) onPath(next);
      setOpen(true);
    } catch (e) {
      setError(errorText(e, what === "new" ? "The checkpoint couldn't be made." : "Your answers couldn't be checked."));
    } finally {
      setBusy(null);
    }
  }

  const locked = busy !== null || disabled || !model;
  return (
    <section className={`${g.summary} ${g.checkpoint}`} aria-label={`Checkpoint: ${name}`}>
      <div className={g.pathHead}>
        <div>
          <h3>Checkpoint</h3>
          <p className={g.hint}>
            {checked.length > 0
              ? `${checked.filter((r) => r.verdict === "right").length} of ${checkpoint!.questions.length} right`
              : checkpoint
                ? "Questions ready to answer."
                : watchedAll
                  ? "You have watched this stage. See what stayed: 4 questions and a small task."
                  : "4 questions and a small task, for when you have watched this stage."}
          </p>
        </div>
        <div className={g.actions}>
          {checkpoint && (
            <Button onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? "Hide" : "Show"}
            </Button>
          )}
          {(!checkpoint || open) && (
            <Button variant={!checkpoint && watchedAll ? "primary" : "default"} onClick={() => void run("new")} disabled={locked}>
              {busy === "new" ? "Writing questions…" : checkpoint ? "New questions" : "Start checkpoint"}
            </Button>
          )}
        </div>
      </div>
      {error && (
        <p className={g.hint} data-failed role="alert">
          {error}
        </p>
      )}
      {open && checkpoint && (
        <form
          className={g.questions}
          onSubmit={(e) => {
            e.preventDefault();
            void run("check");
          }}
        >
          {checkpoint.questions.map((q, i) => {
            const result = checkpoint.results[i];
            return (
              <div key={i} className={g.question}>
                <label>
                  <span>
                    {i + 1}. {q.kind === "task" && <strong>Task: </strong>}
                    {q.q}
                  </span>
                  <textarea className={inputClass} rows={q.kind === "task" ? 6 : 3} value={answers[i] ?? ""} onChange={(e) => write(i, e.target.value)} maxLength={6000} disabled={busy !== null} placeholder={q.kind === "task" ? "Your code, or what you found" : "Your answer"} />
                </label>
                {result && (
                  <p className={g.verdict} data-verdict={result.verdict}>
                    <strong>{VERDICT[result.verdict]}.</strong> {result.feedback}
                  </p>
                )}
              </div>
            );
          })}
          {checkpoint.review && <p className={g.missing}>Watch again: {checkpoint.review}</p>}
          <div className={g.actions}>
            <Button variant="primary" type="submit" disabled={locked || !answers.some((x) => x.trim())}>
              {busy === "check" ? "Checking…" : checked.length > 0 ? "Check again" : "Check my answers"}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
