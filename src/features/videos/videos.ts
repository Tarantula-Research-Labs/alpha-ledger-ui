"use client";

// What is said in a YouTube video (its transcript), and questions about it. Kept on the server by the video's id, so every playlist and
// study path that has the video shows the same.
import { ApiError, apiRequest } from "@/core/api";

export const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export interface TranscriptLine {
  /** Seconds from the start; null in a pasted transcript without times. */
  at: number | null;
  text: string;
}

export interface Transcript {
  source: "captions" | "pasted";
  lang: string;
  lines: TranscriptLine[];
}

/** "none" = not made yet; "working" = being made, ask again; "unavailable" = the video has no captions. */
export type TranscriptState = "none" | "working" | "unavailable" | "ready";

export interface VideoMessage {
  role: "user" | "model";
  text: string;
  model?: string;
}

interface TranscriptReply {
  state: TranscriptState;
  transcript: Transcript | null;
}

/** What the panel needs to know about the open video. */
export interface VideoRef {
  videoId: string;
  title: string;
  channel: string;
}

/** The player, as far as the panel uses it. null while there is none that can be steered. */
export interface PlayerControl {
  seek: (seconds: number) => void;
  /** Where the video is, in seconds. */
  now: () => number;
}

const url = (id: string, tail = "") => `/videos/${encodeURIComponent(id)}${tail}`;
const post = (body: object, method = "POST") => ({ method, body: JSON.stringify(body) });

export const getVideo = (id: string) => apiRequest<TranscriptReply & { messages: VideoMessage[] }>(url(id));

/** Make the transcript from the video's captions. A long video takes a few rounds of waiting. */
export async function createTranscript(v: VideoRef): Promise<TranscriptReply> {
  let reply: TranscriptReply = { state: "working", transcript: null };
  for (let round = 0; round < 6 && reply.state === "working"; round++) {
    reply = await apiRequest<TranscriptReply>(url(v.videoId, "/transcript"), post({ title: v.title, channel: v.channel }));
  }
  return reply;
}

export const pasteTranscript = (v: VideoRef, text: string) => apiRequest<TranscriptReply>(url(v.videoId, "/transcript"), post({ title: v.title, channel: v.channel, text }, "PUT"));

export const askVideo = async (id: string, question: string, model: string, at: number | null) =>
  (await apiRequest<{ messages: VideoMessage[] }>(url(id, "/ask"), post({ question, model, at }))).messages;

/** Start over; the old conversation stays in storage. */
export const newVideoChat = (id: string) => apiRequest(url(id, "/chat/new"), post({}));

/** 754 → "12:34", 3723 → "1:02:03". */
export function timeOf(seconds: number): string {
  const s = Math.floor(seconds);
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

/** The transcript as text, to paste somewhere else. */
export const asText = (v: VideoRef, t: Transcript) =>
  [v.title, `https://www.youtube.com/watch?v=${v.videoId}`, "", ...t.lines.map((x) => (x.at === null ? x.text : `[${timeOf(x.at)}] ${x.text}`))].join("\n");

// The model marks where something is said as [12:34], also [12:34–13:10] or [12:34, 15:02]. Each time becomes a link to that place in the
// video, which the panel turns into a jump of the player. Code is left alone: x[10:20] there is Python.
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/;
const CLOCK = "(?:\\d{1,2}:)?\\d{1,3}:\\d{2}";
const TIMES = new RegExp(`\\[(${CLOCK}(?:\\s*[–—,;-]\\s*${CLOCK})*)\\](?!\\()`, "g");
const secondsOf = (clock: string) => clock.split(":").reduce((n, x) => n * 60 + Number(x), 0);
export const linkTimes = (id: string, text: string): string =>
  text
    .split(CODE)
    .map((part, i) => (i % 2 ? part : part.replace(TIMES, (_, times: string) => times.replace(new RegExp(CLOCK, "g"), (c) => `[${c}](https://www.youtube.com/watch?v=${id}&t=${secondsOf(c)}s)`))))
    .join("");
