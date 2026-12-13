"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Button, Dialog, inputClass } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { useDraft, useRemembered } from "@/core/remember";
import type { Cite } from "./AskMarkdown";
import { useDictation } from "./useDictation";
import { askIndexed, askSection, askStudy, askTargetOf, checkModels, clearChat, clearSectionChat, errorText, fileName, indexKey, isIndexable, isIndexBusy, knownModels, loadChat, loadHistory, loadSectionChat, modelLabel, restoreChat, useIndex, type ChatMessage, type HistoryItem, type IndexEntry, type ModelStatus, type Passage, type StudyFile, type StudySection } from "./study";
import a from "./ask.module.css";

// KaTeX and the Markdown renderer are only fetched when the first answer is shown.
const AskMarkdown = dynamic(() => import("./AskMarkdown").then((m) => m.AskMarkdown), {
  ssr: false,
  loading: () => <p className={a.plain}>…</p>,
});

type Chat = { key: string; messages: ChatMessage[]; sig: string };
type Loading = { key: string; error: string | null };

const pagesLabel = (m: ChatMessage) =>
  m.indexed ? "Index search" : m.firstPage !== undefined && m.lastPage !== undefined && m.firstPage === m.lastPage ? `Page ${m.firstPage}` : m.firstPage !== undefined && m.lastPage !== undefined ? `Pages ${m.firstPage}–${m.lastPage}` : m.page !== undefined ? `Page ${m.page}` : null;

interface Props {
  section: StudySection;
  file: StudyFile | null;
  /** Pages in the open PDF (null for anything else, or while it loads). */
  pages: number | null;
  /** The page showing in the open PDF; it goes along with every question. */
  page: number | null;
  /** A page named in an answer was clicked: take the reader there (PDFs only). */
  onGoToPage: (page: number) => void;
  /** A passage selected in the PDF; the next question is about it. */
  passage: Passage | null;
  onPassageDone: () => void;
  /** A file named in an answer across files was clicked: open it (at the page, for a PDF). */
  onOpenCited: (path: string, page: number | null) => void;
  onClose: () => void;
}

/** What the index says about the open file, in a few words. */
function fileIndexLine(e: IndexEntry | undefined): string {
  if (!e || e.state === "none") return "Not in the search index.";
  if (e.state === "queued") return "Waiting to be indexed…";
  if (e.state === "indexing") return "Being indexed… a long book can take a few minutes.";
  if (e.state === "failed") return e.error ?? "Indexing failed.";
  const scanned = e.pages !== null && e.textPages !== null && e.textPages < e.pages ? ` Only ${e.textPages} of ${e.pages} pages have text.` : "";
  return e.state === "outdated" ? "In the search index, but the file has changed since." : `In the search index.${scanned}`;
}

// Ask about the open file, or across all the indexed files of the section. Any picked model can answer from the index.
// The conversation is saved on the server, one per file and one for the section, and comes back when you reopen it.
export function AskPanel({ section, file, pages, page, onGoToPage, passage, onPassageDone, onOpenCited, onClose }: Props) {
  const target = file ? askTargetOf(section, file) : null;
  const fileKey = target ? `${target.section}|${target.source}|${target.path}` : null;

  const [chat, setChat] = useState<Chat | null>(null);
  const [loading, setLoading] = useState<Loading | null>(null);
  const [pending, setPending] = useState<{ key: string; question: string } | null>(null);
  const [error, setError] = useState<{ key: string; text: string } | null>(null);
  const [scope, setScope] = useState<"page" | "all" | "range" | "index">("page");
  const [first, setFirst] = useState("1");
  const [last, setLast] = useState("");
  const [confirmNew, setConfirmNew] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [retry, setRetry] = useState(0);
  const [models, setModels] = useState<ModelStatus[] | null>(() => knownModels()); // the last check is shown at once; a new one runs quietly
  const [checking, setChecking] = useState(() => knownModels() === null);
  const [checkFailed, setCheckFailed] = useState(false);
  // The choices below are kept in this browser: the panel opens as it was left.
  const [model, setModel, adjustModel] = useRemembered("study.ask.model", "auto"); // "auto" = the server races its models; otherwise one model's name
  const [mode, setMode, adjustMode] = useRemembered<"file" | "section">("study.ask.mode", "file", (v) => v === "file" || v === "section");
  const [sectionModel, setSectionModel, adjustSectionModel] = useRemembered("study.ask.sectionModel", ""); // across files a model has to be picked (no Auto); "" = none is answering
  const [history, setHistory] = useState<{ key: string; chats: HistoryItem[] | null; error: string | null } | null>(null); // the earlier chats list (open when set)
  const [resuming, setResuming] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);

  // Across files needs OpenAI models; without them the panel is only about the open file.
  const hasOpenai = models?.some((m) => m.provider === "openai") ?? false;
  const sectionMode = mode === "section" && hasOpenai;
  // The conversation shown: the open file's, or the section's.
  const key = sectionMode ? `section|${section}` : fileKey;
  const keyRef = useRef(key);
  keyRef.current = key;
  // A question not yet sent stays in the box (kept per file, and per section) when the page or the file changes.
  const [draft, setDraft] = useDraft(key ? `study.draft.${key}` : null);
  const index = useIndex(section, hasOpenai);

  // Load the saved conversation of the open file.
  useEffect(() => {
    if (!key || (!sectionMode && !file)) return;
    let live = true;
    setLoading({ key, error: null });
    (sectionMode || !file ? loadSectionChat(section) : loadChat(askTargetOf(section, file)))
      .then((c) => {
        if (!live) return;
        setChat({ key, messages: c.messages, sig: c.sig });
        setLoading(null);
      })
      .catch((e) => {
        if (live) setLoading({ key, error: errorText(e, "The conversation couldn't be loaded.") });
      });
    return () => {
      live = false;
    };
    // The file's path decides what to load; the rest of the file object changing (a badge, say) must not reload it.
  }, [section, key, retry]);

  function modelOption(m: ModelStatus) {
    return (
      <option key={m.name} value={m.name} disabled={!m.ok}>
        {modelLabel(m.name)}
        {m.ok ? (m.ms !== null ? ` · ${(m.ms / 1000).toFixed(1)}s` : "") : ` – ${m.reason ?? "not answering"}`}
      </option>
    );
  }

  // Which models answer right now. The server keeps the result for five minutes, so asking again for every file costs nothing.
  async function runCheck(fresh: boolean, isLive: () => boolean = () => true) {
    if (fresh || models === null) setChecking(true);
    try {
      const result = await checkModels(fresh);
      if (!isLive()) return;
      setModels(result);
      setCheckFailed(false);
      // A model that stopped answering can't stay picked.
      adjustModel((m) => (m !== "auto" && !result.some((x) => x.name === m && x.ok) ? "auto" : m));
      adjustSectionModel((m) => (result.some((x) => x.name === m && x.ok) ? m : (result.find((x) => x.ok && x.provider === "openai") ?? result.find((x) => x.ok))?.name ?? ""));
    } catch {
      if (isLive()) setCheckFailed(true);
    } finally {
      if (isLive()) setChecking(false);
    }
  }

  useEffect(() => {
    let live = true;
    void runCheck(false, () => live);
    return () => {
      live = false;
    };
    // Looked at when the panel opens and when another file is opened; runCheck only reads state that this effect doesn't depend on.
  }, [fileKey]);

  // A new file starts with the page being read as the scope.
  useEffect(() => {
    setScope("page");
    setFirst("1");
    setLast(pages ? String(pages) : "");
  }, [fileKey, pages]);

  // A passage selected in the PDF is a question about that file.
  useEffect(() => {
    if (passage) adjustMode("file");
  }, [passage]);

  const shown = chat && chat.key === key ? chat : null;
  const waiting = pending && pending.key === key ? pending : null;
  const failure = error && error.key === key ? error.text : null;
  const isPdf = !sectionMode && file?.kind === "pdf" && pages !== null;
  const shownModels = models; // the models the list offers
  const entries = index.files ?? [];
  const entry = target ? entries.find((e) => indexKey(e.source, e.path) === indexKey(target.source, target.path)) : undefined;
  const nIndexed = entries.filter((e) => e.state === "ready" || e.state === "outdated").length;
  const nTodo = entries.filter((e) => e.state === "none" || e.state === "failed" || e.state === "outdated").length;
  const nBusy = entries.filter(isIndexBusy).length;
  const nFailed = entries.filter((e) => e.state === "failed").length;
  // A passage knows its own page; otherwise a PDF question carries the page being read.
  const aboutPage = passage?.page ?? (isPdf ? page : null);
  // "Search the index": the open file's own passages in the search index, for a picked model (not Auto). Not with a selected passage.
  const picked = models?.find((m) => m.name === model);
  const canSearch = !sectionMode && !passage && !!file && !!picked && (entry?.state === "ready" || entry?.state === "outdated");
  const searching = canSearch && scope === "index";
  const how = searching ? "index" : isPdf ? (scope === "index" ? "page" : scope) : "all"; // what the Read list shows
  const showRead = isPdf || canSearch;
  // Another model (or a file that isn't indexed) takes "Search the index" away: back to the page being read.
  useEffect(() => {
    if (scope === "index" && !canSearch) setScope("page");
  }, [scope, canSearch]);

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shown?.messages.length, waiting]);

  // The mic: what is said lands in the box (the question is then sent by Ask, or by saying "send it").
  const sendRef = useRef<(spoken?: string) => Promise<void>>(async () => {});
  const dictation = useDictation({ lang: "en-IN", onText: setDraft, onSend: (text) => { setDraft(text); void sendRef.current(text); } });
  const stopDictation = dictation.stop;
  useEffect(() => stopDictation(), [key, stopDictation]); // another file or mode: the mic switches off

  async function send(spoken?: string) {
    stopDictation();
    const question = (spoken ?? draft).trim();
    if (!key || !shown || waiting || !question) return;
    if (sectionMode) {
      if (!sectionModel) return;
      setError(null);
      setPending({ key, question });
      setDraft("");
      try {
        const reply = await askSection(section, question, sectionModel);
        const asked: ChatMessage = { role: "user", text: question, at: new Date().toISOString(), sig: "" };
        setChat((c) => (c && c.key === key ? { ...c, messages: [...c.messages, asked, reply] } : c));
      } catch (e) {
        if (keyRef.current === key) setDraft((d) => d || question);
        setError({ key, text: errorText(e, "Couldn't get an answer.") });
      } finally {
        setPending((p) => (p && p.key === key ? null : p));
      }
      return;
    }
    if (!file || !target) return;
    if (searching) {
      if (!picked) return;
      setError(null);
      setPending({ key, question });
      setDraft("");
      try {
        const reply = await askIndexed(target, question, picked.name);
        const asked: ChatMessage = { role: "user", text: question, at: new Date().toISOString(), sig: reply.sig, indexed: true };
        setChat((c) => (c && c.key === key ? { ...c, messages: [...c.messages, asked, reply] } : c));
      } catch (e) {
        if (keyRef.current === key) setDraft((d) => d || question);
        setError({ key, text: errorText(e, "Couldn't get an answer.") });
      } finally {
        setPending((p) => (p && p.key === key ? null : p));
      }
      return;
    }
    let range: { first: number; last: number } | undefined;
    if (isPdf && how === "page" && aboutPage) {
      range = { first: aboutPage, last: aboutPage }; // only the page being read goes to Gemini
    } else if (isPdf && how === "range") {
      const f = Number(first);
      const l = Number(last);
      if (!Number.isInteger(f) || !Number.isInteger(l) || f < 1 || l < f || l > (pages ?? 0)) {
        setError({ key, text: `Give a first and last page between 1 and ${pages}, with the last not before the first.` });
        return;
      }
      range = { first: f, last: l };
    }
    setError(null);
    setPending({ key, question });
    setDraft("");
    try {
      const reply = await askStudy(target, question, range, model === "auto" ? undefined : model, { page: aboutPage ?? undefined, quote: passage?.text });
      const asked: ChatMessage = { role: "user", text: question, at: new Date().toISOString(), sig: reply.sig, firstPage: range?.first, lastPage: range?.last, page: aboutPage ?? undefined, quote: passage?.text };
      setChat((c) => (c && c.key === key ? { ...c, messages: [...c.messages, asked, reply] } : c));
      if (passage) onPassageDone(); // the passage was for this question only
    } catch (e) {
      if (keyRef.current === key) setDraft((d) => d || question); // keep the question, so it can be sent again
      setError({ key, text: errorText(e, "Couldn't get an answer.") });
    } finally {
      setPending((p) => (p && p.key === key ? null : p));
    }
  }

  sendRef.current = send;

  // Earlier chats: the list opens at once and fills in; a tap on one makes it the current chat (the one it replaces is kept in the list).
  async function openHistory() {
    if (!key || (!sectionMode && !target)) return;
    setHistory({ key, chats: null, error: null });
    try {
      const chats = await loadHistory(section, sectionMode ? null : target);
      setHistory((h) => (h && h.key === key ? { ...h, chats } : h));
    } catch (e) {
      setHistory((h) => (h && h.key === key ? { ...h, error: errorText(e, "The earlier chats couldn't be loaded.") } : h));
    }
  }

  async function resume(id: string) {
    if (!key || (!sectionMode && !target)) return;
    setResuming(id);
    try {
      const r = await restoreChat(section, sectionMode ? null : target, id);
      if (keyRef.current === key) {
        setChat((c) => (c && c.key === key ? { ...c, messages: r.messages, sig: sectionMode ? c.sig : r.sig } : c));
        setError(null);
        setHistory(null);
      }
    } catch (e) {
      setHistory((h) => (h && h.key === key ? { ...h, error: errorText(e, "Couldn't resume that chat.") } : h));
    } finally {
      setResuming(null);
    }
  }

  async function startNew() {
    if (!key || (!sectionMode && !target)) return;
    setClearing(true);
    try {
      if (sectionMode) await clearSectionChat(section);
      else if (target) await clearChat(target);
      setChat((c) => (c && c.key === key ? { ...c, messages: [] } : c));
      setConfirmNew(false);
      setError(null);
    } catch (e) {
      setError({ key, text: errorText(e, "Couldn't start a new chat.") });
      setConfirmNew(false);
    } finally {
      setClearing(false);
    }
  }

  return (
    <aside className={a.pane} aria-label="Ask">
      <div className={a.head}>
        <div className={a.headTitle}>
          <strong>Ask</strong>
          {sectionMode ? <span className={a.headFile}>All indexed files in this section</span> : file && <span className={a.headFile}>{fileName(file.path)}</span>}
        </div>
        <Button variant="quiet" onClick={() => void openHistory()} disabled={waiting !== null || (!sectionMode && !target)} title="Earlier chats: continue one of them">
          History
        </Button>
        {shown && shown.messages.length > 0 && (
          <Button variant="quiet" onClick={() => setConfirmNew(true)} disabled={waiting !== null}>
            New chat
          </Button>
        )}
        <Button variant="quiet" onClick={onClose}>
          Close
        </Button>
      </div>

      {hasOpenai && (
        <div className={a.modes} role="group" aria-label="What to ask about">
          <button type="button" className={a.mode} aria-pressed={!sectionMode} onClick={() => setMode("file")} disabled={waiting !== null}>
            This file
          </button>
          <button type="button" className={a.mode} aria-pressed={sectionMode} onClick={() => setMode("section")} disabled={waiting !== null} title="Search the books, notebooks and notes of this section that are in the index">
            All indexed files
          </button>
        </div>
      )}

      {hasOpenai && (
        <div className={a.indexBar}>
          {sectionMode ? (
            <>
              <span className={a.indexText}>
                {index.files === null
                  ? "Reading the index…"
                  : `${nIndexed} of ${entries.length} files indexed${nBusy > 0 ? ` · ${nBusy} in progress` : ""}${nFailed > 0 ? ` · ${nFailed} failed` : ""}`}
              </span>
              <Button variant="quiet" onClick={() => void index.startAll()} disabled={index.working || index.files === null || nTodo === 0} title="Index every file of this section that isn't indexed yet, failed, or changed">
                {nTodo > 0 ? `Index all (${nTodo})` : "Index all"}
              </Button>
            </>
          ) : file && target && isIndexable(file.kind) ? (
            <>
              <span className={a.indexText} data-failed={entry?.state === "failed" || undefined}>
                {index.files === null ? "Reading the index…" : fileIndexLine(entry)}
              </span>
              {entry && (entry.state === "ready" || entry.state === "outdated") && (
                <Button variant="quiet" onClick={() => void index.remove(target.source, target.path)} disabled={index.working}>
                  Remove
                </Button>
              )}
              {entry && !isIndexBusy(entry) && entry.state !== "ready" && (
                <Button variant="quiet" onClick={() => void index.start(target.source, target.path)} disabled={index.working}>
                  {entry.state === "none" ? "Index" : entry.state === "failed" ? "Try again" : "Index again"}
                </Button>
              )}
            </>
          ) : (
            <span className={a.indexText}>{file ? "Images and tables can't be indexed." : "Open a file to see whether it is indexed."}</span>
          )}
        </div>
      )}
      {hasOpenai && index.error && (
        <p className={a.indexError} role="alert">
          {index.error}
        </p>
      )}

      {!file && !sectionMode ? (
        <p className={a.empty}>Open a file, then ask about it here.</p>
      ) : loading && loading.key === key ? (
        <div className={a.centre}>
          {loading.error ? (
            <>
              <p>{loading.error}</p>
              <Button onClick={() => setRetry((n) => n + 1)}>Try again</Button>
            </>
          ) : (
            <GearSpinner label="Loading the conversation…" />
          )}
        </div>
      ) : (
        <>
          <div ref={list} className={a.list} role="log" aria-live="polite">
            {shown && shown.messages.length === 0 && !waiting && (
              <div className={a.empty}>
                {sectionMode ? (
                  <>
                    <p>Ask across everything that is indexed in this section. The answer names the files and pages it comes from.</p>
                    <p className={a.hint}>
                      {nIndexed === 0 ? "Nothing is indexed yet. Use “Index all”, or open a file and index it." : "The search finds about ten passages, so name the topic you mean. Formulas and figures in a book are not searched, only its text."}
                    </p>
                  </>
                ) : (
                  <>
                    <p>Ask anything about this file: what a part means, a summary of a section, a worked example.</p>
                    <p className={a.hint}>The model reads the file itself, so it can cite pages. Maths is shown as typeset equations.</p>
                  </>
                )}
              </div>
            )}
            {shown?.messages.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className={a.user}>
                  {pagesLabel(m) && <span className={a.tag}>{pagesLabel(m)}</span>}
                  {m.quote && <blockquote className={a.quote}>{m.quote}</blockquote>}
                  <p>{m.text}</p>
                </div>
              ) : (
                <div key={i} className={a.model}>
                  <AskMarkdown text={m.text} onPage={isPdf ? onGoToPage : undefined} onCite={sectionMode ? (c: Cite) => onOpenCited(c.path, c.page) : undefined} />
                  {m.model && <p className={a.by}>{modelLabel(m.model)}</p>}
                  {m.sig !== shown.sig && <p className={a.note}>About an older version of this file.</p>}
                  {m.fallback && <p className={a.note}>A lite model answered because the main models were busy or too slow.</p>}
                </div>
              ),
            )}
            {waiting && (
              <>
                <div className={a.user}>
                  <p>{waiting.question}</p>
                </div>
                <div className={a.model}>
                  <GearSpinner label={sectionMode || searching ? "Searching the index… this can take up to a minute and a half." : "Reading the file… this can take up to a minute when the model is busy."} />
                </div>
              </>
            )}
          </div>

          <div className={a.compose}>
            {failure && (
              <p className={a.error} role="alert">
                {failure}
              </p>
            )}
            {showRead && (
              <div className={a.scope}>
                <label className={a.modelLabel}>
                  <span>Read</span>
                  <select className={`${inputClass} ${a.select}`} value={how} onChange={(e) => setScope(e.target.value as typeof scope)} disabled={waiting !== null} aria-label="What to read">
                    {isPdf && <option value="page">Current page{aboutPage ? ` (${aboutPage})` : ""}</option>}
                    <option value="all">Whole file</option>
                    {isPdf && <option value="range">Pages…</option>}
                    {canSearch && <option value="index">Search the index</option>}
                  </select>
                </label>
                {isPdf && !searching && <span className={a.hint}>{pages} pages</span>}
                {searching && <span className={a.hint}>Searches this file's text in the index; formulas and figures are not read.</span>}
                {how === "range" && (
                  <span className={a.range}>
                    <input className={inputClass} type="number" inputMode="numeric" min={1} max={pages ?? undefined} value={first} onChange={(e) => setFirst(e.target.value)} aria-label="First page" />
                    <span>–</span>
                    <input className={inputClass} type="number" inputMode="numeric" min={1} max={pages ?? undefined} value={last} onChange={(e) => setLast(e.target.value)} aria-label="Last page" />
                  </span>
                )}
              </div>
            )}
            {passage && !sectionMode && (
              <div className={a.passage}>
                <div className={a.passageHead}>
                  <span>Passage from page {passage.page}</span>
                  <button type="button" className={a.passageX} onClick={onPassageDone} aria-label="Remove the passage" disabled={waiting !== null}>
                    ×
                  </button>
                </div>
                <p className={a.passageText} title={passage.text}>
                  {passage.text}
                </p>
                {model === "auto" && <p className={a.hint}>Passage questions are answered by the fast models.</p>}
              </div>
            )}
            <textarea
              className={`${inputClass} ${a.box}`}
              rows={3}
              value={draft}
              placeholder={dictation.listening ? "Listening…" : sectionMode ? "Ask across the indexed files…" : passage ? "Ask about this passage…" : "Ask about this file…"}
              aria-label="Your question"
              maxLength={4000}
              readOnly={dictation.listening}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends; Shift+Enter starts a new line. (Not while an input method is still composing a word.)
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <div className={a.modelRow}>
              <label className={a.modelLabel}>
                <span>Model</span>
                <select className={`${inputClass} ${a.select}`} value={sectionMode ? sectionModel : model} onChange={(e) => (sectionMode ? setSectionModel(e.target.value) : setModel(e.target.value))} disabled={waiting !== null} aria-label="Model">
                  {sectionMode ? (
                    <>
                      {sectionModel === "" && <option value="">No model is answering</option>}
                      <optgroup label="Gemini">{models?.filter((m) => m.provider !== "openai").map(modelOption)}</optgroup>
                      <optgroup label="OpenAI">{models?.filter((m) => m.provider === "openai").map(modelOption)}</optgroup>
                    </>
                  ) : (
                    <>
                  <option value="auto">Auto (fastest answer)</option>
                  {/* With OpenAI set up, the models are listed under their provider; Auto only ever uses Gemini. */}
                  {models?.some((m) => m.provider === "openai") ? (
                    <>
                      <optgroup label="Gemini">{models.filter((m) => m.provider !== "openai").map(modelOption)}</optgroup>
                      <optgroup label="OpenAI (only when picked)">{models.filter((m) => m.provider === "openai").map(modelOption)}</optgroup>
                    </>
                  ) : (
                    models?.map(modelOption)
                  )}
                    </>
                  )}
                </select>
              </label>
              <button type="button" className={a.link} onClick={() => void runCheck(true)} disabled={checking}>
                {checking ? "Checking…" : "Recheck"}
              </button>
            </div>
            {(checking && models === null) || checkFailed || models ? (
              <p className={a.hint}>
                {checking && models === null
                  ? "Checking which models answer…"
                  : checkFailed && models === null
                    ? "Couldn't check the models. Auto still works."
                    : `${shownModels?.filter((m) => m.ok).length} of ${shownModels?.length} models answering. Greyed ones are down for now.`}
              </p>
            ) : null}
            {dictation.error && (
              <p className={a.error} role="alert">
                {dictation.error}
              </p>
            )}
            <div className={a.sendRow}>
              <span className={a.hint} role={dictation.listening ? "status" : undefined}>
                {dictation.listening
                  ? "Listening… say “send it” to ask, or tap the mic to stop."
                  : `Enter sends · Shift+Enter for a new line${aboutPage && !passage && !sectionMode ? ` · reading page ${aboutPage}` : ""}`}
              </span>
              <div className={a.sendButtons}>
                <button
                  type="button"
                  className={a.mic}
                  aria-pressed={dictation.listening}
                  aria-label={dictation.listening ? "Stop dictating" : "Dictate your question"}
                  title={dictation.supported ? (dictation.listening ? "Stop dictating" : "Dictate your question: your browser turns speech into text") : "This browser can't do voice input. Chrome, Edge or Safari can."}
                  onClick={() => (dictation.listening ? dictation.stop() : dictation.start(draft))}
                  disabled={!dictation.supported || !shown || waiting !== null}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="9" y="3" width="6" height="11" rx="3" />
                    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                  </svg>
                </button>
                <Button variant="primary" onClick={() => void send()} disabled={!shown || waiting !== null || !draft.trim() || (sectionMode && (sectionModel === "" || nIndexed === 0))}>
                  {waiting ? "Asking…" : "Ask"}
                </Button>
              </div>
            </div>
          </div>
        </>
      )}

      <Dialog open={history !== null} onClose={() => setHistory(null)} title="Earlier chats">
        <div className={a.dialog}>
          {history?.error ? (
            <p className={a.error} role="alert">
              {history.error}
            </p>
          ) : history?.chats === null ? (
            <GearSpinner label="Loading the earlier chats…" />
          ) : history && history.chats.length === 0 ? (
            <p className={a.hint}>No earlier chats yet. A chat shows up here after you start a new one with New chat.</p>
          ) : (
            <>
              <p className={a.hint}>Tap one to continue it. The chat you have now is kept here too.</p>
              <ul className={a.history}>
                {history?.chats?.map((c) => (
                  <li key={c.id}>
                    <button type="button" className={a.historyItem} onClick={() => void resume(c.id)} disabled={resuming !== null}>
                      <span className={a.historyTitle}>{c.title || "(no question)"}</span>
                      <span className={a.historyMeta}>
                        {new Date(c.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {c.messages} messages{resuming === c.id ? " · opening…" : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className={a.dialogActions}>
            <Button variant="quiet" onClick={() => setHistory(null)}>
              Close
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={confirmNew} onClose={() => setConfirmNew(false)} title="Start a new chat?">
        <div className={a.dialog}>
          <p>{sectionMode ? "The conversation across this section's files is cleared here." : "The conversation about this file is cleared here."} The old chat is kept, and you can continue it later from History.</p>
          <div className={a.dialogActions}>
            <Button variant="quiet" onClick={() => setConfirmNew(false)} disabled={clearing}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void startNew()} disabled={clearing}>
              {clearing ? "Clearing…" : "New chat"}
            </Button>
          </div>
        </div>
      </Dialog>
    </aside>
  );
}
