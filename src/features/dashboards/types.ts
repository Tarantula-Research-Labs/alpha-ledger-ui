// Custom dashboards: one JSON document per saved version (see the design doc, section 5).
// The server stores it as it is; the code in it runs only in the browser (Pyodide in a Web Worker).

/** A pushed MLflow zip used as data, pinned to one version so reopening shows the same data. */
export interface SourceRef {
  name: string; // how the Python code refers to it: sources["name"]
  section: string; // e.g. "05_baseline_research"
  zip: string; // e.g. "mlflow_baselines.zip"
  version: number;
  mlflow_experiment: string; // the MLflow experiment inside the zip
}

export interface TileLayout {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ChartType = "line" | "bar" | "scatter" | "area" | "histogram" | "box" | "violin" | "heatmap" | "equity" | "table";
export type Agg = "none" | "sum" | "mean" | "median" | "count" | "min" | "max";
export type AxisFormat = "auto" | "percent" | "number2" | "integer";

export interface RefLine {
  axis: "x" | "y";
  value: number;
  label: string;
}

/** Everything a chart needs, so the same spec always draws the same chart (spec → figure is pure code). */
export interface ChartSpec {
  dataset: string;
  type: ChartType;
  x: string; // column ("" = row number)
  y: string[]; // one or many columns
  z: string; // heatmap value column
  color: string; // split into one series per value ("" = none)
  facet: string; // one small chart per value ("" = none)
  agg: Agg;
  barMode: "group" | "stack";
  trendline: boolean; // scatter: least-squares line per series
  returns: "simple" | "log"; // equity curve: what the y columns hold
  xTitle: string;
  yTitle: string;
  xFormat: AxisFormat;
  yFormat: AxisFormat;
  xLog: boolean;
  yLog: boolean;
  refLines: RefLine[];
  title: string;
  overrides: string; // raw Plotly JSON merged last: {"layout": {...}, "data": [{...}, ...]}
}

export interface ChartTile {
  id: string;
  kind: "chart";
  spec: ChartSpec;
  layout: TileLayout;
}

export interface TextTile {
  id: string;
  kind: "text";
  markdown: string;
  layout: TileLayout;
}

export type Tile = ChartTile | TextTile;

export interface Page {
  id: string;
  title: string;
  tiles: Tile[];
}

export interface DashboardDoc {
  schema: 1;
  sources: SourceRef[];
  prep_code: string;
  pages: Page[];
}

/** A saved version as the server returns it: the doc plus the fields the server sets. */
export interface StoredDoc extends DashboardDoc {
  id: string;
  section: string;
  title: string;
  version: number;
  updated_at: string;
}

/** One prepared DataFrame, as Python hands it over (pandas "split" layout: rows of values). */
export interface Dataset {
  columns: string[];
  dtypes: string[];
  data: unknown[][];
  rows: number; // rows in the DataFrame (data may be cut to the row limit)
  truncated: boolean;
}

export type Datasets = Record<string, Dataset>;

/** results.json of a saved version: the datasets its code produced, so reopening needs no Python. */
export interface ResultsFile {
  v: 1;
  fingerprint: string; // of the code + sources that produced them
  computed_at: string;
  datasets: Datasets;
}

export interface DashboardInfo {
  id: string;
  title: string;
  section: string;
  latest: number;
  created_at: string;
  updated_at: string;
}

export interface VersionInfo {
  version: number;
  title: string;
  saved_at: string;
  size_bytes: number;
  has_results: boolean;
}

export interface ZipInfo {
  section: string;
  file: string;
  latest: number;
  versions: { version: number; created_at: string; size_bytes: number | null; note: string }[];
}

export interface MlflowExperimentInfo {
  id: string;
  name: string;
  runs: number;
  tags: Record<string, string>;
}

export interface MlflowRunInfo {
  run_id: string;
  name: string;
  status: string;
  start_time: number | null;
  end_time: number | null;
  parent_run_id: string | null;
  params: Record<string, string>;
  metrics: Record<string, number | null>;
  tags: Record<string, string>;
  artifacts: { path: string; size_bytes: number }[];
}
