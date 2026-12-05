"use client";

// The public page of a dashboard share link: the frozen pages and charts, drawn from the frozen data.
// No sign-in, no Python, no server: the copy is read from S3 through /api/share/<code>.
import { useEffect, useState } from "react";
import { ApiError, apiRequest } from "@/core/api";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { fetchResults } from "./api";
import { toDoc } from "./doc";
import { PageGrid } from "./PageGrid";
import type { DashboardDoc, Datasets, StoredDoc } from "./types";
import { useNarrow } from "./useNarrow";
import s from "./dashboards.module.css";


export function SharedDashboard({ code, version }: { code: string; version: number }) {
  const narrow = useNarrow();
  const [doc, setDoc] = useState<DashboardDoc | null>(null);
  const [datasets, setDatasets] = useState<Datasets | null>(null);
  const [pageId, setPageId] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const stored = await apiRequest<StoredDoc>(`/share/${code}?part=data&v=${version}`, { cache: "default" });
        const { url } = await apiRequest<{ url: string }>(`/share/${code}?part=results`);
        const results = await fetchResults(url);
        if (!live) return;
        const d = toDoc(stored);
        setDoc(d);
        setPageId(d.pages[0].id);
        setDatasets(results.datasets);
      } catch (e) {
        if (live) setError(e instanceof ApiError ? e.message : "This dashboard couldn't be loaded.");
      }
    })();
    return () => {
      live = false;
    };
  }, [code, version]);

  if (error) return <p className={s.errorText}>{error}</p>;
  if (!doc) return <GearSpinner label="Loading the dashboard…" />;
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
  return (
    <div className={s.editor}>
      {doc.pages.length > 1 && (
        <div className={s.pageTabs} role="tablist" aria-label="Pages">
          {doc.pages.map((p) => (
            <button key={p.id} type="button" role="tab" aria-selected={p.id === page.id} className={s.pageTab} onClick={() => setPageId(p.id)}>
              {p.title || "Untitled page"}
            </button>
          ))}
        </div>
      )}
      <PageGrid
        page={page}
        datasets={datasets}
        editing={false}
        narrow={narrow}
        selected={null}
        onSelect={() => {}}
        onLayout={() => {}}
        onDuplicate={() => {}}
        onRemove={() => {}}
      />
    </div>
  );
}
