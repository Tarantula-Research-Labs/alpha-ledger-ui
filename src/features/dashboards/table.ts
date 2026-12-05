// Small helpers for the datasets Python hands over (pandas "split" layout).
import type { Dataset, DashboardDoc, SourceRef } from "./types";

export function column(ds: Dataset, name: string): unknown[] {
  const i = ds.columns.indexOf(name);
  return i < 0 ? [] : ds.data.map((r) => r[i]);
}

export const dtypeOf = (ds: Dataset, name: string) => ds.dtypes[ds.columns.indexOf(name)] ?? "";
export const isNumericDtype = (d: string) => /^(u?int|float|Int|UInt|Float)/.test(d);
export const isDateDtype = (d: string) => d.startsWith("datetime");
export const numericColumns = (ds: Dataset) => ds.columns.filter((c) => isNumericDtype(dtypeOf(ds, c)));

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(ds: Dataset): string {
  return [ds.columns.map(csvCell).join(","), ...ds.data.map((r) => r.map(csvCell).join(","))].join("\n");
}

export function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A file-name-safe version of a title. */
export const safeName = (s: string) => s.trim().replace(/[^A-Za-z0-9._ -]+/g, "").replace(/\s+/g, "_").slice(0, 80) || "chart";

/** Identifies the data a set of results came from: the code and the pinned sources (cyrb53 hash). */
export function fingerprint(doc: Pick<DashboardDoc, "prep_code" | "sources">): string {
  const text = JSON.stringify([doc.prep_code, doc.sources.map((s: SourceRef) => [s.name, s.section, s.zip, s.version, s.mlflow_experiment])]);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export const newId = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 9)}`;
