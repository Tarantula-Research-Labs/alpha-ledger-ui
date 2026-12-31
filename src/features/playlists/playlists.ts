"use client";

// Playlists: YouTube playlists you add by link, and playlists of your own made of single videos.
// The server reads YouTube (public and unlisted playlists only) and keeps each playlist's video list in S3.
import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest } from "@/core/api";
import { useLedger } from "@/data/LedgerProvider";

export const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export interface PlaylistCard {
  id: string;
  /** "youtube" = added by link (Refresh reads it again); "mine" = made here, videos added one by one. */
  kind: "youtube" | "mine";
  title: string;
  channel: string;
  thumbnail: string;
  videoCount: number;
  totalSeconds: number;
  createdAt: string;
  refreshedAt: string | null;
  /** When it was pinned to the top of the list; null when it isn't pinned. */
  pinnedAt: string | null;
  /** YouTube's own name, only when you renamed a YouTube playlist. */
  youtubeTitle: string | null;
}

export interface PlaylistVideo {
  videoId: string;
  title: string;
  channel: string;
  durationSeconds: number;
  thumbnail: string;
  /** False when the video's owner blocks playing it outside YouTube. */
  embeddable: boolean;
}

export interface Playlist extends PlaylistCard {
  videos: PlaylistVideo[];
}

interface ServerCard {
  id: string;
  kind: "youtube" | "mine";
  title: string;
  channel: string;
  thumbnail: string;
  video_count: number;
  total_seconds: number;
  created_at: string;
  refreshed_at: string | null;
  /** Missing on an older server. */
  pinned_at?: string | null;
  youtube_title?: string | null;
}

interface ServerVideo {
  video_id: string;
  title: string;
  channel: string;
  duration_seconds: number;
  thumbnail: string;
  embeddable: boolean;
}

type ServerPlaylist = ServerCard & { videos: ServerVideo[] };

const toCard = (c: ServerCard): PlaylistCard => ({
  id: c.id,
  kind: c.kind,
  title: c.title,
  channel: c.channel,
  thumbnail: c.thumbnail,
  videoCount: c.video_count,
  totalSeconds: c.total_seconds,
  createdAt: c.created_at,
  refreshedAt: c.refreshed_at,
  pinnedAt: c.pinned_at ?? null,
  youtubeTitle: c.youtube_title ?? null,
});

const toVideo = (v: ServerVideo): PlaylistVideo => ({
  videoId: v.video_id,
  title: v.title,
  channel: v.channel,
  durationSeconds: v.duration_seconds,
  thumbnail: v.thumbnail,
  embeddable: v.embeddable,
});

const toPlaylist = (p: ServerPlaylist): Playlist => ({ ...toCard(p), videos: p.videos.map(toVideo) });

// The server's list comes from an eventually consistent index, so for a moment after a change it can miss a new playlist,
// show an old count or still show a removed one. What this browser has just seen from the server wins.
const fresh = new Map<string, PlaylistCard>();
const hidden = new Set<string>();

/** The card part of a playlist (everything but its videos). */
export const cardOf = (p: Playlist): PlaylistCard => ({
  id: p.id,
  kind: p.kind,
  title: p.title,
  channel: p.channel,
  thumbnail: p.thumbnail,
  videoCount: p.videoCount,
  totalSeconds: p.totalSeconds,
  createdAt: p.createdAt,
  refreshedAt: p.refreshedAt,
  pinnedAt: p.pinnedAt,
  youtubeTitle: p.youtubeTitle,
});

const remember = (p: Playlist): Playlist => {
  fresh.set(p.id, cardOf(p));
  hidden.delete(p.id);
  return p;
};

/** Pinned playlists first (the last pinned on top), then newest first. */
const inOrder = (cards: PlaylistCard[]): PlaylistCard[] =>
  [...cards].sort((a, b) => (b.pinnedAt ?? "").localeCompare(a.pinnedAt ?? "") || b.createdAt.localeCompare(a.createdAt));

export async function listPlaylists(): Promise<PlaylistCard[]> {
  const r = await apiRequest<{ playlists: ServerCard[] }>("/playlists");
  const cards = new Map(r.playlists.map((c) => [c.id, toCard(c)]));
  for (const [id, card] of fresh) cards.set(id, card);
  for (const id of hidden) cards.delete(id);
  return inOrder([...cards.values()]);
}

/** Add a YouTube playlist from its link. Name, channel, thumbnail and videos come from YouTube. */
export async function importPlaylist(url: string): Promise<Playlist> {
  return remember(toPlaylist(await apiRequest<ServerPlaylist>("/playlists/import", { method: "POST", body: JSON.stringify({ url }) })));
}

/** Make an empty playlist of your own. */
export async function createPlaylist(title: string): Promise<Playlist> {
  return remember(toPlaylist(await apiRequest<ServerPlaylist>("/playlists", { method: "POST", body: JSON.stringify({ title }) })));
}

export async function getPlaylist(id: string): Promise<Playlist> {
  return remember(toPlaylist(await apiRequest<ServerPlaylist>(`/playlists/${encodeURIComponent(id)}`)));
}

/** Read a YouTube playlist again. Also says how many videos are new and how many are gone. */
export async function refreshPlaylist(id: string): Promise<{ playlist: Playlist; added: number; removed: number }> {
  const r = await apiRequest<ServerPlaylist & { new: number; removed: number }>(`/playlists/${encodeURIComponent(id)}/refresh`, { method: "POST" });
  return { playlist: remember(toPlaylist(r)), added: r.new, removed: r.removed };
}

const rememberCard = (c: ServerCard): PlaylistCard => {
  const card = toCard(c);
  fresh.set(card.id, card);
  return card;
};

/** Rename a playlist. A YouTube playlist keeps your name when it is refreshed. */
export async function renamePlaylist(id: string, title: string): Promise<PlaylistCard> {
  return rememberCard(await apiRequest<ServerCard>(`/playlists/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ title }) }));
}

/** Pin a playlist to the top of the list, or unpin it. */
export async function pinPlaylist(id: string, pinned: boolean): Promise<PlaylistCard> {
  return rememberCard(await apiRequest<ServerCard>(`/playlists/${encodeURIComponent(id)}/pin`, { method: "PUT", body: JSON.stringify({ pinned }) }));
}

/** Hide a playlist. Its video list stays in storage, and adding the same YouTube link again brings it back. */
export async function removePlaylist(id: string): Promise<void> {
  await apiRequest(`/playlists/${encodeURIComponent(id)}`, { method: "DELETE" });
  fresh.delete(id);
  hidden.add(id);
}

/** Add one video, by its link, to the end of one of your own playlists. */
export async function addVideo(id: string, url: string): Promise<Playlist> {
  return remember(toPlaylist(await apiRequest<ServerPlaylist>(`/playlists/${encodeURIComponent(id)}/videos`, { method: "POST", body: JSON.stringify({ url }) })));
}

/** Take one video out of one of your own playlists. */
export async function removeVideo(id: string, videoId: string): Promise<Playlist> {
  return remember(toPlaylist(await apiRequest<ServerPlaylist>(`/playlists/${encodeURIComponent(id)}/videos/${encodeURIComponent(videoId)}`, { method: "DELETE" })));
}

/* ---------- Adding a video with a suggestion ---------- */

export type Provider = "gemini" | "openai";

/** Where a provider would put a video: one of your playlists (toId), or a new one with this name (toId null). */
export interface Suggestion {
  model: string;
  toId: string | null;
  title: string;
  reason: string;
}

/** The video behind a link, and your own playlists that already have it. */
export async function lookVideo(url: string): Promise<{ video: PlaylistVideo; in: { id: string; title: string }[] }> {
  const r = await apiRequest<{ video: ServerVideo; in: { id: string; title: string }[] }>("/playlists/video/look", { method: "POST", body: JSON.stringify({ url }) });
  return { video: toVideo(r.video), in: r.in };
}

/** Ask one provider where a video belongs. Nothing is saved. */
export async function suggestPlaylist(videoId: string, provider: Provider): Promise<Suggestion> {
  const r = await apiRequest<{ model: string; to_id: string | null; title: string; reason: string }>("/playlists/video/suggest", {
    method: "POST",
    body: JSON.stringify({ video_id: videoId, provider }),
  });
  return { model: r.model, toId: r.to_id, title: r.title, reason: r.reason };
}

/** Save a video in one of your own playlists, or in a new one (made by the server). */
export async function saveVideo(videoId: string, to: Destination): Promise<Playlist> {
  return remember(toPlaylist(await apiRequest<ServerPlaylist>("/playlists/video/save", { method: "POST", body: JSON.stringify({ video_id: videoId, ...destinationBody(to) }) })));
}

/* ---------- Moving videos, and the history ---------- */

/** Where videos go: one of your own playlists, or a new one with this name. */
export type Destination = { toId: string } | { newTitle: string };

/** One move, merge or sort, as a line in the history. */
export interface PlaylistAction {
  id: string;
  kind: "move" | "merge" | "sort";
  /** The model that suggested a sort. */
  model: string | null;
  createdAt: string;
  videos: number;
  /** How many of its videos were put back. */
  undone: number;
  from: string[];
  to: string[];
  /** False when the server stopped halfway: a video can then be in both playlists. */
  finished: boolean;
}

/** One video of a move, merge or sort. */
export interface MovedVideo {
  n: number;
  videoId: string;
  title: string;
  channel: string;
  url: string;
  fromTitle: string;
  position: number;
  toTitle: string;
  undoneAt: string | null;
}

interface ServerAction {
  id: string;
  kind: "move" | "merge" | "sort";
  /** Missing on an older server. */
  model?: string | null;
  created_at: string;
  videos: number;
  undone: number;
  from: string[];
  to: string[];
  finished: boolean;
}

interface ServerMoved {
  n: number;
  video_id: string;
  title: string;
  channel: string;
  url: string;
  from_title: string;
  position: number;
  to_title: string;
  undone_at: string | null;
}

const toAction = (a: ServerAction): PlaylistAction => ({
  id: a.id,
  kind: a.kind,
  model: a.model ?? null,
  createdAt: a.created_at,
  videos: a.videos,
  undone: a.undone,
  from: a.from,
  to: a.to,
  finished: a.finished,
});

const toMoved = (e: ServerMoved): MovedVideo => ({
  n: e.n,
  videoId: e.video_id,
  title: e.title,
  channel: e.channel,
  url: e.url,
  fromTitle: e.from_title,
  position: e.position,
  toTitle: e.to_title,
  undoneAt: e.undone_at,
});

const destinationBody = (to: Destination) => ("toId" in to ? { to_id: to.toId } : { new_title: to.newTitle });

type ServerMove = { action: ServerAction; playlists: ServerCard[] };

function moved(r: ServerMove): { action: PlaylistAction; cards: PlaylistCard[] } {
  return { action: toAction(r.action), cards: r.playlists.map(rememberCard) };
}

/** Move videos out of a playlist, to the end of one of your own (or a new one). */
export async function moveVideos(fromId: string, videoIds: string[], to: Destination) {
  return moved(await apiRequest<ServerMove>("/playlists/move", { method: "POST", body: JSON.stringify({ from_id: fromId, video_ids: videoIds, ...destinationBody(to) }) }));
}

/** Move every video of these playlists into one of your own (or a new one), in this order. */
export async function mergePlaylists(fromIds: string[], to: Destination) {
  return moved(await apiRequest<ServerMove>("/playlists/merge", { method: "POST", body: JSON.stringify({ from_ids: fromIds, ...destinationBody(to) }) }));
}

/** A video in a sort plan. `n` is its number in the plan; `from` lists every chosen playlist it is in (it leaves all of them). */
export interface SortVideo {
  n: number;
  videoId: string;
  title: string;
  channel: string;
  durationSeconds: number;
  from: { id: string; title: string }[];
}

/** What a model suggests. Nothing has moved yet. */
export interface SortPlan {
  model: string;
  videos: SortVideo[];
  /** toId = one of your own playlists that already exists; null = a new one. videos = the videos' numbers. */
  groups: { title: string; toId: string | null; videos: number[] }[];
}

/** Videos one sort can take (the server has the same limit). */
export const MAX_SORT = 300;

/** Ask a model how to sort these playlists. */
export async function planSort(playlistIds: string[], model: string, instruction: string, useMine: boolean): Promise<SortPlan> {
  const r = await apiRequest<{
    model: string;
    videos: { n: number; video_id: string; title: string; channel: string; duration_seconds: number; from: { id: string; title: string }[] }[];
    groups: { title: string; to_id: string | null; videos: number[] }[];
  }>("/playlists/sort/plan", { method: "POST", body: JSON.stringify({ playlist_ids: playlistIds, model, instruction, use_mine: useMine }) });
  return {
    model: r.model,
    videos: r.videos.map((v) => ({ n: v.n, videoId: v.video_id, title: v.title, channel: v.channel, durationSeconds: v.duration_seconds, from: v.from })),
    groups: r.groups.map((g) => ({ title: g.title, toId: g.to_id, videos: g.videos })),
  };
}

/** Move the videos as in the plan, as one action in the history. */
export async function applySort(groups: { to: Destination; videos: SortVideo[] }[], model: string) {
  const body = {
    model,
    groups: groups.map((g) => ({ ...destinationBody(g.to), videos: g.videos.flatMap((v) => v.from.map((f) => ({ from_id: f.id, video_id: v.videoId }))) })),
  };
  return moved(await apiRequest<ServerMove>("/playlists/sort/apply", { method: "POST", body: JSON.stringify(body) }));
}

/** Every move, merge and sort, newest first. */
export async function listActions(): Promise<PlaylistAction[]> {
  return (await apiRequest<{ actions: ServerAction[] }>("/playlists/history")).actions.map(toAction);
}

/** The videos of one move, merge or sort. */
export async function getMoved(actionId: string): Promise<MovedVideo[]> {
  return (await apiRequest<{ entries: ServerMoved[] }>(`/playlists/history/${encodeURIComponent(actionId)}`)).entries.map(toMoved);
}

/** Put videos back where they were: all of them, or one. `gone` = how many had already left the playlist they were moved to. */
export async function undoAction(actionId: string, only?: number): Promise<{ action: PlaylistAction; videos: MovedVideo[]; putBack: number; gone: number }> {
  const r = await apiRequest<ServerAction & { entries: ServerMoved[]; put_back: number; gone: number; playlists: ServerCard[]; hidden: string[] }>(
    `/playlists/history/${encodeURIComponent(actionId)}/undo`,
    { method: "POST", body: JSON.stringify(only === undefined ? {} : { entries: [only] }) },
  );
  for (const c of r.playlists) hidden.delete(rememberCard(c).id);
  for (const id of r.hidden) {
    fresh.delete(id);
    hidden.add(id);
  }
  return { action: toAction(r), videos: r.entries.map(toMoved), putBack: r.put_back, gone: r.gone };
}

/** The playlists the server shows, pinned first, then newest first. Loads once the server answers. */
export function usePlaylists() {
  const { server } = useLedger();
  const [cards, setCards] = useState<PlaylistCard[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setCards(await listPlaylists());
      setError(null);
    } catch (e) {
      setError(errorText(e, "The server can't be reached."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (server === "ready") void reload();
  }, [server, reload]);

  /** A playlist was just added: show it at once (the server's list can lag a moment). */
  const added = useCallback((p: Playlist) => {
    setCards((c) => inOrder([cardOf(p), ...(c ?? []).filter((x) => x.id !== p.id)]));
  }, []);

  /** A card was pinned or unpinned: show it in its new place. */
  const changed = useCallback((card: PlaylistCard) => {
    setCards((c) => c && inOrder(c.map((x) => (x.id === card.id ? card : x))));
  }, []);

  return { cards, loading, error, reload, added, changed };
}

/** One playlist with its videos. Loads once the server answers; `set` replaces it after a change. */
export function usePlaylist(id: string) {
  const { server } = useLedger();
  const [playlist, set] = useState<Playlist | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; missing: boolean } | null>(null);

  const reload = useCallback(async () => {
    try {
      set(await getPlaylist(id));
      setError(null);
    } catch (e) {
      setError({ message: errorText(e, "The server can't be reached."), missing: e instanceof ApiError && e.status === 404 });
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    set(null);
    setLoading(true);
    if (server === "ready") void reload();
  }, [server, reload]);

  return { playlist, loading, error, reload, set };
}

/* ---------- Formatting ---------- */

/** A video's length: 4:05 or 1:02:03. */
export function clock(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** A playlist's total length: 31 h 57 min, 2 h, 45 min. */
export function totalLength(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? (m > 0 ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

export const videoCount = (n: number) => `${n} ${n === 1 ? "video" : "videos"}`;

export const watchUrl = (videoId: string, playlistId?: string) =>
  `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}${playlistId ? `&list=${encodeURIComponent(playlistId)}` : ""}`;
