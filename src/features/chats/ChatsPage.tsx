"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readRemembered, writeRemembered } from "@/core/remember";
import { Button, EmptyState, PageHeader } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { ServerGate } from "@/features/experiments/ServerGate";
import { checkModels, fileName, knownModels, STUDY_SECTIONS, type ModelStatus } from "@/features/study/study";
import { BookChatView } from "./BookChatView";
import { ChatView } from "./ChatView";
import { useChatLists, when, type BookChat, type FreeChat } from "./chats";
import c from "./chats.module.css";

// What is open on the right. A free chat has the id it was opened with (`initial`, null for a new one) and the id it has now (`active`,
// set when a new chat is made on its first question); `view` makes a fresh conversation view for every chat that is opened.
type Selected = { kind: "free"; initial: string | null; active: string | null; view: number } | { kind: "book"; chat: BookChat } | null;

const MODEL_KEY = "chat.model";
const LAST_KEY = "chat.last";
const bookKey = (b: BookChat) => `${b.kind}|${b.section}|${b.source}|${b.path}`;

/** The model to pick when none is chosen: the saved choice if it still answers, else the first OpenAI one, else the first Gemini one. */
function pickModel(models: ModelStatus[], current: string): string {
  if (models.some((m) => m.name === current && m.ok)) return current;
  let saved = "";
  try {
    saved = localStorage.getItem(MODEL_KEY) ?? "";
  } catch {
    // storage is not available: no saved choice
  }
  if (models.some((m) => m.name === saved && m.ok)) return saved;
  return (models.find((m) => m.ok && m.provider === "openai") ?? models.find((m) => m.ok))?.name ?? "";
}

// Chat: free conversations with a model (My chats), and the conversations kept by Study's Ask panel (Book and notes chats), apart from each other.
export function ChatsPage() {
  const { free, books, error, reload, reloadBooks, setFree } = useChatLists();
  const [sel, setSel] = useState<Selected>(null);
  const [views, setViews] = useState(0);
  // The last check of the models is shown at once when the page is opened again; a new one runs quietly.
  const [models, setModels] = useState<ModelStatus[] | null>(() => knownModels());
  const [checking, setChecking] = useState(() => knownModels() === null);
  const [checkFailed, setCheckFailed] = useState(false);
  const [model, setModel] = useState(() => {
    const known = knownModels();
    return known ? pickModel(known, "") : "";
  });

  const runCheck = useCallback(async (fresh: boolean) => {
    if (fresh || knownModels() === null) setChecking(true);
    try {
      const result = await checkModels(fresh);
      setModels(result);
      setCheckFailed(false);
      setModel((m) => pickModel(result, m));
    } catch {
      setCheckFailed(true);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void runCheck(false);
  }, [runCheck]);

  function chooseModel(name: string) {
    setModel(name);
    try {
      localStorage.setItem(MODEL_KEY, name);
    } catch {
      // not saved; the choice still holds until the page is closed
    }
  }

  // The chat that was open comes back when the page is opened again (once the lists are in, so it is known to still exist).
  // Nothing is saved before that, so the saved choice isn't wiped while the lists load.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || free === null || books === null) return;
    restored.current = true;
    const last = readRemembered<{ kind: "free"; id: string | null } | { kind: "book"; key: string }>(LAST_KEY);
    if (last?.kind === "free" && (last.id === null || free.some((x) => x.id === last.id))) open(last.id);
    else if (last?.kind === "book") {
      const chat = books.find((b) => bookKey(b) === last.key);
      if (chat) setSel({ kind: "book", chat });
    }
  }, [free, books]);
  useEffect(() => {
    if (!restored.current) return;
    writeRemembered(LAST_KEY, sel?.kind === "free" ? { kind: "free", id: sel.active } : sel?.kind === "book" ? { kind: "book", key: bookKey(sel.chat) } : null);
  }, [sel]);

  function open(initial: string | null) {
    setViews((n) => n + 1);
    setSel({ kind: "free", initial, active: initial, view: views + 1 });
  }

  const put = (chat: FreeChat) => setFree((list) => [chat, ...(list ?? []).filter((x) => x.id !== chat.id)].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)));
  const activeId = sel?.kind === "free" ? sel.active : null;
  // A chat that was made but has no question yet is only listed while it is open.
  const myChats = (free ?? []).filter((x) => x.messages > 0 || x.id === activeId);

  const bySection = STUDY_SECTIONS.map((s) => ({ section: s, chats: (books ?? []).filter((b) => b.section === s.id) })).filter((g) => g.chats.length > 0);

  return (
    <div className={c.page}>
      <PageHeader title="Chat" sub="Talk to a model, and find the conversations you had about your books and notes." />
      <ServerGate>
        {free === null && !error ? (
          <GearSpinner label="Loading your chats…" />
        ) : error ? (
          <EmptyState title="The chats couldn't be loaded." action={<Button onClick={() => void reload()}>Try again</Button>}>
            <p>{error}</p>
          </EmptyState>
        ) : (
          <div className={c.layout} data-view={sel ? "chat" : "list"}>
            <aside className={c.side} aria-label="Chats">
              <div className={c.sideTop}>
                <Button variant="primary" onClick={() => open(null)}>
                  New chat
                </Button>
              </div>
              <div className={c.sideScroll}>
                <section className={c.group} aria-labelledby="mine-h">
                  <h2 id="mine-h" className={c.groupHead}>
                    My chats
                  </h2>
                  {myChats.length === 0 ? (
                    <p className={c.none}>No chats yet. Start one with New chat.</p>
                  ) : (
                    <ul className={c.items}>
                      {myChats.map((x) => (
                        <li key={x.id}>
                          <button type="button" className={c.item} data-active={activeId === x.id || undefined} onClick={() => open(x.id)}>
                            <span className={c.itemTitle}>{x.title || "New chat"}</span>
                            <span className={c.itemMeta}>{when(x.updatedAt)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className={`${c.group} ${c.books}`} aria-labelledby="books-h">
                  <h2 id="books-h" className={c.groupHead}>
                    Book and notes chats
                  </h2>
                  <p className={c.groupSub}>From the Ask panel in Study, grouped by section.</p>
                  {books === null ? (
                    <GearSpinner label="Loading…" />
                  ) : bySection.length === 0 ? (
                    <p className={c.none}>None yet. Ask about a file in Study and its conversation shows up here.</p>
                  ) : (
                    bySection.map((g) => (
                      <div key={g.section.id} className={c.sectionBlock}>
                        <h3 className={c.sectionName}>{g.section.label}</h3>
                        <ul className={c.items}>
                          {g.chats.map((b) => (
                            <li key={bookKey(b)}>
                              <button type="button" className={c.item} data-active={(sel?.kind === "book" && bookKey(sel.chat) === bookKey(b)) || undefined} onClick={() => setSel({ kind: "book", chat: b })}>
                                <span className={c.itemTitle}>{b.title || "(no question)"}</span>
                                <span className={c.itemMeta}>
                                  {b.kind === "section" ? "All indexed files" : fileName(b.path ?? "")} · {when(b.updatedAt)}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))
                  )}
                </section>
              </div>
            </aside>

            <section className={c.main} aria-label="Conversation">
              {sel === null ? (
                <div className={c.pick}>
                  <p>Open a chat from the list, or start a new one.</p>
                  <Button variant="primary" onClick={() => open(null)}>
                    New chat
                  </Button>
                </div>
              ) : sel.kind === "free" ? (
                <ChatView
                  key={sel.view}
                  chatId={sel.initial}
                  title={free?.find((x) => x.id === sel.initial)?.title ?? ""}
                  models={models}
                  checking={checking}
                  checkFailed={checkFailed}
                  model={model}
                  onModel={chooseModel}
                  onRecheck={() => void runCheck(true)}
                  onCreated={(chat) => {
                    put(chat);
                    setSel((s) => (s?.kind === "free" && s.view === sel.view ? { ...s, active: chat.id } : s));
                  }}
                  onChanged={put}
                  onDeleted={(id) => {
                    setFree((list) => (list ?? []).filter((x) => x.id !== id));
                    setSel(null);
                  }}
                  onBack={() => setSel(null)}
                />
              ) : (
                <BookChatView key={bookKey(sel.chat)} chat={sel.chat} models={models} checking={checking} checkFailed={checkFailed} model={model} onModel={chooseModel} onRecheck={() => void runCheck(true)} onAsked={() => void reloadBooks()} onBack={() => setSel(null)} />
              )}
            </section>
          </div>
        )}
      </ServerGate>
    </div>
  );
}
