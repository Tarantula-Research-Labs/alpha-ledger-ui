"use client";

// Settings of one chart: dataset, type, columns, grouping, aggregation, axes, reference lines, title,
// and an Advanced box for raw Plotly JSON. Only the settings that apply to the chosen type are shown.
import { useId } from "react";
import { Button } from "@/core/ui";
import { dtypeOf } from "../table";
import type { Agg, AxisFormat, ChartSpec, ChartType, Datasets, RefLine } from "../types";
import s from "../dashboards.module.css";
import { CHART_TYPES, defaultSpec } from "./figure";

const AGGS: { id: Agg; label: string }[] = [
  { id: "none", label: "None (every row)" },
  { id: "mean", label: "Mean" },
  { id: "median", label: "Median" },
  { id: "sum", label: "Sum" },
  { id: "count", label: "Count" },
  { id: "min", label: "Min" },
  { id: "max", label: "Max" },
];
const FORMATS: { id: AxisFormat; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "percent", label: "Percent (0.05 → 5%)" },
  { id: "number2", label: "2 decimals" },
  { id: "integer", label: "Whole number" },
];

export function ChartBuilder({ spec, datasets, onChange }: { spec: ChartSpec; datasets: Datasets | null; onChange: (s: ChartSpec) => void }) {
  const id = useId();
  const names = Object.keys(datasets ?? {});
  const ds = datasets?.[spec.dataset];
  const cols = ds?.columns ?? [...new Set([spec.x, spec.color, spec.facet, spec.z, ...spec.y].filter(Boolean))];
  const set = <K extends keyof ChartSpec>(k: K, v: ChartSpec[K]) => onChange({ ...spec, [k]: v });
  const t = spec.type;
  const showAgg = t === "line" || t === "bar" || t === "scatter" || t === "area" || t === "heatmap";
  const showColor = t !== "heatmap";
  const showFacet = t !== "equity" && t !== "table";
  const label = (c: string) => (ds ? `${c} · ${dtypeOf(ds, c)}` : c);

  const columnSelect = (key: "x" | "color" | "facet" | "z", text: string, noneLabel: string) => (
    <>
      <label className={s.fieldLabel} htmlFor={`${id}-${key}`}>
        {text}
      </label>
      <select id={`${id}-${key}`} className={s.input} value={spec[key]} onChange={(e) => set(key, e.target.value)}>
        <option value="">{noneLabel}</option>
        {cols.map((c) => (
          <option key={c} value={c}>
            {label(c)}
          </option>
        ))}
      </select>
    </>
  );

  const updateRef = (i: number, patch: Partial<RefLine>) => set("refLines", spec.refLines.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div className={s.stack}>
      <div className={s.sourceGrid}>
        <label className={s.fieldLabel} htmlFor={`${id}-ds`}>
          Dataset
        </label>
        <select
          id={`${id}-ds`}
          className={s.input}
          value={spec.dataset}
          onChange={(e) => {
            const next = e.target.value;
            // A different dataset has different columns: start from its defaults, keep the look.
            const d = defaultSpec(next, datasets?.[next]);
            onChange({ ...spec, dataset: next, x: d.x, y: d.y, z: "", color: "", facet: "" });
          }}
        >
          {!names.includes(spec.dataset) && <option value={spec.dataset}>{spec.dataset || "(none)"}</option>}
          {names.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>

        <label className={s.fieldLabel} htmlFor={`${id}-type`}>
          Chart type
        </label>
        <select id={`${id}-type`} className={s.input} value={t} onChange={(e) => set("type", e.target.value as ChartType)}>
          {CHART_TYPES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>

        {columnSelect("x", t === "equity" ? "Date (x)" : t === "histogram" ? "Values (x)" : "X", t === "histogram" ? "(use the y columns)" : "(row number)")}
      </div>

      <fieldset className={s.fieldset}>
        <legend className={s.fieldLabel}>{t === "equity" ? "Return columns" : t === "heatmap" ? "Y (rows)" : t === "table" ? "Columns" : "Y"}</legend>
        <div className={s.checkList}>
          {cols.map((c) => (
            <label key={c} className={s.check}>
              <input
                type={t === "heatmap" ? "radio" : "checkbox"}
                name={`${id}-y`}
                checked={spec.y.includes(c)}
                onChange={(e) => set("y", t === "heatmap" ? [c] : e.target.checked ? [...spec.y, c] : spec.y.filter((y) => y !== c))}
              />
              {label(c)}
            </label>
          ))}
          {!cols.length && <span className={s.help}>Run the code to list the columns.</span>}
        </div>
      </fieldset>

      <div className={s.sourceGrid}>
        {t === "heatmap" && columnSelect("z", "Value", "(count rows)")}
        {showColor && columnSelect("color", "Colour by", "(none)")}
        {showFacet && columnSelect("facet", "Small charts by", "(none)")}
        {showAgg && (
          <>
            <label className={s.fieldLabel} htmlFor={`${id}-agg`}>
              Aggregate y by x
            </label>
            <select id={`${id}-agg`} className={s.input} value={spec.agg} onChange={(e) => set("agg", e.target.value as Agg)}>
              {AGGS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </>
        )}
        {t === "bar" && (
          <>
            <label className={s.fieldLabel} htmlFor={`${id}-bm`}>
              Bars
            </label>
            <select id={`${id}-bm`} className={s.input} value={spec.barMode} onChange={(e) => set("barMode", e.target.value as ChartSpec["barMode"])}>
              <option value="group">Side by side</option>
              <option value="stack">Stacked</option>
            </select>
          </>
        )}
        {t === "equity" && (
          <>
            <label className={s.fieldLabel} htmlFor={`${id}-ret`}>
              Returns are
            </label>
            <select id={`${id}-ret`} className={s.input} value={spec.returns} onChange={(e) => set("returns", e.target.value as ChartSpec["returns"])}>
              <option value="simple">Simple (0.01 = 1%)</option>
              <option value="log">Log returns</option>
            </select>
          </>
        )}
        <label className={s.fieldLabel} htmlFor={`${id}-title`}>
          Title
        </label>
        <input id={`${id}-title`} className={s.input} value={spec.title} onChange={(e) => set("title", e.target.value)} />
      </div>
      {t === "scatter" && (
        <label className={s.check}>
          <input type="checkbox" checked={spec.trendline} onChange={(e) => set("trendline", e.target.checked)} />
          Trendline (least squares, per series)
        </label>
      )}

      {t !== "table" && (
        <details className={s.details}>
          <summary>Axes</summary>
          <div className={s.sourceGrid}>
            <label className={s.fieldLabel} htmlFor={`${id}-xt`}>
              X title
            </label>
            <input id={`${id}-xt`} className={s.input} value={spec.xTitle} placeholder={spec.x} onChange={(e) => set("xTitle", e.target.value)} />
            <label className={s.fieldLabel} htmlFor={`${id}-yt`}>
              Y title
            </label>
            <input id={`${id}-yt`} className={s.input} value={spec.yTitle} placeholder={spec.y.length === 1 ? spec.y[0] : ""} onChange={(e) => set("yTitle", e.target.value)} />
            <label className={s.fieldLabel} htmlFor={`${id}-xf`}>
              X format
            </label>
            <select id={`${id}-xf`} className={s.input} value={spec.xFormat} onChange={(e) => set("xFormat", e.target.value as AxisFormat)}>
              {FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
            <label className={s.fieldLabel} htmlFor={`${id}-yf`}>
              Y format
            </label>
            <select id={`${id}-yf`} className={s.input} value={spec.yFormat} onChange={(e) => set("yFormat", e.target.value as AxisFormat)}>
              {FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <div className={s.toolbar}>
            <label className={s.check}>
              <input type="checkbox" checked={spec.xLog} onChange={(e) => set("xLog", e.target.checked)} /> Log x
            </label>
            <label className={s.check}>
              <input type="checkbox" checked={spec.yLog} onChange={(e) => set("yLog", e.target.checked)} /> Log y
            </label>
          </div>
        </details>
      )}

      {t !== "table" && (
        <details className={s.details}>
          <summary>Reference lines</summary>
          <div className={s.stack}>
            {spec.refLines.map((r, i) => (
              <div key={i} className={s.refRow}>
                <select aria-label="Axis" className={s.input} value={r.axis} onChange={(e) => updateRef(i, { axis: e.target.value as RefLine["axis"] })}>
                  <option value="y">y =</option>
                  <option value="x">x =</option>
                </select>
                <input
                  aria-label="Value"
                  className={s.input}
                  type="number"
                  step="any"
                  value={Number.isFinite(r.value) ? r.value : ""}
                  onChange={(e) => updateRef(i, { value: e.target.value === "" ? NaN : Number(e.target.value) })}
                />
                <input aria-label="Label" className={s.input} placeholder="Label" value={r.label} onChange={(e) => updateRef(i, { label: e.target.value })} />
                <Button variant="quiet" aria-label="Remove line" onClick={() => set("refLines", spec.refLines.filter((_, j) => j !== i))}>
                  ×
                </Button>
              </div>
            ))}
            <div>
              <Button onClick={() => set("refLines", [...spec.refLines, { axis: "y", value: 0, label: "" }])}>+ Add line</Button>
            </div>
          </div>
        </details>
      )}

      {t !== "table" && (
        <details className={s.details}>
          <summary>Advanced (Plotly JSON)</summary>
          <p className={s.help}>
            Merged into the figure last, e.g. {'{"layout": {"yaxis": {"range": [0, 1]}}, "data": [{"line": {"dash": "dot"}}]}'}.
          </p>
          <textarea className={s.input} rows={6} spellCheck={false} value={spec.overrides} onChange={(e) => set("overrides", e.target.value)} aria-label="Plotly JSON overrides" />
        </details>
      )}
    </div>
  );
}
