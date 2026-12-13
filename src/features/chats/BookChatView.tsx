"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { askIndexed, askSection, askStudy, errorText, fileName, indexKey, loadChat, loadSectionChat, STUDY_SECTIONS, UPLOADS_FOLDER, useIndex, type ChatMessage } from "@/features/study/study";
import a from "@/features/study/ask.module.css";
import type { BookChat } from "./chats";
import { Composer, type ModelPick } from "./Composer";
import { Messages, type Line } from "./Messages";
import c from "./chats.module.css";

/** Where the conversation's file sits in Study's tree (an upload in a section with a GitHub repo is under "Uploads/"). */
export function treePathOf(chat: BookChat): string | null {
  if (chat.kind === "section" || chat.path === null) return null;
  const hasRepo = STUDY_SECTIONS.find((s) => s.id === chat.section)?.hasRepo;
  return chat.source === "upload" && hasRepo ? `${UPLOADS_FOLDER}/${chat.path}` : chat.path;
}

/** The small label on a question: the pages it was about, or that it searched the index. */
function tagOf(m: ChatMessage): string | null {
  if (m.indexed) return "Index search";
  if (m.firstPage !== undefined && m.lastPage !== undefined) return m.firstPage === m.lastPage ? `Page ${m.firstPage}` : `Pages ${m.firstPage}–${m.lastPage}`;
  return m.page !== undefined ? `Page ${m.page}` : null;
}

const toLine = (m: ChatMessage): Line => ({ role: m.role, text: m.text, model: m.model, tag: m.role === "user" ? tagOf(m) : null, quote: m.quote });

interface Props extends ModelPick {
  chat: BookChat;
  /** A question was answered here (the list of book chats is read again). */
  onAsked: () => void;
  onBack: () => void;
}

// A conversation from the Study Ask panel, read and continued here. It is the same saved conversation Study shows for that file or section.
// A file that is in the search index is asked through its passages; any other file is read whole (no page is being read here).
export function BookChatView({ chat, models, checking, checkFailed, model, onModel, onRecheck, onAsked, onBack }: Props) {
  const section = STUDY_SECTIONS.find((s) => s.id === chat.section) ?? STUDY_SECTIONS[0];
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const tree = treePathOf(chat);
  const href = tree ? `${section.href}?file=${encodeURIComponent(tree)}` : section.href;
  const target = chat.kind === "file" && chat.source !== null && chat.path !== null ? { section: chat.section, source: chat.source, path: chat.path } : null;

  // The index is only asked about when the server has OpenAI models (that is where the index lives).
  const hasOpenai = models?.some((m) => m.provider === "openai") ?? false;
  const index = useIndex(chat.section, hasOpenai);
  const entry = target ? index.files?.find((e) => indexKey(e.source, e.path) === indexKey(target.source, target.path)) : undefined;
  const searching = entry?.state === "ready" || entry?.state === "outdated";

  useEffect(() => {
    let live = true;
    setError(null);
    (target ? loadChat(target) : loadSectionChat(chat.section))
      .then((r) => {
        if (live) setMessages(r.messages);
      })
      .catch((e) => {
        if (live) setError(errorText(e, "The conversation couldn't be loaded."));
      });
    return () => {
      live = false;
    };
    // The conversation is chosen by these; `target` is made from them.
  }, [chat.kind, chat.section, chat.source, chat.path, retry]);

  // Sends a question; true when it was answered (the box is emptied), false when it failed (the question stays in the box).
  async function ask(question: string): Promise<boolean> {
    if (asking !== null || messages === null) return false;
    setAsking(question);
    setFailure(null);
    try {
      const reply = target ? (searching ? await askIndexed(target, question, model) : await askStudy(target, question, undefined, model)) : await askSection(chat.section, question, model);
      const asked: ChatMessage = { role: "user", text: question, at: new Date().toISOString(), sig: reply.sig, indexed: target && searching ? true : undefined };
      setMessages((m) => [...(m ?? []), asked, reply]);
      onAsked();
      return true;
    } catch (e) {
      setFailure(errorText(e, "Couldn't get an answer."));
      return false;
    } finally {
      setAsking(null);
    }
  }

  const note = target ? (searching ? "Answers from this file's passages in the search index." : "Reads the whole file: it isn't in the search index.") : "Searches all the indexed files of this section.";
  const lines = [...(messages ?? []).map(toLine), ...(asking ? [{ role: "user" as const, text: asking }] : [])];

  return (
    <>
      <div className={c.mainHead}>
        <button type="button" className={c.back} onClick={onBack} aria-label="Back to the chats">
          ‹
        </button>
        <div className={c.mainTitleBox}>
          <h2 className={c.mainTitle}>{chat.kind === "section" ? "All indexed files" : fileName(chat.path ?? "")}</h2>
          <span className={c.mainSub}>{section.label} · from Study</span>
        </div>
        <Link href={href} className={c.openLink}>
          Open in Study
        </Link>
      </div>
      {error ? (
        <div className={a.centre}>
          <p>{error}</p>
          <Button onClick={() => setRetry((n) => n + 1)}>Try again</Button>
        </div>
      ) : messages === null ? (
        <div className={a.centre}>
          <GearSpinner label="Loading the conversation…" />
        </div>
      ) : (
        <>
          <Messages lines={lines} empty={<p className={a.empty}>This conversation is empty now.</p>}>
            {asking !== null && (
              <div className={a.model}>
                <GearSpinner label={target && !searching ? "Reading the file… this can take up to a minute when the model is busy." : "Searching the index… this can take up to a minute and a half."} />
              </div>
            )}
          </Messages>
          <Composer
            draftKey={`chat.draft.${chat.kind}|${chat.section}|${chat.source ?? ""}|${chat.path ?? ""}`}
            placeholder={chat.kind === "section" ? "Ask across the indexed files…" : "Ask about this file…"}
            onAsk={ask}
            waiting={asking !== null}
            error={failure}
            note={note}
            models={models}
            checking={checking}
            checkFailed={checkFailed}
            model={model}
            onModel={onModel}
            onRecheck={onRecheck}
          />
        </>
      )}
    </>
  );
}
