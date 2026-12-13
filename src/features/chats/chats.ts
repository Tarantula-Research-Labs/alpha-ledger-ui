"use client";

// Chat: conversations with a model that are not about a file (My chats), and the conversations you had in the Study Ask panel,
// listed together and kept apart (Book and notes chats). Free chats are saved on the server, in S3.
import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "@/core/api";
import { useLedger } from "@/data/LedgerProvider";
import type { StudySection } from "@/features/study/study";

export interface FreeChat {
  id: string;
  /** Empty until the first question names the chat. */
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: number;
}

export interface FreeMessage {
  role: "user" | "model";
  text: string;
  at: string;
  model?: string;
}

/** One conversation of the Study Ask panel: about one file, or across a section's indexed files (kind "section"). */
export interface BookChat {
  kind: "file" | "section";
  section: StudySection;
  source: "repo" | "upload" | null;
  path: string | null;
  /** The first question. */
  title: string;
  messages: number;
  updatedAt: string;
  model: string | null;
}

interface ServerFree {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: number;
}

const toFree = (c: ServerFree): FreeChat => ({ id: c.id, title: c.title, createdAt: c.created_at, updatedAt: c.updated_at, messages: c.messages });

export async function listChats(): Promise<FreeChat[]> {
  const r = await apiRequest<{ chats: ServerFree[] }>("/chats");
  return r.chats.map(toFree);
}

export async function createChat(): Promise<FreeChat> {
  return toFree(await apiRequest<ServerFree>("/chats", { method: "POST", body: JSON.stringify({}) }));
}

export async function loadFreeChat(id: string): Promise<{ chat: FreeChat; messages: FreeMessage[] }> {
  const r = await apiRequest<{ chat: ServerFree; messages: FreeMessage[] }>(`/chats/${id}`);
  return { chat: toFree(r.chat), messages: r.messages };
}

export async function askFreeChat(id: string, question: string, model: string): Promise<{ message: FreeMessage; chat: FreeChat }> {
  const r = await apiRequest<{ message: FreeMessage; chat: ServerFree }>(`/chats/${id}/ask`, { method: "POST", body: JSON.stringify({ question, model }) });
  return { message: r.message, chat: toFree(r.chat) };
}

export async function renameFreeChat(id: string, title: string): Promise<FreeChat> {
  return toFree(await apiRequest<ServerFree>(`/chats/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }));
}

export async function deleteFreeChat(id: string): Promise<void> {
  await apiRequest(`/chats/${id}`, { method: "DELETE" });
}

export async function listBookChats(): Promise<BookChat[]> {
  const r = await apiRequest<{ chats: { kind: "file" | "section"; section: StudySection; source: "repo" | "upload" | null; path: string | null; title: string; messages: number; updated_at: string; model: string | null }[] }>("/chats/study");
  return r.chats.map((c) => ({ kind: c.kind, section: c.section, source: c.source, path: c.path, title: c.title, messages: c.messages, updatedAt: c.updated_at, model: c.model }));
}

/** The two lists, loaded when the server is ready. `setFree` lets the page put a changed chat into the list without asking again. */
export function useChatLists() {
  const { server } = useLedger();
  const [free, setFree] = useState<FreeChat[] | null>(null);
  const [books, setBooks] = useState<BookChat[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Read the book chats again (after one was continued here, so the list shows its new place and title). */
  const reloadBooks = useCallback(async () => {
    try {
      setBooks(await listBookChats());
    } catch {
      // the list stays as it was
    }
  }, []);

  const reload = useCallback(async () => {
    setError(null);
    const [f, b] = await Promise.allSettled([listChats(), listBookChats()]);
    if (f.status === "fulfilled") setFree(f.value);
    else setError("The chats couldn't be loaded.");
    if (b.status === "fulfilled") setBooks(b.value);
    else setBooks([]); // the free chats still work without this list
  }, []);

  useEffect(() => {
    if (server !== "ready") return;
    void reload();
  }, [server, reload]);

  return { free, books, error, reload, reloadBooks, setFree };
}

/** "Today 14:05", "Yesterday", "12 Dec" … a short time for a list. */
export function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
