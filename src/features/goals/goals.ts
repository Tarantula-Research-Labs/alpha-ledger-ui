"use client";

// Goals: what you want to master. A model asks a few questions about it and sums up what it understood; the study path is built from that.
import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest } from "@/core/api";
import { useLedger } from "@/data/LedgerProvider";

export const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export interface GoalCard {
  id: string;
  title: string;
  /** "asking" = still being asked questions; "ready" = there is a summary. */
  state: "asking" | "ready";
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
  model: string;
  updated_at: string;
}
type ServerGoal = { goal: ServerCard; messages: GoalMessage[]; summary: GoalSummary | null };

const toCard = (g: ServerCard): GoalCard => ({ id: g.id, title: g.title, state: g.state, model: g.model, updatedAt: g.updated_at });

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
