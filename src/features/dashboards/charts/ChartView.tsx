"use client";

// One chart from its spec and the datasets, with PNG and CSV export. Tables are drawn as HTML.
import { useMemo, useRef } from "react";
import { DataTable } from "../DatasetPreview";
import { download, safeName, toCSV } from "../table";
import type { ChartSpec, Dataset, Datasets } from "../types";
import s from "../dashboards.module.css";
import { buildFigure, titleLayout } from "./figure";
import { PlotlyChart, type PlotlyHandle } from "./PlotlyChart";
import { useChartTheme } from "./theme";

const TABLE_ROWS = 500;

function tableColumns(spec: ChartSpec, ds: Dataset): string[] {
  const picked = [spec.x, spec.color, ...spec.y].filter((c, i, a) => c && a.indexOf(c) === i && ds.columns.includes(c));
  return picked.length ? picked : ds.columns;
}

export function ChartView({ spec, datasets, exportName }: { spec: ChartSpec; datasets: Datasets | null; exportName?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const plot = useRef<PlotlyHandle>(null);
  const theme = useChartTheme(box);
  const ds = datasets?.[spec.dataset];
  const result = useMemo(() => (spec.type === "table" ? null : buildFigure(spec, ds, theme)), [spec, ds, theme]);
  const name = safeName(exportName || spec.title || spec.dataset);

  async function png() {
    const url = await plot.current?.toPng(theme.surface, spec.title ? titleLayout(spec.title, theme) : undefined);
    if (!url) return;
    const blob = await (await fetch(url)).blob();
    download(`${name}.png`, blob);
  }

  function csv() {
    if (ds) download(`${safeName(spec.dataset)}.csv`, new Blob([toCSV(ds)], { type: "text/csv" }));
  }

  let body: React.ReactNode;
  if (!datasets) body = <p className={s.chartMessage}>Run the code to see this chart.</p>;
  else if (spec.type === "table") {
    if (!ds) body = <p className={s.chartMessage}>There&apos;s no dataset called {spec.dataset}.</p>;
    else {
      const cols = tableColumns(spec, ds);
      const at = cols.map((c) => ds.columns.indexOf(c));
      body = (
        <div className={s.tableTile}>
          {spec.title && <div className={s.tableTitle}>{spec.title}</div>}
          <DataTable columns={cols} rows={ds.data.slice(0, TABLE_ROWS).map((r) => at.map((i) => r[i]))} />
          {ds.data.length > TABLE_ROWS && <p className={s.help}>First {TABLE_ROWS} of {ds.data.length} rows.</p>}
        </div>
      );
    }
  } else if (result && "error" in result) body = <p className={s.chartMessage}>{result.error}</p>;
  else if (result) {
    body = (
      <>
        {spec.title && <div className={s.chartTitle}>{spec.title}</div>}
        <div className={s.plotArea}>
          <PlotlyChart ref={plot} figure={result.figure} />
        </div>
        {result.notes.length > 0 && <p className={s.chartNote}>{result.notes.join(" ")}</p>}
      </>
    );
  }

  const canPng = !!result && "figure" in result;
  return (
    <div ref={box} className={s.chartBox}>
      <div className={s.chartTools}>
        {canPng && (
          <button type="button" className={s.toolButton} onClick={() => void png()} title="Download this chart as a PNG image">
            PNG
          </button>
        )}
        {ds && (
          <button type="button" className={s.toolButton} onClick={csv} title={`Download the ${spec.dataset} dataset as CSV`}>
            CSV
          </button>
        )}
      </div>
      <div className={s.chartBody}>{body}</div>
    </div>
  );
}
