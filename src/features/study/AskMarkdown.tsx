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

// Across a section, the model marks its sources as [<file path>, p. 12] (or pp. 12–14, or 12, 15), and just [<file path>] for a notebook or
// text file. Each mark becomes a link "#cite-N", N being the mark's place in `cites`, which the answer turns into a button that opens
// that file (at that page). A path always ends in a file extension, which keeps other bracketed text from being taken for a mark.
const CITE_MARK = /\[([^\[\]]+?\.(?:pdf|ipynb|txt|md|markdown))(?:,\s*pp?\.\s*(\d+(?:\s*[–-]\s*\d+)?(?:\s*,\s*\d+(?:\s*[–-]\s*\d+)?)*))?\s*\](?!\()/gi;
export interface Cite {
  path: string;
  page: number | null;
}
function citeLinks(t: string): { text: string; cites: Cite[] } {
  const cites: Cite[] = [];
  const text = t.replace(CITE_MARK, (_, path: string, pages: string | undefined) => {
    const file = path.trim();
    const name = file.slice(file.lastIndexOf("/") + 1).replace(/\.[A-Za-z0-9]{1,8}$/, "").replace(/[[\]()]/g, "");
    cites.push({ path: file, page: pages ? Number(pages.match(/\d+/)![0]) : null });
    return `[${pages ? `${name}, p. ${pages.trim()}` : name}](#cite-${cites.length - 1})`;
  });
  return { text, cites };
}

// An answer as formatted text: Markdown (with tables) and LaTeX maths. Raw HTML inside the text is not run.
// This file is loaded the first time an answer is shown, because KaTeX is big.
// With onPage (a PDF is open) the page marks are buttons that call it; with onCite (an answer across files) the file marks are.
export function AskMarkdown({ text, onPage, onCite }: { text: string; onPage?: (page: number) => void; onCite?: (cite: Cite) => void }) {
  const cited = onCite ? citeLinks(text) : { text, cites: [] as Cite[] };
  return (
    <div className={a.md}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          a: ({ href, children }) => {
            if (href?.startsWith("#cite-")) {
              const cite = cited.cites[Number(href.slice(6))];
              if (!cite || !onCite) return <>{children}</>;
              return (
                <button type="button" className={a.pageChip} onClick={() => onCite(cite)} title={cite.page ? `Open ${cite.path} at page ${cite.page}` : `Open ${cite.path}`}>
                  {children}
                </button>
              );
            }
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
        {dollars(onPage ? pageLinks(cited.text) : cited.text)}
      </ReactMarkdown>
    </div>
  );
}
