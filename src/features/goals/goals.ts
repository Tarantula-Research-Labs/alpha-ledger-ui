"use client";

// Goals: what you want to master. A model asks a few questions about it and sums up what it understood; the study path is built from that.
import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest } from "@/core/api";
import { useLedger } from "@/data/LedgerProvider";
import { getPlaylist } from "@/features/playlists/playlists";

export const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export interface GoalCard {
  id: string;
  title: string;
  /** "asking" = still being asked questions; "ready" = there is a summary. */
  state: "asking" | "ready";
  /** The study path: null = none yet; "stopped" = not finished, it can be continued. */
  path: "building" | "ready" | "stopped" | null;
  /** "5/24": watched and all videos of the path. */
  progress: string | null;
  /** The model asked last. */
  model: string;
  updatedAt: string;
}

export interface GoalMessage {
  role: "user" | "model";
  text: string;
  at: string;
  model?: string;
}

/** What the model understood. A text is empty when you didn't say. */
export interface GoalSummary {
  title: string;
  goal: string;
  knows: string;
  target: string;
  time: string;
  style: string;
  language: string;
  notes: string;
}

export interface Goal {
  card: GoalCard;
  messages: GoalMessage[];
  summary: GoalSummary | null;
}

interface ServerCard {
  id: string;
  title: string;
  state: "asking" | "ready";
  path?: "building" | "ready" | "stopped" | null;
  progress?: string | null;
  model: string;
  updated_at: string;
}
type ServerGoal = { goal: ServerCard; messages: GoalMessage[]; summary: GoalSummary | null };

const toCard = (g: ServerCard): GoalCard => ({ id: g.id, title: g.title, state: g.state, path: g.path ?? null, progress: g.progress ?? null, model: g.model, updatedAt: g.updated_at });

// The server's list can lag a moment behind a change: what this browser has just seen wins.
const fresh = new Map<string, GoalCard>();
const hidden = new Set<string>();
const remember = (g: ServerCard): GoalCard => {
  const card = toCard(g);
  fresh.set(card.id, card);
  return card;
};
const toGoal = (g: ServerGoal): Goal => ({ card: remember(g.goal), messages: g.messages, summary: g.summary });

export async function listGoals(): Promise<GoalCard[]> {
  const r = await apiRequest<{ goals: ServerCard[] }>("/goals");
  const cards = new Map(r.goals.map((g) => [g.id, toCard(g)]));
  for (const [id, card] of fresh) cards.set(id, card);
  for (const id of hidden) cards.delete(id);
  return [...cards.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export const getGoal = async (id: string): Promise<Goal> => toGoal(await apiRequest<ServerGoal>(`/goals/${id}`));

/** Start a goal. It is only saved if the model answers. */
export const startGoal = async (goal: string, model: string): Promise<Goal> =>
  toGoal(await apiRequest<ServerGoal>("/goals", { method: "POST", body: JSON.stringify({ goal, model }) }));

/** Answer the model, or correct its summary. */
export const sayToGoal = async (id: string, text: string, model: string): Promise<Goal> =>
  toGoal(await apiRequest<ServerGoal>(`/goals/${id}/say`, { method: "POST", body: JSON.stringify({ text, model }) }));

export const renameGoal = async (id: string, title: string): Promise<GoalCard> =>
  remember(await apiRequest<ServerCard>(`/goals/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }));

/** Hide a goal. Its conversation stays in storage. */
export async function deleteGoal(id: string): Promise<void> {
  await apiRequest(`/goals/${id}`, { method: "DELETE" });
  fresh.delete(id);
  hidden.add(id);
}

/* ---------- The study path ---------- */

export interface PathPick {
  /** "course" = a whole YouTube playlist. */
  kind: "video" | "course";
  id: string;
  title: string;
  channel: string;
  durationSeconds: number;
  thumbnail: string;
  embeddable: boolean;
  views: number | null;
  /** Videos in a course. */
  count: number | null;
  /** Where it was found. */
  source: "mine" | "youtube";
  /** Your playlists that have it. */
  in: { id: string; title: string }[];
  reason: string;
}

export interface PathItem extends PathPick {
  /** The best one that wasn't picked, which Swap puts in its place. */
  other: PathPick | null;
}

export interface PathTopic {
  stage: string;
  title: string;
  level: string;
  covers: string;
  state: "waiting" | "done" | "failed";
  error: string | null;
  /** What no video covers. */
  missing: string;
  /** Why YouTube couldn't be searched for this topic (your own videos were still used). */
  youtubeError: string | null;
  picks: PathItem[];
}

/** A line of the conversation about the path. what = what the change really did. */
export interface PathLine extends GoalMessage {
  what?: string[];
}

/** Questions and a task on a stage, your answers, and what the model says about them. */
export interface Checkpoint {
  questions: { kind: "question" | "task"; q: string }[];
  answers: string[];
  /** One per question once your answers were checked; null for a question you left out. */
  results: ({ verdict: "right" | "partly" | "wrong"; feedback: string } | null)[];
  /** What to watch again. */
  review: string;
}

export interface StudyPath {
  state: "building" | "ready" | "stopped";
  /** What is being done right now. */
  step: string | null;
  error: string | null;
  hoursPerWeek: number | null;
  /** The goal has changed since the path was built. */
  outdated: boolean;
  topics: PathTopic[];
  /** The ids of the videos you watched. */
  watched: Set<string>;
  /** By the stage's name. */
  checkpoints: Record<string, Checkpoint>;
  /** The conversation in which you change the path. */
  chat: PathLine[];
  canUndo: boolean;
  /** The playlist made of it by Finalize; changed = the path isn't what the playlist was made of any more. */
  final: { playlistId: string; title: string; changed: boolean } | null;
}

interface ServerPick {
  kind: "video" | "course";
  id: string;
  title: string;
  channel: string;
  duration_seconds: number;
  thumbnail: string;
  embeddable: boolean;
  views: number | null;
  count: number | null;
  source: "mine" | "youtube";
  in: { id: string; title: string }[];
  reason?: string;
  other?: ServerPick | null;
}
interface ServerPath {
  path: {
    state: "building" | "ready" | "stopped";
    step: string | null;
    error: string | null;
    hours_per_week: number | null;
    outdated: boolean;
    /** The next five are missing on an older server. */
    watched?: Record<string, string>;
    checkpoints?: Record<string, Checkpoint>;
    chat?: PathLine[];
    can_undo?: boolean;
    final?: { playlist_id: string; title: string; changed: boolean } | null;
    topics: { stage: string; title: string; level: string; covers: string; state: "waiting" | "done" | "failed"; error?: string | null; missing?: string; youtube_error?: string | null; picks: ServerPick[] }[];
  } | null;
}

const toPick = (p: ServerPick): PathPick => ({
  kind: p.kind,
  id: p.id,
  title: p.title,
  channel: p.channel,
  durationSeconds: p.duration_seconds,
  thumbnail: p.thumbnail,
  embeddable: p.embeddable,
  views: p.views,
  count: p.count,
  source: p.source,
  in: p.in,
  reason: p.reason ?? "",
});

const toPath = ({ path: p }: ServerPath): StudyPath | null =>
  p && {
    state: p.state,
    step: p.step,
    error: p.error,
    hoursPerWeek: p.hours_per_week,
    outdated: p.outdated,
    watched: new Set(Object.keys(p.watched ?? {})),
    checkpoints: p.checkpoints ?? {},
    chat: p.chat ?? [],
    canUndo: p.can_undo ?? false,
    final: p.final ? { playlistId: p.final.playlist_id, title: p.final.title, changed: p.final.changed } : null,
    topics: p.topics.map((t) => ({
      stage: t.stage,
      title: t.title,
      level: t.level,
      covers: t.covers,
      state: t.state,
      error: t.error ?? null,
      missing: t.missing ?? "",
      youtubeError: t.youtube_error ?? null,
      picks: t.picks.map((x) => ({ ...toPick(x), other: x.other ? toPick(x.other) : null })),
    })),
  };

const pathCall = async (id: string, tail = "", body?: object) =>
  toPath(await apiRequest<ServerPath>(`/goals/${id}/path${tail}`, body && { method: "POST", body: JSON.stringify(body) }));

export const getPath = (id: string) => pathCall(id);
/** Build the path in the background, or continue one that stopped. again = start over. */
export const buildPath = (id: string, model: string, again: boolean) => pathCall(id, "", { model, again });
/** Use a video's alternative instead. */
export const swapPick = (id: string, topic: number, item: number) => pathCall(id, "/swap", { topic, item });
export const watchPick = (id: string, topic: number, item: number, watched: boolean) => pathCall(id, "/watched", { topic, item, watched });
/** Talk about the path: ask, or say what to change. New videos are looked for in the background. */
export const sayToPath = (id: string, text: string, model: string) => pathCall(id, "/say", { text, model });
/** Make the path a playlist, or bring that playlist up to date. */
export async function finalizePath(id: string) {
  const path = await pathCall(id, "/finalize", {});
  if (path?.final) await getPlaylist(path.final.playlistId).catch(() => {}); // so the Playlists page shows it at once
  return path;
}
export const undoChange = (id: string) => pathCall(id, "/undo", {});
/** New questions for a stage (its place in the path, from 0). */
export const newCheckpoint = (id: string, stage: number, model: string) => pathCall(id, "/checkpoint", { stage, model });
export const checkAnswers = (id: string, stage: number, answers: string[], model: string) => pathCall(id, "/checkpoint/answers", { stage, answers, model });
/** Save a new video in one of your own playlists (to), or import a course (no `to`). */
export const addPick = (id: string, topic: number, item: number, to?: { toId: string } | { newTitle: string }) =>
  pathCall(id, "/add", { topic, item, ...(to && ("toId" in to ? { to_id: to.toId } : { new_title: to.newTitle })) });

/** Every goal, the one used last first. Loads once the server answers. */
export function useGoals() {
  const { server } = useLedger();
  const [goals, setGoals] = useState<GoalCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setError(null);
    try {
      setGoals(await listGoals());
    } catch (e) {
      setError(errorText(e, "The goals couldn't be loaded."));
    }
  }, []);

  useEffect(() => {
    if (server === "ready") void reload();
  }, [server, reload]);

  return { goals, error, reload };
}
