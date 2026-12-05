// Chart spec + dataset → Plotly figure. Pure code: the same spec and data always give the same chart.
import { dtypeOf, isDateDtype, isNumericDtype } from "../table";
import type { Agg, AxisFormat, ChartSpec, ChartType, Dataset } from "../types";
import { DIVERGING, PALETTE, SEQUENTIAL, type ChartTheme } from "./theme";

type Obj = Record<string, unknown>;
export interface Figure {
  data: Obj[];
  layout: Obj;
}
export type FigureResult = { figure: Figure; notes: string[] } | { error: string };

export const CHART_TYPES: { id: ChartType; label: string }[] = [
  { id: "line", label: "Line" },
  { id: "bar", label: "Bar" },
  { id: "scatter", label: "Scatter" },
  { id: "area", label: "Area (stacked)" },
  { id: "histogram", label: "Histogram" },
  { id: "box", label: "Box" },
  { id: "violin", label: "Violin" },
  { id: "heatmap", label: "Heatmap" },
  { id: "equity", label: "Equity curve + drawdown" },
  { id: "table", label: "Table" },
];

const MAX_FACETS = 12;
const MAX_HUES = PALETTE.length;

export function defaultSpec(dataset: string, ds?: Dataset): ChartSpec {
  const cols = ds?.columns ?? [];
  const nums = ds ? cols.filter((c) => isNumericDtype(dtypeOf(ds, c))) : [];
  const x = ds ? (cols.find((c) => isDateDtype(dtypeOf(ds, c))) ?? cols.find((c) => !nums.includes(c)) ?? "") : "";
  return {
    dataset,
    type: "line",
    x,
    y: nums.filter((c) => c !== x).slice(0, 1),
    z: "",
    color: "",
    facet: "",
    agg: "none",
    barMode: "group",
    trendline: false,
    returns: "simple",
    xTitle: "",
    yTitle: "",
    xFormat: "auto",
    yFormat: "auto",
    xLog: false,
    yLog: false,
    refLines: [],
    title: "",
    overrides: "",
  };
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const key = (v: unknown) => (v === null || v === undefined ? "(blank)" : typeof v === "object" ? JSON.stringify(v) : String(v));

function aggregate(values: unknown[], agg: Agg): number | null {
  if (agg === "count") return values.filter((v) => v !== null && v !== undefined).length;
  const nums = values.filter(isNum);
  if (!nums.length) return null;
  switch (agg) {
    case "sum":
      return nums.reduce((a, b) => a + b, 0);
    case "min":
      return Math.min(...nums);
    case "max":
      return Math.max(...nums);
    case "median": {
      const s = [...nums].sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }
    default:
      return nums.reduce((a, b) => a + b, 0) / nums.length;
  }
}

const tickFormat = (f: AxisFormat) => (f === "percent" ? ".1%" : f === "number2" ? ",.2f" : f === "integer" ? ",d" : "");
const hoverFormat = (f: AxisFormat) => (f === "percent" ? ".2%" : f === "number2" ? ",.4f" : f === "integer" ? ",d" : "");

/** Sort x values when they're numbers or dates (so lines run left to right); categories keep their first-seen order. */
function sortable(ds: Dataset, col: string, values: unknown[]): "num" | "text" | null {
  if (!col) return "num";
  const d = dtypeOf(ds, col);
  if (isNumericDtype(d)) return "num";
  if (isDateDtype(d)) return "text";
  return values.every((v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) ? "text" : null;
}

function leastSquares(xs: number[], ys: number[]): [number, number] | null {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
  }
  if (!sxx) return null;
  const slope = sxy / sxx;
  return [slope, my - slope * mx];
}

function deepMerge(target: Obj, patch: Obj): Obj {
  const out: Obj = { ...target };
  for (const [k, v] of Object.entries(patch)) {
    const cur = out[k];
    out[k] =
      v && typeof v === "object" && !Array.isArray(v) && cur && typeof cur === "object" && !Array.isArray(cur) ? deepMerge(cur as Obj, v as Obj) : v;
  }
  return out;
}

const withAlpha = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

interface Series {
  key: string; // stable identity for the colour (y column and colour group)
  name: string;
  x: unknown[];
  y: unknown[];
}

/** The chart title as Plotly draws it (used in PNG exports; on the page the title is HTML above the chart). */
export function titleLayout(text: string, theme: ChartTheme): Obj {
  return { text, x: 0, xanchor: "left", xref: "container", y: 1, yanchor: "top", yref: "container", pad: { t: 10, l: 10 }, font: { size: 15, color: theme.text } };
}

export function buildFigure(spec: ChartSpec, ds: Dataset | undefined, theme: ChartTheme): FigureResult {
  if (!ds) return { error: spec.dataset ? `There's no dataset called ${spec.dataset}. Run the code, or pick another dataset.` : "Pick a dataset." };
  const idx = new Map(ds.columns.map((c, i) => [c, i]));
  for (const [label, col] of [
    ["x", spec.x],
    ["colour", spec.color],
    ["facet", spec.facet],
    ["value", spec.z],
    ...spec.y.map((y) => ["y", y]),
  ] as [string, string][]) {
    if (col && !idx.has(col)) return { error: `The ${label} column ${col} isn't in ${spec.dataset} any more.` };
  }
  const type = spec.type;
  if (type === "table") return { error: "Tables are drawn without Plotly." };
  const ys = spec.y;
  const needsY = type !== "histogram" && type !== "heatmap";
  if (needsY && !ys.length) return { error: "Pick at least one y column." };
  if (type === "histogram" && !ys.length && !spec.x) return { error: "Pick a column to count." };
  if (type === "heatmap" && (!spec.x || !ys.length)) return { error: "A heatmap needs an x column and a y column." };
  if (type === "equity" && !spec.x) return { error: "Pick the date column as x." };

  const notes: string[] = [];
  const rows = ds.data;
  const col = (name: string) => (r: unknown[]) => (name ? r[idx.get(name)!] : undefined);
  const xOf = (r: unknown[], i: number) => (spec.x ? r[idx.get(spec.x)!] : i);

  // Facets: one small chart per value.
  let facetKeys: string[] = [""];
  if (spec.facet && type !== "equity") {
    facetKeys = [...new Set(rows.map((r) => key(col(spec.facet)(r))))];
    if (facetKeys.length > MAX_FACETS) {
      notes.push(`Showing the first ${MAX_FACETS} of ${facetKeys.length} facets.`);
      facetKeys = facetKeys.slice(0, MAX_FACETS);
    }
  } else if (spec.facet) notes.push("Facets aren't used with equity curves.");

  // Colours follow the series identity (y column + group), the same in every facet.
  const colourOf = new Map<string, string>();
  const colour = (k: string) => {
    if (!colourOf.has(k)) colourOf.set(k, colourOf.size < MAX_HUES ? PALETTE[colourOf.size] : theme.muted);
    return colourOf.get(k)!;
  };

  const groupsAll = spec.color ? [...new Set(rows.map((r) => key(col(spec.color)(r))))] : [""];
  const seriesNames = (y: string, g: string) => (spec.color ? (ys.length > 1 ? `${y} · ${g}` : g) : y);
  if (groupsAll.length * Math.max(ys.length, 1) > MAX_HUES) notes.push(`More than ${MAX_HUES} series: the extra ones are grey.`);

  const data: Obj[] = [];
  const layout: Obj = {};
  // Facets share axes: one x axis per column, one y axis per row (Plotly's "coupled" grid), so they compare directly.
  const facetCols = facetKeys.length > 1 ? Math.ceil(Math.sqrt(facetKeys.length)) : 1;
  const facetRows = Math.ceil(facetKeys.length / facetCols);
  const axisName = (fi: number, a: "x" | "y") => {
    const n = a === "x" ? fi % facetCols : Math.floor(fi / facetCols);
    return n === 0 ? a : `${a}${n + 1}`;
  };

  facetKeys.forEach((fk, fi) => {
    const fRows = spec.facet && type !== "equity" ? rows.filter((r) => key(col(spec.facet)(r)) === fk) : rows;
    const axes = { xaxis: axisName(fi, "x"), yaxis: axisName(fi, "y") };
    const showLegend = fi === 0;

    const seriesFor = (yCols: string[]): Series[] =>
      yCols.flatMap((y) =>
        groupsAll.map((g) => {
          const xs: unknown[] = [];
          const vs: unknown[] = [];
          fRows.forEach((r, i) => {
            if (spec.color && key(col(spec.color)(r)) !== g) return;
            xs.push(xOf(r, i));
            vs.push(y ? r[idx.get(y)!] : null);
          });
          return { key: `${y}|${g}`, name: seriesNames(y, g), x: xs, y: vs };
        }),
      );

    if (type === "line" || type === "bar" || type === "scatter" || type === "area") {
      seriesFor(ys).forEach((s, si) => {
        if (!s.x.length) return;
        let x = s.x;
        let y = s.y;
        if (spec.agg !== "none") {
          const groups = new Map<string, { x: unknown; v: unknown[] }>();
          x.forEach((xv, i) => {
            const k = key(xv);
            if (!groups.has(k)) groups.set(k, { x: xv, v: [] });
            groups.get(k)!.v.push(y[i]);
          });
          x = [...groups.values()].map((g) => g.x);
          y = [...groups.values()].map((g) => aggregate(g.v, spec.agg));
        }
        const sortKind = type === "line" || type === "area" ? sortable(ds, spec.x, x) : null;
        if (sortKind) {
          const order = x.map((_, i) => i).sort((a, b) => (sortKind === "num" ? Number(x[a]) - Number(x[b]) : String(x[a]).localeCompare(String(x[b]))));
          x = order.map((i) => x[i]);
          y = order.map((i) => y[i]);
        }
        const c = colour(s.key);
        const base = { name: s.name, x, y, legendgroup: s.key, showlegend: showLegend, ...axes };
        if (type === "bar") {
          data.push({ ...base, type: "bar", marker: { color: c, line: { color: theme.surface, width: 1 } } });
        } else if (type === "scatter") {
          const gl = x.length > 5000;
          data.push({ ...base, type: gl ? "scattergl" : "scatter", mode: "markers", marker: { color: c, size: 8, opacity: 0.85, line: { color: theme.surface, width: 1 } } });
          if (spec.trendline) {
            const pts = x.map((xv, i) => [xv, y[i]]).filter((p): p is [number, number] => isNum(p[0]) && isNum(p[1]));
            const fit = leastSquares(pts.map((p) => p[0]), pts.map((p) => p[1]));
            if (fit) {
              const xsN = pts.map((p) => p[0]);
              const lo = Math.min(...xsN);
              const hi = Math.max(...xsN);
              data.push({ ...axes, type: "scatter", mode: "lines", name: `${s.name} trend`, x: [lo, hi], y: [fit[1] + fit[0] * lo, fit[1] + fit[0] * hi], line: { color: c, width: 2, dash: "dash" }, showlegend: false, legendgroup: s.key, hoverinfo: "skip" });
            } else if (fi === 0 && si === 0) notes.push("A trendline needs numeric x and y.");
          }
        } else {
          const gl = x.length > 20000;
          data.push({
            ...base,
            type: gl ? "scattergl" : "scatter",
            mode: "lines",
            line: { color: c, width: 2 },
            ...(type === "area" ? { stackgroup: `stack${fi}`, fillcolor: withAlpha(c, 0.35) } : {}),
          });
        }
      });
      if (type === "bar") layout.barmode = spec.barMode;
    } else if (type === "histogram") {
      const cols = ys.length ? ys : [spec.x];
      const series = seriesFor(cols);
      series.forEach((s) => {
        const vals = cols === ys ? s.y : s.x;
        data.push({ ...axes, type: "histogram", name: s.name, x: vals, marker: { color: colour(s.key), line: { color: theme.surface, width: 1 } }, opacity: series.length > 1 ? 0.6 : 1, legendgroup: s.key, showlegend: showLegend });
      });
      layout.barmode = "overlay";
    } else if (type === "box" || type === "violin") {
      seriesFor(ys).forEach((s) => {
        const c = colour(s.key);
        const t: Obj = { ...axes, type, name: s.name, y: s.y, legendgroup: s.key, showlegend: showLegend, marker: { color: c }, line: { color: c } };
        if (spec.x) t.x = s.x;
        if (type === "box") t.boxmean = true;
        else Object.assign(t, { box: { visible: true }, meanline: { visible: true }, fillcolor: withAlpha(c, 0.3) });
        data.push(t);
      });
      if (spec.x || spec.color) layout[type === "box" ? "boxmode" : "violinmode"] = "group";
    } else if (type === "heatmap") {
      const yCol = ys[0];
      const cells = new Map<string, { x: unknown; y: unknown; v: unknown[] }>();
      fRows.forEach((r) => {
        const xv = r[idx.get(spec.x)!];
        const yv = r[idx.get(yCol)!];
        const k = `${key(xv)}\u0000${key(yv)}`;
        if (!cells.has(k)) cells.set(k, { x: xv, y: yv, v: [] });
        cells.get(k)!.v.push(spec.z ? r[idx.get(spec.z)!] : 1);
      });
      const agg: Agg = spec.z ? (spec.agg === "none" ? "mean" : spec.agg) : "count";
      const xs = [...new Set([...cells.values()].map((c) => key(c.x)))];
      const yv = [...new Set([...cells.values()].map((c) => key(c.y)))];
      const sortKeys = (arr: string[]) => (arr.every((v) => v !== "" && !Number.isNaN(Number(v))) ? arr.sort((a, b) => Number(a) - Number(b)) : arr.sort());
      sortKeys(xs);
      sortKeys(yv);
      const z = yv.map((yk) => xs.map((xk) => {
        const cell = cells.get(`${xk}\u0000${yk}`);
        return cell ? aggregate(cell.v, agg) : null;
      }));
      const flat = z.flat().filter(isNum);
      const diverging = flat.some((v) => v < 0) && flat.some((v) => v > 0);
      const zmax = diverging ? Math.max(...flat.map(Math.abs)) : undefined;
      data.push({
        ...axes,
        type: "heatmap",
        x: xs,
        y: yv,
        z,
        colorscale: diverging ? DIVERGING : SEQUENTIAL,
        ...(diverging ? { zmid: 0, zmin: -zmax!, zmax } : {}),
        xgap: 2,
        ygap: 2,
        showscale: fi === 0,
        colorbar: { outlinewidth: 0, tickfont: { color: theme.muted }, tickformat: tickFormat(spec.yFormat) || undefined },
        hovertemplate: `${spec.x}: %{x}<br>${yCol}: %{y}<br>${spec.z || "count"}: %{z}<extra></extra>`,
      });
    } else if (type === "equity") {
      seriesFor(ys).forEach((s) => {
        const order = s.x.map((_, i) => i).sort((a, b) => String(s.x[a]).localeCompare(String(s.x[b])));
        const x = order.map((i) => s.x[i]);
        let level = 1;
        let peak = 1;
        const eq: number[] = [];
        const dd: number[] = [];
        order.forEach((i) => {
          const r = isNum(s.y[i]) ? (s.y[i] as number) : 0;
          level = spec.returns === "log" ? level * Math.exp(r) : level * (1 + r);
          peak = Math.max(peak, level);
          eq.push(level);
          dd.push(level / peak - 1);
        });
        const c = colour(s.key);
        data.push({ type: "scatter", mode: "lines", name: s.name, x, y: eq, line: { color: c, width: 2 }, legendgroup: s.key, xaxis: "x", yaxis: "y" });
        data.push({ type: "scatter", mode: "lines", name: `${s.name} drawdown`, x, y: dd, line: { color: c, width: 1.5 }, fill: "tozeroy", fillcolor: withAlpha(c, 0.18), legendgroup: s.key, showlegend: false, xaxis: "x2", yaxis: "y2" });
      });
    }
  });

  // Axes: the theme, formats, titles, log scales, one set per facet.
  const axisBase = { gridcolor: theme.grid, zerolinecolor: theme.grid, linecolor: theme.grid, tickcolor: theme.grid, automargin: true, title: { font: { color: theme.muted, size: 12 } } };
  const xFmt = { type: spec.xLog ? "log" : undefined, tickformat: tickFormat(spec.xFormat) || undefined, hoverformat: hoverFormat(spec.xFormat) || undefined };
  const yFmt = { type: spec.yLog ? "log" : undefined, tickformat: tickFormat(spec.yFormat) || undefined, hoverformat: hoverFormat(spec.yFormat) || undefined };
  const xTitle = spec.xTitle || (type === "histogram" ? (ys.length === 1 ? ys[0] : spec.x) : spec.x);
  const yTitle = spec.yTitle || (type === "histogram" ? "count" : ys.length === 1 ? ys[0] : "");

  if (type === "equity") {
    Object.assign(layout, {
      xaxis: { ...axisBase, ...xFmt, anchor: "y", matches: "x2", showticklabels: false },
      yaxis: { ...axisBase, type: spec.yLog ? "log" : undefined, domain: [0.34, 1], title: { ...axisBase.title, text: spec.yTitle || "equity (start = 1)" } },
      xaxis2: { ...axisBase, ...xFmt, anchor: "y2", title: { ...axisBase.title, text: spec.xTitle || spec.x } },
      yaxis2: { ...axisBase, domain: [0, 0.26], nticks: 4, tickformat: ".0%", hoverformat: ".2%", title: { ...axisBase.title, text: "drawdown" } },
    });
  } else {
    const n = facetKeys.length;
    if (n > 1) layout.grid = { rows: facetRows, columns: facetCols, pattern: "coupled", ygap: 0.3, xgap: 0.08 };
    for (let c = 0; c < facetCols; c++) layout[`xaxis${c ? c + 1 : ""}`] = { ...axisBase, ...xFmt, title: { ...axisBase.title, text: xTitle } };
    for (let r = 0; r < facetRows; r++) layout[`yaxis${r ? r + 1 : ""}`] = { ...axisBase, ...yFmt, title: { ...axisBase.title, text: yTitle } };
    const annotations: Obj[] = [];
    facetKeys.forEach((fk, fi) => {
      if (n > 1) {
        annotations.push({ text: `${spec.facet} = ${fk}`, showarrow: false, xref: `${axisName(fi, "x")} domain`, yref: `${axisName(fi, "y")} domain`, x: 0.5, y: 1.04, xanchor: "center", yanchor: "bottom", font: { size: 11, color: theme.muted } });
      }
    });
    if (annotations.length) layout.annotations = annotations;
  }

  // Reference lines, on every facet.
  const shapes: Obj[] = [];
  const labels: Obj[] = (layout.annotations as Obj[] | undefined) ?? [];
  const facetCount = type === "equity" ? 1 : facetKeys.length;
  for (const rl of spec.refLines) {
    if (!isNum(rl.value)) continue;
    for (let fi = 0; fi < facetCount; fi++) {
      const xa = axisName(fi, "x");
      const ya = axisName(fi, "y");
      const line = { color: theme.muted, width: 1, dash: "dash" };
      if (rl.axis === "y") shapes.push({ type: "line", xref: `${xa} domain`, x0: 0, x1: 1, yref: ya, y0: rl.value, y1: rl.value, line });
      else shapes.push({ type: "line", yref: `${ya} domain`, y0: 0, y1: 1, xref: xa, x0: rl.value, x1: rl.value, line });
      if (rl.label && fi === 0) {
        labels.push(
          rl.axis === "y"
            ? { text: rl.label, showarrow: false, xref: `${xa} domain`, x: 1, xanchor: "right", yref: ya, y: rl.value, yanchor: "bottom", font: { size: 11, color: theme.muted } }
            : { text: rl.label, showarrow: false, yref: `${ya} domain`, y: 1, yanchor: "top", xref: xa, x: rl.value, xanchor: "left", font: { size: 11, color: theme.muted } },
        );
      }
    }
  }
  if (shapes.length) layout.shapes = shapes;
  if (labels.length) layout.annotations = labels;

  const legendItems = data.filter((d) => d.showlegend !== false).length;
  const faceted = type !== "equity" && facetKeys.length > 1;
  Object.assign(layout, {
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { family: theme.font, color: theme.text, size: 12 },
    colorway: PALETTE,
    // The legend sits in a row above the plot (on the right when there are facets); Plotly widens the top margin
    // when it wraps. The title is drawn above the chart by ChartView, so the two never overlap.
    margin: { l: 8, r: 12, t: (legendItems > 1 && !faceted ? 26 : 8) + (faceted ? 20 : 0), b: 8, autoexpand: true },
    showlegend: legendItems > 1 && type !== "heatmap",
    legend: faceted
      ? { orientation: "v", x: 1.02, xanchor: "left", y: 1, yanchor: "top", font: { color: theme.text, size: 11 }, bgcolor: "rgba(0,0,0,0)" }
      : { orientation: "h", x: 0, y: 1.0, yanchor: "bottom", font: { color: theme.text, size: 11 }, bgcolor: "rgba(0,0,0,0)" },
    hovermode: type === "line" || type === "area" || type === "equity" ? "x unified" : "closest",
    hoverlabel: { bgcolor: theme.surface, bordercolor: theme.grid, font: { color: theme.text, family: theme.font } },
    bargap: 0.2,
  });

  let figure: Figure = { data, layout };
  if (spec.overrides.trim()) {
    let patch: unknown;
    try {
      patch = JSON.parse(spec.overrides);
    } catch (e) {
      return { error: `The Advanced JSON isn't valid: ${e instanceof Error ? e.message : String(e)}` };
    }
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) return { error: 'The Advanced JSON must be an object like {"layout": {...}}.' };
    const p = patch as { layout?: Obj; data?: Obj[] };
    figure = {
      layout: p.layout && typeof p.layout === "object" ? deepMerge(figure.layout, p.layout) : figure.layout,
      data: Array.isArray(p.data) ? figure.data.map((t, i) => (p.data![i] && typeof p.data![i] === "object" ? deepMerge(t, p.data![i]) : t)) : figure.data,
    };
  }
  if (!figure.data.length) return { error: "No rows to draw with these settings." };
  return { figure, notes };
}
