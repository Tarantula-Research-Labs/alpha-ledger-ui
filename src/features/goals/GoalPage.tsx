"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { readRemembered, writeRemembered } from "@/core/remember";
import { Button, ButtonLink, Dialog, EmptyState, inputClass, PageHeader } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { useLedger } from "@/data/LedgerProvider";
import { Composer } from "@/features/chats/Composer";
import { Messages } from "@/features/chats/Messages";
import { ServerGate } from "@/features/experiments/ServerGate";
import { checkModels, knownModels, type ModelStatus } from "@/features/study/study";
import { ApiError } from "@/core/api";
import { deleteGoal, errorText, getGoal, renameGoal, sayToGoal, startGoal, type Goal, type GoalSummary } from "./goals";
import g from "./goals.module.css";

const MODEL_KEY = "goals.model";
const BACK = { href: "/playlists", label: "All playlists" };

const PARTS: { key: keyof GoalSummary; label: string }[] = [
  { key: "goal", label: "Goal" },
  { key: "knows", label: "You know already" },
  { key: "target", label: "Level you want" },
  { key: "time", label: "Time" },
  { key: "style", label: "Theory or coding" },
  { key: "language", label: "Language" },
  { key: "notes", label: "Also" },
];

/** The model to start with: the goal's own, else the last one you used here, else the first Gemini one (free), as long as it answers. */
function pickModel(models: ModelStatus[], current: string, goalModel: string | undefined): string {
  const ok = models.filter((m) => m.ok);
  const saved = readRemembered<string>(MODEL_KEY);
  const named = [current, goalModel, saved].map((name) => ok.find((m) => m.name === name)).find(Boolean);
  return (named ?? ok.find((m) => m.provider !== "openai") ?? ok[0])?.name ?? "";
}

function Summary({ summary }: { summary: GoalSummary }) {
  return (
    <section className={g.summary} aria-label="What I understood">
      <h2>What I understood</h2>
      <dl>
        {PARTS.filter((p) => summary[p.key]).map((p) => (
          <div key={p.key}>
            <dt>{p.label}</dt>
            <dd>{summary[p.key]}</dd>
          </div>
        ))}
      </dl>
      <p className={g.hint}>Something wrong? Say so in the chat and it is corrected here. Building the study path from this is the next part of the app, and isn&apos;t ready yet.</p>
    </section>
  );
}

// One goal: the conversation with a model that asks what you know and want, and beside it what the model understood.
// id = "new" is an empty page: the goal is made on the server when the model answers your first message.
export function GoalPage({ id }: { id: string }) {
  const router = useRouter();
  const { server } = useLedger();
  const isNew = id === "new";
  const [goal, setGoal] = useState<Goal | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; missing: boolean } | null>(null);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<ModelStatus[] | null>(() => knownModels());
  const [model, setModel] = useState("");
  const [checking, setChecking] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setGoal(await getGoal(id));
    } catch (e) {
      setLoadError({ message: errorText(e, "The goal couldn't be loaded."), missing: e instanceof ApiError && (e.status === 404 || e.status === 422) });
    }
  }, [id]);

  useEffect(() => {
    if (!isNew && server === "ready") void load();
  }, [isNew, server, load]);

  const check = useCallback(async (again: boolean) => {
    setChecking(true);
    try {
      setModels(await checkModels(again));
      setCheckFailed(false);
    } catch {
      setCheckFailed(true);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void check(false);
  }, [check]);

  // Pick the model once the models and the goal are in.
  const goalModel = goal?.card.model;
  useEffect(() => {
    if (models && (isNew || goalModel)) setModel((m) => pickModel(models, m, goalModel));
  }, [models, isNew, goalModel]);

  async function send(text: string): Promise<boolean> {
    if (waiting !== null) return false;
    setWaiting(text);
    setError(null);
    try {
      if (isNew) router.replace(`/playlists/goals/${(await startGoal(text, model)).card.id}`);
      else setGoal(await sayToGoal(id, text, model));
      return true;
    } catch (e) {
      setError(errorText(e, "The message couldn't be sent."));
      return false;
    } finally {
      setWaiting(null);
    }
  }

  async function rename() {
    if (!renaming?.trim()) return;
    setBusy(true);
    try {
      const card = await renameGoal(id, renaming.trim());
      setGoal((x) => x && { ...x, card });
    } catch (e) {
      setError(errorText(e, "The goal couldn't be renamed."));
    } finally {
      setBusy(false);
      setRenaming(null);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await deleteGoal(id);
      router.push("/playlists");
    } catch (e) {
      setError(errorText(e, "The goal couldn't be deleted."));
      setRemoving(false);
      setBusy(false);
    }
  }

  const summary = goal?.summary ?? null;
  let body;
  if (loadError) {
    body = (
      <EmptyState title={loadError.missing ? "This goal isn't here" : "The goal couldn't be loaded."} action={loadError.missing ? <ButtonLink href="/playlists">All playlists</ButtonLink> : <Button onClick={() => void load()}>Try again</Button>}>
        <p>{loadError.missing ? "It may have been deleted." : loadError.message}</p>
      </EmptyState>
    );
  } else if (!isNew && !goal) {
    body = <GearSpinner label="Loading the goal…" />;
  } else {
    body = (
      <div className={g.layout} data-summary={summary ? true : undefined}>
        <div className={g.chat}>
          <Messages
            lines={[...(goal?.messages ?? []), ...(waiting ? [{ role: "user" as const, text: waiting }] : [])]}
            empty={
              <div className={g.empty}>
                <p>What do you want to master, and why? Say as much as you like: what you know already, the level you want, and how much time you have.</p>
                <p className={g.hint}>For example: “I want to master time series analysis for trading. I know basic statistics and Python, and have about 6 hours a week.”</p>
              </div>
            }
          >
            {waiting !== null && <GearSpinner label="Thinking… this can take up to a minute when the model is busy." />}
          </Messages>
          <Composer
            draftKey={`goal.draft|${id}`}
            placeholder={isNew ? "I want to master…" : summary ? "Correct or add something…" : "Your answer…"}
            onAsk={send}
            waiting={waiting !== null}
            error={error}
            note={isNew ? "It asks 4 or 5 short questions, then sums up what it understood." : "You can change the model at any time."}
            models={models}
            checking={checking}
            checkFailed={checkFailed}
            model={model}
            onModel={(name) => {
              setModel(name);
              writeRemembered(MODEL_KEY, name);
            }}
            onRecheck={() => void check(true)}
          />
        </div>
        {summary && <Summary summary={summary} />}
      </div>
    );
  }

  return (
    <div className={g.page}>
      <PageHeader
        title={isNew ? "New goal" : (goal?.card.title ?? "Goal")}
        back={BACK}
        actions={
          goal && (
            <div className={g.actions}>
              <Button onClick={() => setRenaming(goal.card.title)} disabled={waiting !== null}>
                Rename
              </Button>
              <Button variant="quiet" onClick={() => setRemoving(true)} disabled={waiting !== null}>
                Delete
              </Button>
            </div>
          )
        }
      />
      <ServerGate>{body}</ServerGate>
      <Dialog open={renaming !== null} onClose={() => !busy && setRenaming(null)} title="Rename this goal">
        <form
          className={g.form}
          onSubmit={(e) => {
            e.preventDefault();
            void rename();
          }}
        >
          <input className={inputClass} value={renaming ?? ""} onChange={(e) => setRenaming(e.target.value)} maxLength={100} aria-label="Goal name" disabled={busy} autoFocus />
          <div className={g.actions}>
            <Button variant="quiet" onClick={() => setRenaming(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={busy || !renaming?.trim()}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </Dialog>
      <Dialog open={removing} onClose={() => !busy && setRemoving(false)} title="Delete this goal?">
        <div className={g.form}>
          <p>The goal disappears from your list. A copy of its conversation stays in storage, but this page can&apos;t bring it back.</p>
          <div className={g.actions}>
            <Button variant="quiet" onClick={() => setRemoving(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void remove()} disabled={busy}>
              {busy ? "Deleting…" : "Delete"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
