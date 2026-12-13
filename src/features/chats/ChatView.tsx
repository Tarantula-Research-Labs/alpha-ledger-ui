"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Dialog, inputClass } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { modelLabel, errorText, type ModelStatus } from "@/features/study/study";
import { useDictation } from "@/features/study/useDictation";
import a from "@/features/study/ask.module.css";
import { askFreeChat, createChat, deleteFreeChat, loadFreeChat, renameFreeChat, type FreeChat, type FreeMessage } from "./chats";
import { Messages } from "./Messages";
import c from "./chats.module.css";

export interface ModelPick {
  models: ModelStatus[] | null;
  checking: boolean;
  checkFailed: boolean;
  model: string;
  onModel: (name: string) => void;
  onRecheck: () => void;
}

interface Props extends ModelPick {
  /** The chat to open; null = a new chat, which is only made on the server when the first question is sent (the page keeps passing null then, so nothing reloads). */
  chatId: string | null;
  title: string;
  /** A new chat was made on the server (so the list can show it). */
  onCreated: (chat: FreeChat) => void;
  /** A question was answered, or the chat was renamed. */
  onChanged: (chat: FreeChat) => void;
  onDeleted: (id: string) => void;
  onBack: () => void;
}

const modelOption = (m: ModelStatus) => (
  <option key={m.name} value={m.name} disabled={!m.ok}>
    {modelLabel(m.name)}
    {m.ok ? (m.ms !== null ? ` · ${(m.ms / 1000).toFixed(1)}s` : "") : ` – ${m.reason ?? "not answering"}`}
  </option>
);

// One free chat: the conversation, the model to ask and the box for the question. Opened again with another chatId, it starts over (the page keys it).
export function ChatView({ chatId, title, models, checking, checkFailed, model, onModel, onRecheck, onCreated, onChanged, onDeleted, onBack }: Props) {
  const [id, setId] = useState(chatId);
  const [name, setName] = useState(title);
  const [messages, setMessages] = useState<FreeMessage[] | null>(chatId ? null : []);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!chatId) return;
    let live = true;
    setLoadError(null);
    loadFreeChat(chatId)
      .then((r) => {
        if (live) setMessages(r.messages);
      })
      .catch((e) => {
        if (live) setLoadError(errorText(e, "The chat couldn't be loaded."));
      });
    return () => {
      live = false;
    };
  }, [chatId, retry]);

  const sendRef = useRef<(spoken?: string) => Promise<void>>(async () => {});
  const dictation = useDictation({
    lang: "en-IN",
    onText: setDraft,
    onSend: (text) => {
      setDraft(text);
      void sendRef.current(text);
    },
  });
  const stopDictation = dictation.stop;
  useEffect(() => stopDictation, [stopDictation]);

  async function send(spoken?: string) {
    stopDictation();
    const question = (spoken ?? draft).trim();
    if (!question || waiting !== null || messages === null || !model) return;
    setWaiting(question);
    setError(null);
    try {
      let target = id;
      if (!target) {
        const chat = await createChat();
        target = chat.id;
        setId(target);
        onCreated(chat);
      }
      const r = await askFreeChat(target, question, model);
      setMessages((m) => [...(m ?? []), { role: "user", text: question, at: r.message.at }, r.message]);
      setName(r.chat.title);
      setDraft("");
      onChanged(r.chat);
    } catch (e) {
      setError(errorText(e, "The question couldn't be asked."));
    } finally {
      setWaiting(null);
    }
  }
  sendRef.current = send;

  async function rename() {
    if (!id || renaming === null || !renaming.trim()) return;
    setBusy(true);
    try {
      const chat = await renameFreeChat(id, renaming.trim());
      setName(chat.title);
      onChanged(chat);
      setRenaming(null);
    } catch (e) {
      setError(errorText(e, "The chat couldn't be renamed."));
      setRenaming(null);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!id) return;
    setBusy(true);
    try {
      await deleteFreeChat(id);
      onDeleted(id);
    } catch (e) {
      setError(errorText(e, "The chat couldn't be deleted."));
      setRemoving(false);
    } finally {
      setBusy(false);
    }
  }

  const pickable = models?.some((m) => m.ok) ?? false;
  return (
    <>
      <div className={c.mainHead}>
        <button type="button" className={c.back} onClick={onBack} aria-label="Back to the chats">
          ‹
        </button>
        <h2 className={c.mainTitle}>{name || "New chat"}</h2>
        {id && (
          <>
            <Button variant="quiet" onClick={() => setRenaming(name)} disabled={waiting !== null}>
              Rename
            </Button>
            <Button variant="quiet" onClick={() => setRemoving(true)} disabled={waiting !== null}>
              Delete
            </Button>
          </>
        )}
      </div>

      {loadError ? (
        <div className={a.centre}>
          <p>{loadError}</p>
          <Button onClick={() => setRetry((n) => n + 1)}>Try again</Button>
        </div>
      ) : messages === null ? (
        <div className={a.centre}>
          <GearSpinner label="Loading the chat…" />
        </div>
      ) : (
        <>
          <Messages
            lines={[...messages, ...(waiting ? [{ role: "user" as const, text: waiting }] : [])]}
            empty={
              <div className={a.empty}>
                <p>Ask anything. This chat is not about a book or a file: the model answers from what it knows, and remembers this conversation.</p>
                <p className={a.hint}>Pick the model below. Maths is shown as typeset equations.</p>
              </div>
            }
          >
            {waiting !== null && (
              <div className={a.model}>
                <GearSpinner label="Thinking… this can take up to a minute when the model is busy." />
              </div>
            )}
          </Messages>

          <div className={a.compose}>
            {error && (
              <p className={a.error} role="alert">
                {error}
              </p>
            )}
            <textarea
              className={`${inputClass} ${a.box}`}
              rows={3}
              value={draft}
              placeholder={dictation.listening ? "Listening…" : "Ask anything…"}
              aria-label="Your question"
              maxLength={4000}
              readOnly={dictation.listening || waiting !== null}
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
                <select className={`${inputClass} ${a.select}`} value={model} onChange={(e) => onModel(e.target.value)} disabled={waiting !== null} aria-label="Model">
                  {model === "" && <option value="">No model is answering</option>}
                  <optgroup label="Gemini">{models?.filter((m) => m.provider !== "openai").map(modelOption)}</optgroup>
                  <optgroup label="OpenAI">{models?.filter((m) => m.provider === "openai").map(modelOption)}</optgroup>
                </select>
              </label>
              <button type="button" className={a.link} onClick={onRecheck} disabled={checking}>
                {checking ? "Checking…" : "Recheck"}
              </button>
            </div>
            <p className={a.hint}>
              {checking && models === null
                ? "Checking which models answer…"
                : checkFailed && models === null
                  ? "Couldn't check the models. Try Recheck."
                  : models && !pickable
                    ? "No model is answering right now. Try Recheck in a moment."
                    : "You pick the model for each chat; there is no Auto here."}
            </p>
            {dictation.error && (
              <p className={a.error} role="alert">
                {dictation.error}
              </p>
            )}
            <div className={a.sendRow}>
              <span className={a.hint} role={dictation.listening ? "status" : undefined}>
                {dictation.listening ? "Listening… say “send it” to ask, or tap the mic to stop." : "Enter sends · Shift+Enter for a new line"}
              </span>
              <div className={a.sendButtons}>
                <button
                  type="button"
                  className={a.mic}
                  aria-pressed={dictation.listening}
                  aria-label={dictation.listening ? "Stop dictating" : "Dictate your question"}
                  title={dictation.supported ? (dictation.listening ? "Stop dictating" : "Dictate your question: your browser turns speech into text") : "This browser can't do voice input. Chrome, Edge or Safari can."}
                  onClick={() => (dictation.listening ? dictation.stop() : dictation.start(draft))}
                  disabled={!dictation.supported || waiting !== null}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="9" y="3" width="6" height="11" rx="3" />
                    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                  </svg>
                </button>
                <Button variant="primary" onClick={() => void send()} disabled={waiting !== null || !draft.trim() || !model}>
                  {waiting !== null ? "Asking…" : "Ask"}
                </Button>
              </div>
            </div>
          </div>
        </>
      )}

      <Dialog open={renaming !== null} onClose={() => setRenaming(null)} title="Rename this chat">
        <form
          className={a.dialog}
          onSubmit={(e) => {
            e.preventDefault();
            void rename();
          }}
        >
          <input className={inputClass} value={renaming ?? ""} onChange={(e) => setRenaming(e.target.value)} maxLength={80} aria-label="Chat name" autoFocus />
          <div className={a.dialogActions}>
            <Button variant="quiet" onClick={() => setRenaming(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void rename()} disabled={busy || !renaming?.trim()}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={removing} onClose={() => setRemoving(false)} title="Delete this chat?">
        <div className={a.dialog}>
          <p>The chat disappears from your list. A copy of its messages stays in storage, but this page can&apos;t bring it back.</p>
          <div className={a.dialogActions}>
            <Button variant="quiet" onClick={() => setRemoving(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void remove()} disabled={busy}>
              {busy ? "Deleting…" : "Delete"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
