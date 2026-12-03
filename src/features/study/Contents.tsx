"use client";

import { useEffect, useMemo, useState } from "react";
import { inputClass } from "@/core/ui";
import type { OutlineItem } from "./study";
import st from "./study.module.css";

interface Row {
  id: string; // position in the tree, like "2.0.3"
  title: string;
  page: number | null;
  depth: number;
  parent: string | null;
  hasChildren: boolean;
}

// The tree in reading order, as a flat list (so the open entry can be found and the search can run over it).
function flatten(items: OutlineItem[], depth = 0, parent: string | null = null, out: Row[] = []): Row[] {
  items.forEach((it, i) => {
    const id = parent === null ? String(i) : `${parent}.${i}`;
    out.push({ id, title: it.title, page: it.page, depth, parent, hasChildren: it.items.length > 0 });
    flatten(it.items, depth + 1, id, out);
  });
  return out;
}

/**
 * The PDF's own table of contents. Entries with sub-entries open and close; the entry for the page being read is marked,
 * and its parents open to show it. A click on an entry that has a page asks the reader to go there. The search box lists
 * the matching entries only.
 */
export function Contents({ items, page, onPick, onFold }: { items: OutlineItem[]; page: number | null; onPick: (page: number) => void; onFold?: () => void }) {
  const rows = useMemo(() => flatten(items), [items]);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();

  // The entry being read: the last one that starts on or before the current page.
  const currentId = useMemo(() => {
    if (page === null) return null;
    let best: Row | null = null;
    for (const r of rows) if (r.page !== null && r.page <= page && (best === null || r.page >= (best.page ?? 0))) best = r;
    return best?.id ?? null;
  }, [rows, page]);

  // Open the parents of the entry being read, so it can be seen.
  useEffect(() => {
    if (!currentId) return;
    const byId = new Map(rows.map((r) => [r.id, r]));
    setOpen((prev) => {
      const next = new Set(prev);
      for (let r = byId.get(currentId)?.parent ?? null; r !== null; r = byId.get(r)?.parent ?? null) next.add(r);
      return next.size === prev.size ? prev : next;
    });
  }, [currentId, rows]);

  // Keep the entry being read in view.
  useEffect(() => {
    if (!currentId) return;
    document.getElementById(`toc-${currentId}`)?.scrollIntoView({ block: "nearest" });
  }, [currentId, open]);

  function toggle(id: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const shown = q
    ? rows.filter((r) => r.title.toLowerCase().includes(q))
    : rows.filter((r) => {
        for (let p = r.parent; p !== null; p = byId.get(p)?.parent ?? null) if (!open.has(p)) return false;
        return true;
      });

  return (
    <>
      <div className={st.search}>
        <input className={inputClass} type="search" placeholder="Search contents" aria-label="Search contents" value={query} onChange={(e) => setQuery(e.target.value)} />
        {onFold && (
          <button type="button" className={st.treeFold} onClick={onFold} aria-label="Hide the side panel" title="Hide the side panel">
            ‹
          </button>
        )}
      </div>
      <div className={st.treeScroll}>
        {shown.length === 0 ? (
          <p className={st.none}>No entries match.</p>
        ) : (
          <ul className={st.list}>
            {shown.map((r) => {
              const isOpen = open.has(r.id);
              return (
                <li key={r.id} id={`toc-${r.id}`} style={{ paddingLeft: q ? 0 : r.depth * 14 }}>
                  <div className={st.tocRow} data-current={r.id === currentId || undefined}>
                    {!q && r.hasChildren ? (
                      <button type="button" className={st.tocChevron} data-open={isOpen || undefined} aria-expanded={isOpen} aria-label={isOpen ? "Close this entry" : "Open this entry"} onClick={() => toggle(r.id)}>
                        ›
                      </button>
                    ) : (
                      <span className={st.tocChevron} aria-hidden="true" />
                    )}
                    <button type="button" className={st.tocTitle} disabled={r.page === null} aria-current={r.id === currentId ? "location" : undefined} title={r.title} onClick={() => r.page !== null && onPick(r.page)}>
                      <span className={st.tocText}>{r.title}</span>
                      {r.page !== null && <span className={st.tocPage}>{r.page}</span>}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
