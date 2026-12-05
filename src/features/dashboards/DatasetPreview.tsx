"use client";

// The datasets the code returned: rows, columns with their types, and the first rows of each.
import { useState } from "react";
import { formatCount } from "@/core/format";
import { Button } from "@/core/ui";
import { download, safeName, toCSV } from "./table";
import type { Datasets } from "./types";
import s from "./dashboards.module.css";

const PREVIEW_ROWS = 50;

export function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : Math.abs(v) >= 1e-3 && Math.abs(v) < 1e7 ? v.toFixed(4).replace(/0+$/, "").replace(/\.$/, "") : v.toPrecision(4);
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function DataTable({ columns, dtypes, rows }: { columns: string[]; dtypes?: string[]; rows: unknown[][] }) {
  return (
    <div className={s.tableWrap}>
      <table className={s.table}>
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={i} scope="col">
                <span>{c}</span>
                {dtypes && <span className={s.dtype}>{dtypes[i]}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j} className={typeof v === "number" ? s.num : undefined}>
                  {cellText(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DatasetPreview({ datasets }: { datasets: Datasets }) {
  const names = Object.keys(datasets);
  const [picked, setPicked] = useState<string | null>(null);
  const active = picked && datasets[picked] ? picked : names[0];
  if (!names.length) return <p className={s.help}>The code ran but declared no datasets. End it with result({"{"}&quot;name&quot;: df{"}"}).</p>;
  const ds = datasets[active];
  return (
    <div className={s.stack}>
      <div className={s.chips} role="tablist" aria-label="Datasets">
        {names.map((n) => (
          <button key={n} type="button" role="tab" aria-selected={n === active} className={s.chip} onClick={() => setPicked(n)}>
            {n}
          </button>
        ))}
      </div>
      <div className={s.previewHead}>
        <span className={s.help}>
          {formatCount(ds.rows)} rows × {ds.columns.length} columns
          {ds.truncated && ` · first ${formatCount(ds.data.length)} rows kept`}
          {ds.data.length > PREVIEW_ROWS && ` · showing the first ${PREVIEW_ROWS}`}
        </span>
        <Button variant="quiet" onClick={() => download(`${safeName(active)}.csv`, new Blob([toCSV(ds)], { type: "text/csv" }))}>
          Download CSV
        </Button>
      </div>
      <DataTable columns={ds.columns} dtypes={ds.dtypes} rows={ds.data.slice(0, PREVIEW_ROWS)} />
    </div>
  );
}
