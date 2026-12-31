"use client";

import { useCallback, useEffect, useState } from "react";
import { readRemembered, writeRemembered } from "@/core/remember";
import { Button, ButtonLink, EmptyState, PageHeader, inputClass } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { ServerGate } from "@/features/experiments/ServerGate";
import { checkModels, knownModels, modelLabel, type ModelStatus } from "@/features/study/study";
import { applySort, clock, errorText, MAX_SORT, planSort, usePlaylists, videoCount, type SortPlan, type SortVideo } from "./playlists";
import pl from "./playlists.module.css";

const MODEL_KEY = "playlists.sortModel";
const STAY = "";

/** The saved model if it still answers, else the first Gemini one (free), else any. */
function pickModel(models: ModelStatus[], current: string): string {
  const ok = models.filter((m) => m.ok);
  const saved = readRemembered<string>(MODEL_KEY);
  return (ok.find((m) => m.name === current) ?? ok.find((m) => m.name === saved) ?? ok.find((m) => m.provider !== "openai") ?? ok[0])?.name ?? "";
}

/** One playlist of the plan while you edit it. `existing` is the name of your own playlist it stands for; another name makes a new one. */
interface Group {
  key: string;
  title: string;
  toId: string | null;
  existing: string | null;
}

// The plan: every suggested playlist with its videos. Rename one, move a video to another one, or drop one (its videos stay where they are).
function PlanEditor({ plan, onDone, onBack }: { plan: SortPlan; onDone: (to: string[], videos: number) => void; onBack: () => void }) {
  const [groups, setGroups] = useState<Group[]>(() => plan.groups.map((g, i) => ({ key: `g${i}`, title: g.title, toId: g.toId, existing: g.toId ? g.title : null })));
  const [place, setPlace] = useState<Record<number, string>>(() => Object.fromEntries(plan.groups.flatMap((g, i) => g.videos.map((n) => [n, `g${i}`]))));
  const [made, setMade] = useState(plan.groups.length);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inGroup = (key: string) => plan.videos.filter((v) => (place[v.n] ?? STAY) === key);
  const used = groups.filter((g) => inGroup(g.key).length > 0);
  const moving = used.reduce((n, g) => n + inGroup(g.key).length, 0);
  const names = used.map((g) => g.title.trim().toLowerCase());
  const problem = names.includes("") ? "Give every playlist a name." : new Set(names).size < names.length ? "Two playlists have the same name." : null;

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      const r = await applySort(
        used.map((g) => ({ to: g.toId && g.title.trim() === g.existing ? { toId: g.toId } : { newTitle: g.title.trim() }, videos: inGroup(g.key) })),
        plan.model,
      );
      onDone(r.action.to, moving);
    } catch (e) {
      setError(errorText(e, "The videos couldn't be moved."));
      setBusy(false);
    }
  }

  const rows = (videos: SortVideo[]) => (
    <ul className={pl.movedList}>
      {videos.map((v) => (
        <li key={v.n} className={pl.movedRow}>
          <div className={pl.actionText}>
            <span>{v.title}</span>
            <span className={pl.cardMeta}>
              {clock(v.durationSeconds)} · {v.channel} · in {v.from.map((f) => `“${f.title}”`).join(", ")}
            </span>
          </div>
          <select
            className={`${inputClass} ${pl.placePick}`}
            value={place[v.n] ?? STAY}
            onChange={(e) => setPlace({ ...place, [v.n]: e.target.value })}
            disabled={busy}
            aria-label={`Where “${v.title}” goes`}
          >
            <option value={STAY}>Leave where it is</option>
            {groups.map((g) => (
              <option key={g.key} value={g.key}>
                {g.title.trim() || "(no name)"}
              </option>
            ))}
          </select>
        </li>
      ))}
    </ul>
  );

  const left = inGroup(STAY);
  return (
    <div className={pl.history}>
      <div className={pl.planBar}>
        <div className={pl.actionText}>
          <strong>
            {modelLabel(plan.model)} suggests {groups.length === 0 ? "leaving everything where it is" : "this"}
          </strong>
          <span className={pl.hint}>Nothing has moved yet. Rename playlists, move videos between them, or drop one. History can undo it afterwards.</span>
          {(error ?? problem) && (
            <span className={pl.hint} data-failed role="alert">
              {error ?? problem}
            </span>
          )}
        </div>
        <div className={pl.actions}>
          <Button variant="quiet" onClick={onBack} disabled={busy}>
            Start again
          </Button>
          <Button
            onClick={() => {
              setGroups([...groups, { key: `g${made}`, title: "New playlist", toId: null, existing: null }]);
              setMade(made + 1);
            }}
            disabled={busy}
          >
            Add a playlist
          </Button>
          <Button variant="primary" onClick={() => void apply()} disabled={busy || moving === 0 || problem !== null}>
            {busy ? "Moving…" : `Move ${videoCount(moving)}`}
          </Button>
        </div>
      </div>
      {groups.map((g) => {
        const videos = inGroup(g.key);
        return (
          <section key={g.key} className={pl.action} aria-label={g.title}>
            <div className={pl.actionHead}>
              <div className={pl.actionText}>
                <input
                  className={inputClass}
                  value={g.title}
                  onChange={(e) => setGroups(groups.map((x) => (x.key === g.key ? { ...x, title: e.target.value } : x)))}
                  maxLength={150}
                  disabled={busy}
                  aria-label="Playlist name"
                />
                <span className={pl.cardMeta}>
                  {videoCount(videos.length)} · {g.toId && g.title.trim() === g.existing ? "added to your existing playlist" : "new playlist"}
                </span>
              </div>
              <Button
                variant="quiet"
                onClick={() => {
                  setGroups(groups.filter((x) => x.key !== g.key));
                  setPlace(Object.fromEntries(Object.entries(place).filter(([, key]) => key !== g.key)));
                }}
                disabled={busy}
                aria-label={`Drop “${g.title}”`}
              >
                Drop
              </Button>
            </div>
            {videos.length > 0 && rows(videos)}
          </section>
        );
      })}
      {left.length > 0 && (
        <section className={pl.action} aria-label="Staying where they are">
          <div className={pl.actionText}>
            <strong>Staying where they are</strong>
            <span className={pl.cardMeta}>{videoCount(left.length)}</span>
          </div>
          {rows(left)}
        </section>
      )}
    </div>
  );
}

// Sort playlists into topics with a model: pick playlists and a model, look at (and edit) what it suggests, then move the videos.
export function SortPage() {
  const { cards, loading, error, reload } = usePlaylists();
  const [picked, setPicked] = useState<string[]>([]);
  const [instruction, setInstruction] = useState("");
  const [useMine, setUseMine] = useState(true);
  const [models, setModels] = useState<ModelStatus[] | null>(() => knownModels());
  const [model, setModel] = useState("");
  const [checking, setChecking] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [plan, setPlan] = useState<SortPlan | null>(null);
  const [done, setDone] = useState<{ to: string[]; videos: number } | null>(null);

  const check = useCallback(async (fresh: boolean) => {
    setChecking(true);
    try {
      const result = await checkModels(fresh);
      setModels(result);
      setModel((m) => pickModel(result, m));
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

  const full = (cards ?? []).filter((c) => c.videoCount > 0);
  const total = full.filter((c) => picked.includes(c.id)).reduce((n, c) => n + c.videoCount, 0);

  async function ask() {
    setAsking(true);
    setAskError(null);
    try {
      setPlan(await planSort(full.filter((c) => picked.includes(c.id)).map((c) => c.id), model, instruction.trim(), useMine));
    } catch (e) {
      setAskError(errorText(e, "The model couldn't be asked."));
    } finally {
      setAsking(false);
    }
  }

  const option = (m: ModelStatus) => (
    <option key={m.name} value={m.name} disabled={!m.ok}>
      {modelLabel(m.name)}
      {m.ok ? "" : ` – ${m.reason ?? "not answering"}`}
    </option>
  );

  let body;
  if (done) {
    body = (
      <EmptyState title={`${videoCount(done.videos)} moved`} action={<ButtonLink href="/playlists" variant="primary">All playlists</ButtonLink>}>
        <p>They are now in {done.to.map((t) => `“${t}”`).join(", ")}. To put them back, open History on the Playlists page.</p>
      </EmptyState>
    );
  } else if (plan) {
    body = (
      <PlanEditor
        plan={plan}
        onDone={(to, videos) => {
          setDone({ to, videos });
          setPlan(null);
        }}
        onBack={() => setPlan(null)}
      />
    );
  } else if (loading) {
    body = <GearSpinner label="Loading your playlists…" />;
  } else if (error) {
    body = (
      <EmptyState title="The playlists couldn't be loaded." action={<Button onClick={() => void reload()}>Try again</Button>}>
        <p>{error}</p>
      </EmptyState>
    );
  } else if (full.length === 0) {
    body = (
      <EmptyState title="No videos to sort" action={<ButtonLink href="/playlists">All playlists</ButtonLink>}>
        <p>Add a playlist with videos first.</p>
      </EmptyState>
    );
  } else {
    body = (
      <div className={pl.history}>
        <section className={pl.action} aria-label="Playlists to sort">
          <div className={pl.actionHead}>
            <strong>Playlists to sort</strong>
            <span className={pl.hint} data-failed={total > MAX_SORT || undefined}>
              {total} of up to {MAX_SORT} videos
            </span>
          </div>
          <div className={pl.sortList}>
            {full.map((c) => (
              <label key={c.id} className={pl.all}>
                <input
                  type="checkbox"
                  checked={picked.includes(c.id)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, c.id] : picked.filter((id) => id !== c.id))}
                  disabled={asking}
                />
                <span>
                  {c.title} <span className={pl.cardMeta}>· {videoCount(c.videoCount)}</span>
                </span>
              </label>
            ))}
          </div>
        </section>
        <section className={pl.action} aria-label="How to sort">
          <label className={pl.field}>
            Instruction (optional)
            <textarea className={inputClass} rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={1000} disabled={asking} placeholder="e.g. Separate theory from coding, and keep options pricing on its own" />
          </label>
          <label className={pl.all}>
            <input type="checkbox" checked={useMine} onChange={(e) => setUseMine(e.target.checked)} disabled={asking} />
            Also use my existing playlists when one fits
          </label>
          <div className={pl.field}>
            <label htmlFor="sort-model">Model</label>
            <div className={pl.modelLine}>
              <select
                id="sort-model"
                className={inputClass}
                value={model}
                onChange={(e) => {
                  setModel(e.target.value);
                  writeRemembered(MODEL_KEY, e.target.value);
                }}
                disabled={asking || !models}
              >
                {model === "" && <option value="">{checking ? "Checking which models answer…" : "No model is answering"}</option>}
                <optgroup label="Gemini">{models?.filter((m) => m.provider !== "openai").map(option)}</optgroup>
                <optgroup label="OpenAI (costs a little)">{models?.filter((m) => m.provider === "openai").map(option)}</optgroup>
              </select>
              <Button variant="quiet" onClick={() => void check(true)} disabled={checking || asking}>
                {checking ? "Checking…" : "Recheck"}
              </Button>
            </div>
          </div>
          <p className={pl.hint}>The model sees only titles and channel names. You see its plan before anything moves.</p>
          {checkFailed && (
            <p className={pl.hint} data-failed role="alert">
              Couldn&apos;t check the models. Try Recheck.
            </p>
          )}
          {askError && (
            <p className={pl.hint} data-failed role="alert">
              {askError}
            </p>
          )}
          <div className={pl.dialogActions}>
            <Button variant="primary" onClick={() => void ask()} disabled={asking || !model || total === 0 || total > MAX_SORT}>
              {asking ? "Thinking… this can take a minute" : "Suggest a plan"}
            </Button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className={pl.page}>
      <PageHeader title="Sort with AI" back={{ href: "/playlists", label: "All playlists" }} sub="A model groups your videos by topic. You decide what moves." />
      <ServerGate>{body}</ServerGate>
    </div>
  );
}
