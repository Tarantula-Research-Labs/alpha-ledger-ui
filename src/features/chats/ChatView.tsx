"use client";

import { useEffect, useState } from "react";
import { clearDraft, writeRemembered } from "@/core/remember";
import { Button, Dialog, inputClass } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { errorText } from "@/features/study/study";
import a from "@/features/study/ask.module.css";
import { askFreeChat, createChat, deleteFreeChat, loadFreeChat, renameFreeChat, type FreeChat, type FreeMessage } from "./chats";
import { Composer, type ModelPick } from "./Composer";
import { Messages } from "./Messages";
import c from "./chats.module.css";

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

const draftKey = (chatId: string | null) => `chat.draft.free|${chatId ?? "new"}`;

// One free chat: the conversation, the model to ask and the box for the question. Opened again with another chatId, it starts over (the page keys it).
export function ChatView({ chatId, title, models, checking, checkFailed, model, onModel, onRecheck, onCreated, onChanged, onDeleted, onBack }: Props) {
  const [id, setId] = useState(chatId);
  // The chat the question box belongs to (it keeps its text under this chat's name). A new chat only gets its own name once its first
  // question has been dealt with, so the text doesn't move while the question is on its way.
  const [boxId, setBoxId] = useState(chatId);
  const [name, setName] = useState(title);
  const [messages, setMessages] = useState<FreeMessage[] | null>(chatId ? null : []);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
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

  // Sends a question; true when it was answered (the box is emptied), false when it failed (the question stays in the box).
  async function ask(question: string): Promise<boolean> {
    if (waiting !== null || messages === null) return false;
    setWaiting(question);
    setError(null);
    let target = id;
    try {
      if (!target) {
        const chat = await createChat();
        target = chat.id;
        setId(target);
        onCreated(chat);
      }
      const r = await askFreeChat(target, question, model);
      setMessages((m) => [...(m ?? []), { role: "user", text: question, at: r.message.at }, r.message]);
      setName(r.chat.title);
      onChanged(r.chat);
      return true;
    } catch (e) {
      setError(errorText(e, "The question couldn't be asked."));
      if (target && !id) {
        // The chat was just made and the question failed: the text stays in the box, now under the new chat's name.
        writeRemembered(draftKey(target), question);
        clearDraft(draftKey(null));
      }
      return false;
    } finally {
      setWaiting(null);
      setBoxId(target);
    }
  }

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

          <Composer draftKey={draftKey(boxId)} placeholder="Ask anything…" onAsk={ask} waiting={waiting !== null} error={error} models={models} checking={checking} checkFailed={checkFailed} model={model} onModel={onModel} onRecheck={onRecheck} />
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
