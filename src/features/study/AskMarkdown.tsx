"use client";

import "katex/dist/katex.min.css";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import a from "./ask.module.css";

// Gemini sometimes writes maths as \( ... \) and \[ ... \] although it is asked for $ ... $ and $$ ... $$, and a one-line $$ ... $$
// would show inline. Turn all of that into the forms that render: $ ... $ inline, and $$ on its own lines for a displayed equation.
const dollars = (t: string) =>
  t
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => `\n$$\n${m.trim()}\n$$\n`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => `$${m.trim()}$`)
    .replace(/^[ \t]*\$\$([^\n$]+?)\$\$[ \t]*$/gm, (_, m: string) => `$$\n${m.trim()}\n$$`);

// Gemini is asked to mark the pages it relies on as [p. 12] or [pp. 12–14] (or [p. 12, 15]). In a PDF each of these becomes a link that
// the answer turns into a button which goes to that page. "#page-N" is the link's address; a range goes to its first page.
const PAGE_MARK = /\[pp?\.\s*(\d+(?:\s*[–-]\s*\d+)?(?:\s*,\s*\d+(?:\s*[–-]\s*\d+)?)*)\s*\]/g;
const pageLinks = (t: string) =>
  t.replace(PAGE_MARK, (_, list: string) =>
    list
      .split(",")
      .map((part) => part.trim())
      .map((part) => `[${/[–-]/.test(part) ? "pp." : "p."} ${part}](#page-${part.match(/\d+/)![0]})`)
      .join(" "),
  );

// An answer as formatted text: Markdown (with tables) and LaTeX maths. Raw HTML inside the text is not run.
// This file is loaded the first time an answer is shown, because KaTeX is big.
// With onPage (a PDF is open) the page marks are buttons that call it.
export function AskMarkdown({ text, onPage }: { text: string; onPage?: (page: number) => void }) {
  return (
    <div className={a.md}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          a: ({ href, children }) => {
            const n = onPage && href?.startsWith("#page-") ? Number(href.slice(6)) : NaN;
            if (Number.isNaN(n)) return href?.startsWith("#page-") ? <>{children}</> : <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
            return (
              <button type="button" className={a.pageChip} onClick={() => onPage?.(n)} title={`Go to page ${n}`}>
                {children}
              </button>
            );
          },
        }}
      >
        {dollars(onPage ? pageLinks(text) : text)}
      </ReactMarkdown>
    </div>
  );
}
