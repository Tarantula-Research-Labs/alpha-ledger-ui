"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, type ReactNode } from "react";
import { modelLabel } from "@/features/study/study";
import a from "@/features/study/ask.module.css";

// KaTeX and the Markdown renderer are only fetched when the first answer is shown.
const AskMarkdown = dynamic(() => import("@/features/study/AskMarkdown").then((m) => m.AskMarkdown), {
  ssr: false,
  loading: () => <p className={a.plain}>…</p>,
});

export interface Line {
  role: "user" | "model";
  text: string;
  model?: string;
  /** A small label on a question: the page it was about, or "Index search". */
  tag?: string | null;
  /** A passage the question was about. */
  quote?: string;
}

/** A conversation as bubbles: your questions on the right, typeset answers on the left. `children` goes below the last message (a waiting spinner). */
export function Messages({ lines, empty, children }: { lines: Line[]; empty?: ReactNode; children?: ReactNode }) {
  const end = useRef<HTMLDivElement>(null);
  const count = lines.length;
  const hasMore = Boolean(children);
  // Show the newest message: after a question is sent, an answer arrives or another chat opens.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [count, hasMore]);

  return (
    <div className={a.list} role="log" aria-live="polite">
      {count === 0 && !hasMore && empty}
      {lines.map((m, i) =>
        m.role === "user" ? (
          <div key={i} className={a.user}>
            {m.tag && <span className={a.tag}>{m.tag}</span>}
            {m.quote && <blockquote className={a.quote}>{m.quote}</blockquote>}
            <p>{m.text}</p>
          </div>
        ) : (
          <div key={i} className={a.model}>
            <AskMarkdown text={m.text} />
            {m.model && <p className={a.by}>{modelLabel(m.model)}</p>}
          </div>
        ),
      )}
      {children}
      <div ref={end} />
    </div>
  );
}
