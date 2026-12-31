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
import { buildPath, deleteGoal, errorText, getGoal, getPath, renameGoal, sayToGoal, startGoal, type Goal, type GoalSummary, type StudyPath } from "./goals";
import { PathView } from "./PathView";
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

function Summary({ summary, hasPath, onBuild, starting, error }: { summary: GoalSummary; hasPath: boolean; onBuild: () => void; starting: boolean; error: string | null }) {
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
      <p className={g.hint}>Something wrong? Say so in the chat and it is corrected here.</p>
      {!hasPath && (
        <>
          <Button variant="primary" onClick={onBuild} disabled={starting}>
            {starting ? "Starting…" : "Build my path"}
          </Button>
          <p className={g.hint}>It goes through all your playlists and searches YouTube for every topic, with the model picked in the chat. It takes a few minutes and changes no playlist.</p>
        </>
      )}
      {error && (
        <p className={g.hint} data-failed role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

// One goal, in two views: its questions (a model asks what you know and want, and sums it up beside the chat) and the study path built from it,
// with a chat beside it to change the path (on a narrow screen that chat is a view of its own).
// id = "new" is an empty page: the goal is made on the server when the model answers your first message.
export function GoalPage({ id }: { id: string }) {
  const router = useRouter();
  const { server } = useLedger();
  const isNew = id === "new";
  const [goal, setGoal] = useState<Goal | null>(null);
  const [path, setPath] = useState<StudyPath | null>(null);
  const [view, setView] = useState<"path" | "talk" | "chat">("chat");
  const [starting, setStarting] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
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
      const [nextGoal, nextPath] = await Promise.all([getGoal(id), getPath(id)]);
      setGoal(nextGoal);
      setPath(nextPath);
      if (nextPath) setView("path");
    } catch (e) {
      setLoadError({ message: errorText(e, "The goal couldn't be loaded."), missing: e instanceof ApiError && (e.status === 404 || e.status === 422) });
    }
  }, [id]);

  useEffect(() => {
    if (!isNew && server === "ready") void load();
  }, [isNew, server, load]);

  // While the path is being built, look every few seconds how far it is.
  const building = path?.state === "building";
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(() => {
      getPath(id).then(setPath, () => {}); // a missed look doesn't matter: the next one comes
    }, 4000);
    return () => clearInterval(timer);
  }, [building, id]);

  async function build(again: boolean) {
    setStarting(true);
    setBuildError(null);
    try {
      setPath(await buildPath(id, model || goal!.card.model, again));
      setView("path");
    } catch (e) {
      setBuildError(errorText(e, "The path couldn't be started."));
    } finally {
      setStarting(false);
    }
  }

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
      else {
        setGoal(await sayToGoal(id, text, model));
        if (path) setPath(await getPath(id).catch(() => path)); // a changed goal marks the path as out of date
      }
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
  const pick = {
    models,
    checking,
    checkFailed,
    model,
    onModel: (name: string) => {
      setModel(name);
      writeRemembered(MODEL_KEY, name);
    },
    onRecheck: () => void check(true),
  };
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
      <div className={g.layout} data-summary={summary ? true : undefined} hidden={view !== "chat" && path !== null}>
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
            {...pick}
          />
        </div>
        {summary && <Summary summary={summary} hasPath={path !== null} onBuild={() => void build(false)} starting={starting} error={path ? null : buildError} />}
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
      <ServerGate>
        {path && !loadError && (
          <div className={g.views} role="group" aria-label="View">
            <button type="button" aria-pressed={view === "path"} onClick={() => setView("path")}>
              Study path
            </button>
            <button type="button" className={g.narrowOnly} aria-pressed={view === "talk"} onClick={() => setView("talk")}>
              Change by chat
            </button>
            <button type="button" aria-pressed={view === "chat"} onClick={() => setView("chat")}>
              Goal and summary
            </button>
          </div>
        )}
        {path && !loadError && view !== "chat" && (
          <>
            {buildError && (
              <p className={g.hint} data-failed role="alert">
                {buildError}
              </p>
            )}
            <PathView goalId={id} path={path} pick={pick} talking={view === "talk"} onPath={setPath} onBuild={(again) => void build(again)} starting={starting} />
          </>
        )}
        {body}
      </ServerGate>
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
          <p>The goal and its study path disappear from your list; a playlist you finalized stays. A copy of its conversation stays in storage, but this page can&apos;t bring it back.</p>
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
