"use client";

// Study: the course PDFs and notebooks that live in a GitHub repo (MScFE, and a second repo in its own section), and the files you upload into
// any section. The server keeps an index of the repo and caches whatever you open in S3. The repo stays the
// source of truth for its files; an uploaded file lives only in S3.
import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest } from "@/core/api";
import { useLedger } from "@/data/LedgerProvider";

export type StudyKind = "pdf" | "notebook" | "image" | "text" | "table";
export type StudySection = "mscfe" | "machine-learning" | "deep-learning" | "quantitative-research" | "ml-for-trading";

// The Study sections. To add one: one line here, plus its page under app/(hub)/study.
// MScFE and Machine Learning For Trading each read a GitHub repo (the server's GITHUB_REPO and GITHUB_REPO2); every section takes uploads.
// The second repo's files come with the section's id in front of their path, so the tree shows them in one folder named "ml-for-trading".
export const STUDY_SECTIONS: { id: StudySection; label: string; href: string; hasRepo: boolean }[] = [
  { id: "mscfe", label: "MScFE", href: "/study", hasRepo: true },
  { id: "machine-learning", label: "Machine Learning", href: "/study/machine-learning", hasRepo: false },
  { id: "deep-learning", label: "Deep Learning", href: "/study/deep-learning", hasRepo: false },
  { id: "quantitative-research", label: "Quantitative Research", href: "/study/quantitative-research", hasRepo: false },
  { id: "ml-for-trading", label: "Machine Learning For Trading - Stefan Jansen", href: "/study/ml-for-trading", hasRepo: true },
];

/** In a section with a GitHub repo, uploaded files sit in this folder at the top of the tree, apart from the repo's files. */
export const UPLOADS_FOLDER = "Uploads";

export interface StudyFile {
  /** Where the file sits in the tree. An upload in a section with a repo is under "Uploads/". */
  path: string;
  kind: StudyKind;
  sizeBytes: number;
  updatedAt: string;
  /** "new" = appeared in a later sync; "updated" = changed on GitHub since it was last opened. */
  badge: "new" | "updated" | null;
  cached: boolean;
  uploaded: boolean;
  /** An upload's path inside its section (what the server knows it by); null for a repo file. */
  uploadPath: string | null;
  /** The web address a page was saved from (a web page saved as a PDF); null for other files. */
  sourceUrl: string | null;
}

export interface StudyTree {
  lastSyncedAt: string | null;
  files: StudyFile[];
}

export interface SyncResult {
  firstSync: boolean;
  total: number;
  new: number;
  updated: number;
  removed: number;
}

export interface OpenedFile {
  /** A 15-minute link to the PDF, image or text file, to the notebook's HTML page, or to a table's rows (JSON). */
  url: string;
  kind: StudyKind;
}

interface ServerTree {
  last_synced_at: string | null;
  files: { path: string; kind: StudyKind; size_bytes: number; updated_at: string; badge: "new" | "updated" | null; cached: boolean }[];
}

interface ServerUpload {
  path: string;
  kind: StudyKind;
  size_bytes: number;
  created_at: string;
  version: number;
  source_url?: string;
}

interface ServerSync {
  first_sync: boolean;
  total: number;
  new: number;
  updated: number;
  removed: number;
}

export const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

const toTree = (t: ServerTree): StudyTree => ({
  lastSyncedAt: t.last_synced_at,
  files: t.files.map((f) => ({
    path: f.path,
    kind: f.kind,
    sizeBytes: f.size_bytes,
    updatedAt: f.updated_at,
    badge: f.badge,
    cached: f.cached,
    uploaded: false,
    uploadPath: null,
    sourceUrl: null,
  })),
});

const toUploaded = (section: StudySection, u: ServerUpload): StudyFile => ({
  path: STUDY_SECTIONS.find((x) => x.id === section)?.hasRepo ? `${UPLOADS_FOLDER}/${u.path}` : u.path,
  kind: u.kind,
  sizeBytes: u.size_bytes,
  updatedAt: u.created_at,
  badge: null,
  cached: true,
  uploaded: true,
  uploadPath: u.path,
  sourceUrl: u.source_url ?? null,
});

/** Compare the GitHub repo with the server's index. Downloads nothing. */
export async function syncStudy(section: StudySection): Promise<SyncResult> {
  const r = await apiRequest<ServerSync>(`/study/sync?section=${section}`, { method: "POST" });
  return { firstSync: r.first_sync, total: r.total, new: r.new, updated: r.updated, removed: r.removed };
}

/** Make sure the server has the current copy of a file in S3 (the first open copies it from GitHub), and get a link to it. */
export async function openStudyFile(path: string): Promise<OpenedFile> {
  const r = await apiRequest<{ url: string; kind: StudyKind }>(`/study/open?path=${encodeURIComponent(path)}`);
  return { url: r.url, kind: r.kind };
}

/* ---------- Uploads ---------- */

export const MAX_UPLOAD_BYTES = 100_000_000;
const UPLOAD_TYPES = [".pdf", ".ipynb", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".txt", ".md", ".csv", ".xlsx"];
export const UPLOAD_ACCEPT = UPLOAD_TYPES.join(",");

/** The file's name as the server accepts it: other characters become "_", and it is kept to 120 characters. */
export function studyName(name: string): string {
  let n = name.trim().replace(/[^\p{L}\p{N}_ .,()&'+\u2013-]/gu, "_").replace(/^[^\p{L}\p{N}_]+/u, "");
  if (n.length > 120) {
    const dot = n.lastIndexOf(".");
    const ext = dot > 0 && n.length - dot <= 10 ? n.slice(dot) : "";
    n = n.slice(0, 120 - ext.length) + ext;
  }
  return n;
}

/** Send one file into a section: ask the server for an upload link, send the file straight to S3, then confirm. */
export async function uploadStudyFile(section: StudySection, folder: string, file: File): Promise<StudyFile> {
  const filename = studyName(file.name);
  const dot = filename.lastIndexOf(".");
  if (dot < 1 || !UPLOAD_TYPES.includes(filename.slice(dot).toLowerCase())) {
    throw new ApiError(400, "Only PDF, notebook (.ipynb), image (png, jpg, gif, webp), text (.txt, .md) and table (.csv, .xlsx) files can be uploaded.");
  }
  if (file.size === 0) throw new ApiError(400, "The file is empty.");
  if (file.size > MAX_UPLOAD_BYTES) throw new ApiError(413, "That file is over the 100 MB limit.");

  const start = await apiRequest<{ version: number; path: string; upload_url: string; upload_headers: Record<string, string> }>(
    "/study/uploads/start",
    { method: "POST", body: JSON.stringify({ section, folder, filename, size_bytes: file.size }) },
  );
  let put: Response;
  try {
    put = await fetch(start.upload_url, { method: "PUT", headers: start.upload_headers, body: file });
  } catch {
    throw new ApiError(0, "The upload to S3 failed. Check the bucket's CORS rule.");
  }
  if (!put.ok) throw new ApiError(put.status, `S3 refused the upload (${put.status}).`);
  const done = await apiRequest<ServerUpload>("/study/uploads/complete", {
    method: "POST",
    body: JSON.stringify({ section, path: start.path, version: start.version }),
  });
  return toUploaded(section, done);
}

/** Save a web page into a section as a PDF. The server fetches the page and makes the PDF, which can take up to a minute. */
export async function saveWebPage(section: StudySection, url: string, folder: string, title: string): Promise<StudyFile> {
  const done = await apiRequest<ServerUpload>("/study/uploads/from-url", {
    method: "POST",
    body: JSON.stringify({ section, url: url.trim(), folder, title: title.trim() }),
  });
  return toUploaded(section, done);
}

/** Every folder used by a list of upload paths, with the folders above them too ("Week 3/Homework" gives "Week 3" as well), sorted. */
export function foldersOf(uploadPaths: string[]): string[] {
  const all = new Set<string>();
  for (const p of uploadPaths) {
    const parts = folderOf(p).split("/").filter(Boolean);
    for (let i = 1; i <= parts.length; i++) all.add(parts.slice(0, i).join("/"));
  }
  return [...all].sort();
}

/** The folders used by the uploads of any section (asked of the server; used when the dialog's section isn't the open one). */
export async function loadUploadFolders(section: StudySection): Promise<string[]> {
  const up = await apiRequest<{ files: ServerUpload[] }>(`/study/uploads?section=${section}`);
  return foldersOf(up.files.map((u) => u.path));
}

/** A file was saved into a section that isn't open: put it in that section's list, so it is there when the section opens. */
export function addToCachedTree(section: StudySection, file: StudyFile): void {
  const t = treeCache.get(section);
  if (t) treeCache.set(section, { ...t, files: [...t.files.filter((f) => f.path !== file.path), file] });
}

/** A 15-minute link to an uploaded file. A notebook is converted to a page the first time. */
export async function openUpload(section: StudySection, uploadPath: string): Promise<OpenedFile> {
  const r = await apiRequest<{ url: string; kind: StudyKind }>(`/study/uploads/open?section=${section}&path=${encodeURIComponent(uploadPath)}`);
  return { url: r.url, kind: r.kind };
}

/** Hide an uploaded file from the section. Its copy in S3 stays. */
export async function removeUpload(section: StudySection, uploadPath: string): Promise<void> {
  await apiRequest(`/study/uploads?section=${section}&path=${encodeURIComponent(uploadPath)}`, { method: "DELETE" });
}

/* ---------- Ask about the open file (Gemini, or an OpenAI model when picked) ---------- */

/** What a question is about: a course file from the repo, or an upload (known to the server by its path in the section). */
export interface AskTarget {
  section: StudySection;
  source: "repo" | "upload";
  path: string;
}

export const askTargetOf = (section: StudySection, file: StudyFile): AskTarget =>
  file.uploadPath !== null ? { section, source: "upload", path: file.uploadPath } : { section, source: "repo", path: file.path };

export interface ChatMessage {
  role: "user" | "model";
  text: string;
  at: string;
  /** The version of the file the message was about; compared with the file's current one to spot outdated answers. */
  sig: string;
  /** Model messages: which model answered, and whether a lite model stood in because the main ones were busy. */
  model?: string;
  fallback?: boolean;
  /** User messages: the pages the question was limited to, the page being read and the passage selected. */
  firstPage?: number;
  lastPage?: number;
  page?: number;
  quote?: string;
  /** Messages from searching the file's passages in the index (not from reading the file). */
  indexed?: boolean;
}

/** A passage selected in the PDF, and the page it is on. */
/** One entry of a PDF's own table of contents (its bookmarks). `page` is null for an entry that doesn't point to a page. */
export interface OutlineItem {
  title: string;
  page: number | null;
  items: OutlineItem[];
}

export interface Passage {
  text: string;
  page: number;
}

interface ServerMessage {
  role: "user" | "model";
  text: string;
  at: string;
  sig?: string;
  model?: string;
  fallback?: boolean;
  first_page?: number;
  last_page?: number;
  page?: number;
  quote?: string;
  indexed?: boolean;
}

const toMessage = (m: ServerMessage): ChatMessage => ({
  role: m.role,
  text: m.text,
  at: m.at,
  sig: m.sig ?? "", // the conversation across a section has no file version
  model: m.model,
  fallback: m.fallback,
  firstPage: m.first_page,
  lastPage: m.last_page,
  page: m.page,
  quote: m.quote,
  indexed: m.indexed,
});

const targetQuery = (t: AskTarget) => `section=${t.section}&source=${t.source}&path=${encodeURIComponent(t.path)}`;

/** The saved conversation about a file, and the file's current version. */
export async function loadChat(t: AskTarget): Promise<{ messages: ChatMessage[]; sig: string }> {
  const r = await apiRequest<{ messages: ServerMessage[]; current_sig: string }>(`/study/chat?${targetQuery(t)}`);
  return { messages: r.messages.map(toMessage), sig: r.current_sig };
}

/**
 * Ask a question about a file (all of it, or the given pages of a PDF). The answer can take up to a minute when Gemini is busy.
 * With a model, only that model is asked; without one, the server races its models and falls back to a lite one.
 * `about` tells Gemini the page being read and, for a passage question, the selected text (the server then uses its fast models).
 */
export async function askStudy(t: AskTarget, question: string, pages?: { first: number; last: number }, model?: string, about?: { page?: number; quote?: string }): Promise<ChatMessage> {
  const r = await apiRequest<{ message: ServerMessage }>("/study/ask", {
    method: "POST",
    body: JSON.stringify({ ...t, question, first_page: pages?.first, last_page: pages?.last, model, page: about?.page, quote: about?.quote }),
  });
  return toMessage(r.message);
}

/** Ask an OpenAI model about one indexed file: only that file's passages in the search index are searched. */
export async function askIndexed(t: AskTarget, question: string, model: string): Promise<ChatMessage> {
  const r = await apiRequest<{ message: ServerMessage }>("/study/ask-indexed", { method: "POST", body: JSON.stringify({ ...t, question, model }) });
  return toMessage(r.message);
}

/** One model (Gemini, or OpenAI when the server has it set up), and whether it answered the server's tiny test question. */
export interface ModelStatus {
  name: string;
  /** "main" = a Gemini flash model (raced for every question); "quick" = a Gemini lite model (the fallback); "openai" = an OpenAI model (only used when picked). */
  group: "main" | "quick" | "openai";
  /** Missing on an older server: those models are all Gemini. */
  provider?: "gemini" | "openai";
  ok: boolean;
  /** How long the test answer took, in milliseconds (null when it failed). */
  ms: number | null;
  /** Why it failed, in a few words: "busy", "rate limited", "too slow"... */
  reason: string | null;
}

/** Which models answer right now. The server keeps the result for five minutes; fresh = test again. */
export async function checkModels(fresh = false): Promise<ModelStatus[]> {
  const r = await apiRequest<{ models: ModelStatus[] }>(`/study/models${fresh ? "?fresh=true" : ""}`);
  lastModels = r.models;
  return r.models;
}

// The last answer of the check, kept while the app stays open: a page opened again shows it at once and checks again quietly.
let lastModels: ModelStatus[] | null = null;
export const knownModels = () => lastModels;

/** "gemini-3.5-flash-lite" -> "3.5 Flash-Lite". */
export function modelLabel(name: string): string {
  const parts = name.replace(/^gemini-/, "").split("-");
  const [version, ...rest] = parts;
  return rest.length > 0 && /^\d/.test(version) ? `${version} ${rest.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("-")}` : name;
}

/** Start a new chat about a file. The server keeps a dated copy of the old one. */
export async function clearChat(t: AskTarget): Promise<void> {
  await apiRequest(`/study/chat?${targetQuery(t)}`, { method: "DELETE" });
}

/* ---------- Ask across the indexed files of a section (OpenAI's vector store) ---------- */

export type IndexState = "none" | "queued" | "indexing" | "ready" | "outdated" | "failed";

/** One file's place in the section's search index. Files that can't be indexed (images, tables) aren't listed. */
export interface IndexEntry {
  source: "repo" | "upload";
  /** The path the server knows the file by (an upload's path inside its section, without "Uploads/"). */
  path: string;
  kind: StudyKind;
  state: IndexState;
  /** PDFs only: pages in the file, and how many of them had text. */
  pages: number | null;
  textPages: number | null;
  at: string | null;
  error: string | null;
}

interface ServerIndexEntry extends Omit<IndexEntry, "textPages"> {
  text_pages: number | null;
}

const toIndexEntry = ({ text_pages, ...e }: ServerIndexEntry): IndexEntry => ({ ...e, textPages: text_pages });

export const indexKey = (source: string, path: string) => `${source}|${path}`;
export const isIndexable = (kind: StudyKind) => kind === "pdf" || kind === "notebook" || kind === "text";
export const isIndexBusy = (e: IndexEntry) => e.state === "queued" || e.state === "indexing";

async function getIndex(section: StudySection): Promise<IndexEntry[]> {
  const r = await apiRequest<{ files: ServerIndexEntry[] }>(`/study/index?section=${section}`);
  return r.files.map(toIndexEntry);
}

/**
 * The search index of one section: every indexable file with its state. While a file is waiting or being indexed it asks the server
 * again every few seconds. `enabled` is false when the server has no OpenAI models (then nothing is fetched).
 */
export function useIndex(section: StudySection, enabled: boolean) {
  const [loaded, setLoaded] = useState<{ section: StudySection; files: IndexEntry[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false); // a button's request is on its way

  const refresh = useCallback(async () => {
    try {
      const files = await getIndex(section);
      setLoaded((l) => (l && l.section !== section ? l : { section, files }));
      setError(null);
    } catch (e) {
      setError(errorText(e, "The index couldn't be read."));
    }
  }, [section]);

  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);

  const files = loaded && loaded.section === section ? loaded.files : null;
  const busy = files?.some(isIndexBusy) ?? false;
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void refresh(), 4000);
    return () => clearInterval(t);
  }, [busy, refresh]);

  // Run a button's request, then apply what the server answered.
  async function act(run: () => Promise<(files: IndexEntry[]) => IndexEntry[]>) {
    setWorking(true);
    try {
      const apply = await run();
      setLoaded((l) => (l && l.section === section ? { section, files: apply(l.files) } : l));
      setError(null);
    } catch (e) {
      setError(errorText(e, "That didn't work."));
    } finally {
      setWorking(false);
    }
  }
  const replace = (e: IndexEntry) => (files: IndexEntry[]) => files.map((f) => (indexKey(f.source, f.path) === indexKey(e.source, e.path) ? e : f));

  /** Put one file in the queue (or index it again). */
  const start = (source: "repo" | "upload", path: string) =>
    act(async () => replace(toIndexEntry(await apiRequest<ServerIndexEntry>("/study/index", { method: "POST", body: JSON.stringify({ section, source, path }) }))));
  /** Queue every file that isn't indexed yet, failed, or changed since. */
  const startAll = () =>
    act(async () => {
      const r = await apiRequest<{ files: ServerIndexEntry[] }>("/study/index/all", { method: "POST", body: JSON.stringify({ section }) });
      return () => r.files.map(toIndexEntry);
    });
  /** Take a file out of the index. The file itself stays. */
  const remove = (source: "repo" | "upload", path: string) =>
    act(async () => {
      await apiRequest(`/study/index?section=${section}&source=${source}&path=${encodeURIComponent(path)}`, { method: "DELETE" });
      return (files) => files.map((f) => (f.source === source && f.path === path ? { ...f, state: "none", pages: null, textPages: null, at: null, error: null } : f));
    });

  return { files, error, working, start, startAll, remove, refresh };
}

export type IndexApi = ReturnType<typeof useIndex>;

/** The saved conversation across a section's indexed files (it has no file version, so every message has an empty `sig`). */
export async function loadSectionChat(section: StudySection): Promise<{ messages: ChatMessage[]; sig: string }> {
  const r = await apiRequest<{ messages: ServerMessage[] }>(`/study/chat-section?section=${section}`);
  return { messages: r.messages.map(toMessage), sig: "" };
}

/** Ask a model (an OpenAI one searches the index itself; a Gemini one gets the passages) across the section's indexed files. It answers with `[file path, p. N]` marks. */
export async function askSection(section: StudySection, question: string, model: string): Promise<ChatMessage> {
  const r = await apiRequest<{ message: ServerMessage }>("/study/ask-section", { method: "POST", body: JSON.stringify({ section, question, model }) });
  return toMessage(r.message);
}

export async function clearSectionChat(section: StudySection): Promise<void> {
  await apiRequest(`/study/chat-section?section=${section}`, { method: "DELETE" });
}

/** An earlier conversation, kept when a new chat was started. The title is its first question. */
export interface HistoryItem {
  id: string;
  at: string;
  messages: number;
  title: string;
}

/** The earlier conversations about a file, or (without a file) across the section's indexed files, newest first. */
export async function loadHistory(section: StudySection, t: AskTarget | null): Promise<HistoryItem[]> {
  const r = await apiRequest<{ chats: HistoryItem[] }>(t ? `/study/chat/history?${targetQuery(t)}` : `/study/chat-section/history?section=${section}`);
  return r.chats;
}

/** Resume an earlier conversation: it becomes the current one (the one it replaces is kept in the history). */
export async function restoreChat(section: StudySection, t: AskTarget | null, id: string): Promise<{ messages: ChatMessage[]; sig: string }> {
  const r = await apiRequest<{ messages: ServerMessage[]; current_sig?: string }>(t ? "/study/chat/restore" : "/study/chat-section/restore", {
    method: "POST",
    body: JSON.stringify(t ? { ...t, id } : { section, id }),
  });
  return { messages: r.messages.map(toMessage), sig: r.current_sig ?? "" };
}

// The last list of each section, kept while the app stays open: coming back to Study shows it at once and reads the server's list quietly.
const treeCache = new Map<StudySection, StudyTree>();

/** Everything one section shows: its repo's files (sections with a repo) and the uploads. */
export function useStudyFiles(section: StudySection) {
  const { server } = useLedger();
  const hasRepo = STUDY_SECTIONS.find((x) => x.id === section)?.hasRepo ?? false;
  const [tree, setTreeState] = useState<StudyTree | null>(() => treeCache.get(section) ?? null);
  const [loading, setLoading] = useState(() => !treeCache.has(section));
  const [error, setError] = useState<string | null>(null);

  const setTree = useCallback(
    (next: StudyTree | null | ((t: StudyTree | null) => StudyTree | null)) => {
      setTreeState((t) => {
        const value = typeof next === "function" ? next(t) : next;
        if (value) treeCache.set(section, value);
        return value;
      });
    },
    [section],
  );

  const refresh = useCallback(async () => {
    try {
      const [repo, up] = await Promise.all([
        hasRepo ? apiRequest<ServerTree>(`/study/tree?section=${section}`) : Promise.resolve(null),
        apiRequest<{ files: ServerUpload[] }>(`/study/uploads?section=${section}`),
      ]);
      const base = repo ? toTree(repo) : { lastSyncedAt: null, files: [] };
      setTree({ ...base, files: [...base.files, ...up.files.map((u) => toUploaded(section, u))] });
      setError(null);
    } catch (e) {
      // A list that is already showing stays; only a first load that failed shows the error.
      if (!treeCache.has(section)) setError(errorText(e, "The server can't be reached."));
    } finally {
      setLoading(false);
    }
  }, [section, hasRepo, setTree]);

  useEffect(() => {
    const cached = treeCache.get(section) ?? null;
    setTreeState(cached);
    setLoading(cached === null);
    if (server === "ready") void refresh();
  }, [server, refresh, section]);

  /** A file was just opened: the server has marked it seen and cached, so drop its badge here too. */
  const markOpened = useCallback(
    (path: string) => {
      setTree((t) => (t ? { ...t, files: t.files.map((f) => (f.path === path ? { ...f, badge: null, cached: true } : f)) } : t));
    },
    [setTree],
  );

  // The server's list of uploads can lag a moment behind, so an upload or a removal is applied here at once.
  const addUploaded = useCallback(
    (file: StudyFile) => {
      setTree((t) => (t ? { ...t, files: [...t.files.filter((f) => f.path !== file.path), file] } : t));
    },
    [setTree],
  );
  const dropUploaded = useCallback(
    (path: string) => {
      setTree((t) => (t ? { ...t, files: t.files.filter((f) => f.path !== path) } : t));
    },
    [setTree],
  );

  return { tree, loading, error, refresh, markOpened, addUploaded, dropUploaded };
}

/* ---------- The folder tree, built from the files' paths ---------- */

export interface Folder {
  name: string;
  /** Path of the folder itself, e.g. "Lecture Notes and Notebooks/Course 1". The root has "". */
  path: string;
  folders: Folder[];
  files: StudyFile[];
  /** How many files with a New / Updated badge sit anywhere below this folder. */
  flagged: number;
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

export function buildFolders(files: StudyFile[]): Folder {
  const root: Folder = { name: "", path: "", folders: [], files: [], flagged: 0 };
  for (const f of files) {
    let node = root;
    const parts = f.path.split("/").slice(0, -1);
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      let next = node.folders.find((x) => x.path === path);
      if (!next) {
        next = { name: part, path, folders: [], files: [], flagged: 0 };
        node.folders.push(next);
      }
      node = next;
    });
    node.files.push(f);
  }
  const finish = (n: Folder): number => {
    // The Uploads folder comes first at the top of the tree; everything else is by name.
    n.folders.sort((a, b) => Number(b.path === UPLOADS_FOLDER) - Number(a.path === UPLOADS_FOLDER) || byName(a.name, b.name));
    n.files.sort((a, b) => byName(fileName(a.path), fileName(b.path)));
    n.flagged = n.files.filter((f) => f.badge).length + n.folders.reduce((sum, x) => sum + finish(x), 0);
    return n.flagged;
  };
  finish(root);
  return root;
}

/** Folders to open at the start: a chain of folders that each hold just one folder (so a lone top folder is already open). */
export function startOpen(root: Folder): Set<string> {
  const open = new Set<string>();
  let node = root;
  while (node.folders.length === 1 && node.files.length === 0) {
    node = node.folders[0];
    open.add(node.path);
  }
  return open;
}
