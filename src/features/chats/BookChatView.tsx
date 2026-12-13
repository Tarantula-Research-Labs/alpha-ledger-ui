"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { errorText, fileName, loadChat, loadSectionChat, STUDY_SECTIONS, UPLOADS_FOLDER, type ChatMessage } from "@/features/study/study";
import a from "@/features/study/ask.module.css";
import type { BookChat } from "./chats";
import { Messages } from "./Messages";
import c from "./chats.module.css";

/** Where the conversation's file sits in Study's tree (an upload in a section with a GitHub repo is under "Uploads/"). */
export function treePathOf(chat: BookChat): string | null {
  if (chat.kind === "section" || chat.path === null) return null;
  const hasRepo = STUDY_SECTIONS.find((s) => s.id === chat.section)?.hasRepo;
  return chat.source === "upload" && hasRepo ? `${UPLOADS_FOLDER}/${chat.path}` : chat.path;
}

// A conversation from the Study Ask panel, read here. It is continued in Study, where the file is.
export function BookChatView({ chat, onBack }: { chat: BookChat; onBack: () => void }) {
  const section = STUDY_SECTIONS.find((s) => s.id === chat.section) ?? STUDY_SECTIONS[0];
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const tree = treePathOf(chat);
  const href = tree ? `${section.href}?file=${encodeURIComponent(tree)}` : section.href;

  useEffect(() => {
    let live = true;
    setError(null);
    (chat.kind === "section" || chat.source === null || chat.path === null ? loadSectionChat(chat.section) : loadChat({ section: chat.section, source: chat.source, path: chat.path }))
      .then((r) => {
        if (live) setMessages(r.messages);
      })
      .catch((e) => {
        if (live) setError(errorText(e, "The conversation couldn't be loaded."));
      });
    return () => {
      live = false;
    };
  }, [chat.kind, chat.section, chat.source, chat.path, retry]);

  return (
    <>
      <div className={c.mainHead}>
        <button type="button" className={c.back} onClick={onBack} aria-label="Back to the chats">
          ‹
        </button>
        <div className={c.mainTitleBox}>
          <h2 className={c.mainTitle}>{chat.kind === "section" ? "All indexed files" : fileName(chat.path ?? "")}</h2>
          <span className={c.mainSub}>{section.label}</span>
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
          <Messages lines={messages} empty={<p className={a.empty}>This conversation is empty now.</p>} />
          <p className={c.bookNote}>A conversation from Study&apos;s Ask panel. It is about {chat.kind === "section" ? "the indexed files of this section" : "this file"}, so it is continued in Study.</p>
        </>
      )}
    </>
  );
}
