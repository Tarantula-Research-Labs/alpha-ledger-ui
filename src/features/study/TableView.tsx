"use client";

import { useEffect, useState } from "react";
import { GearSpinner } from "@/core/ui/GearSpinner";
import st from "./study.module.css";

interface Sheet {
  name: string;
  rows: string[][];
  total_rows: number;
}

// A CSV or Excel file the server has read into rows: one tab per sheet, the first row as the header.
// A long sheet arrives cut short (total_rows says how long it really is); Ask Gemini can read more of it.
export function TableView({ url }: { url: string }) {
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { sheets: Sheet[] }) => {
        if (!live) return;
        setSheets(d.sheets);
        setActive(0);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [url]);

  if (failed) return <div className={st.centre}><p>The table couldn&apos;t be loaded. Try Reload.</p></div>;
  if (sheets === null) return <div className={st.centre}><GearSpinner label="Loading…" /></div>;
  if (sheets.length === 0) return <div className={st.centre}><p>This file has no sheets.</p></div>;

  const sheet = sheets[Math.min(active, sheets.length - 1)];
  const [head, ...body] = sheet.rows;
  const width = Math.max(0, ...sheet.rows.map((r) => r.length));
  const pad = (r: string[]) => Array.from({ length: width }, (_, i) => r[i] ?? "");
  const cut = sheet.total_rows > sheet.rows.length;

  return (
    <div className={st.tableView}>
      {sheets.length > 1 && (
        <div className={st.sheetTabs} role="tablist">
          {sheets.map((s, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === active} className={i === active ? st.sheetTabOn : st.sheetTab} onClick={() => setActive(i)}>
              {s.name}
            </button>
          ))}
        </div>
      )}
      {cut && <p className={st.tableNote}>Showing the first {sheet.rows.length.toLocaleString()} of {sheet.total_rows.toLocaleString()} rows. Ask Gemini can read more of it.</p>}
      <div className={st.tableScroll}>
        {sheet.rows.length === 0 ? (
          <p className={st.tableNote}>This sheet is empty.</p>
        ) : (
          <table className={st.table}>
            <thead>
              <tr>
                {pad(head).map((c, i) => (
                  <th key={i} title={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, i) => (
                <tr key={i}>
                  {pad(r).map((c, j) => (
                    <td key={j} title={c}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
