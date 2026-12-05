// The small Python module every dashboard script gets (the worker runs it in a fresh namespace before the script).
// The data was fetched by the page and handed in as JSON; artifacts and metric histories are fetched on request
// (the worker asks the page, which reads them through /api), so those helpers are awaited.

export const ROW_LIMIT = 200_000; // rows kept per dataset

export const HELPERS = String.raw`
import json as _json
import pandas as pd
import numpy as np
import _ledger

class Source:
    """One data source: sources["name"].runs and sources["name"].experiments are DataFrames."""
    def __init__(self, name, runs, experiments, raw):
        self.name, self.runs, self.experiments, self._raw = name, runs, experiments, raw
    def __repr__(self):
        return f"<source {self.name!r}: {len(self.runs)} runs>"

def _to_number(col):
    try:
        return pd.to_numeric(col)
    except (ValueError, TypeError):
        return col

_BASE = ["run_id", "run_name", "experiment", "stage", "status", "start_time", "end_time", "parent_run_id"]

def _runs_frame(runs, experiment):
    rows = []
    for r in runs:
        tags = r.get("tags") or {}
        row = {"run_id": r["run_id"], "run_name": r.get("name"), "experiment": experiment, "stage": tags.get("stage"),
               "status": r.get("status"), "start_time": r.get("start_time"), "end_time": r.get("end_time"),
               "parent_run_id": r.get("parent_run_id")}
        for k, v in (r.get("params") or {}).items():
            row["params." + k] = v
        for k, v in (r.get("metrics") or {}).items():
            row["metrics." + k] = v
        for k, v in tags.items():
            row["tags." + k] = v
        rows.append(row)
    df = pd.DataFrame(rows) if rows else pd.DataFrame(columns=_BASE)
    for c in ("start_time", "end_time"):
        df[c] = pd.to_datetime(df[c], unit="ms", errors="coerce")
    for c in df.columns:
        if c.startswith("params."):
            df[c] = _to_number(df[c])
    return df

def _frame(data):
    """A run artifact (JSON) as a DataFrame: MLflow log_table ({"columns", "data"}), records, or columns of lists."""
    if isinstance(data, dict) and isinstance(data.get("columns"), list) and isinstance(data.get("data"), list):
        return pd.DataFrame(data["data"], columns=data["columns"])
    if isinstance(data, list):
        if not data or all(isinstance(x, dict) for x in data):
            return pd.DataFrame(data)
        return pd.DataFrame({"value": data})
    if isinstance(data, dict):
        if data and all(isinstance(v, list) for v in data.values()):
            try:
                return pd.DataFrame(data)
            except ValueError:
                pass
        return pd.json_normalize(data)
    return pd.DataFrame({"value": [data]})

def _source(source):
    name = source.name if isinstance(source, Source) else str(source)
    if name not in sources:
        raise KeyError(f"There's no source called {name!r}. Sources: {', '.join(sources) or 'none'}")
    return sources[name]

async def _ask(kind, **args):
    return _json.loads(await _ledger.request(kind, _json.dumps(args)))

async def load_artifact(source, run_id, path):
    """One JSON artifact of a run (e.g. "fold_metrics.json") as a DataFrame."""
    src = _source(source)
    return _frame(await _ask("artifact", source=src.name, run_id=str(run_id), path=str(path)))

async def load_artifacts(source, path, run_ids=None):
    """The same artifact from every run that has it (or only run_ids), stacked, with run_id and run_name columns."""
    src = _source(source)
    wanted = None if run_ids is None else {str(r) for r in run_ids}
    parts = []
    for r in src._raw:
        if wanted is not None and r["run_id"] not in wanted:
            continue
        if not any(a["path"] == path for a in r.get("artifacts") or []):
            continue
        df = _frame(await _ask("artifact", source=src.name, run_id=r["run_id"], path=str(path)))
        df.insert(0, "run_name", r.get("name"))
        df.insert(0, "run_id", r["run_id"])
        parts.append(df)
    return pd.concat(parts, ignore_index=True) if parts else pd.DataFrame(columns=["run_id", "run_name"])

async def metric_history(source, run_id, metric):
    """Every logged value of one metric of a run: step, timestamp, value."""
    src = _source(source)
    rows = await _ask("history", source=src.name, run_id=str(run_id), metric=str(metric))
    df = pd.DataFrame(rows, columns=["step", "timestamp", "value"])
    df["timestamp"] = pd.to_datetime(df["timestamp"], unit="ms", errors="coerce")
    return df

_results = {}

def result(datasets):
    """Declare the datasets the charts can use: result({"name": df, ...})."""
    if not isinstance(datasets, dict):
        raise TypeError("result() takes a dict, e.g. result({'runs': df})")
    for k, v in datasets.items():
        if isinstance(v, pd.Series):
            v = v.to_frame()
        if not isinstance(v, pd.DataFrame):
            raise TypeError(f"result(): {k!r} is a {type(v).__name__}, not a DataFrame")
        _results[str(k)] = v

def _unique(cols):
    seen, out = {}, []
    for c in cols:
        c = ".".join(map(str, c)) if isinstance(c, tuple) else str(c)
        n = seen.get(c, 0)
        seen[c] = n + 1
        out.append(c if n == 0 else f"{c}_{n}")
    return out

def _export(limit):
    out = {}
    for name, df in _results.items():
        d = df
        # A meaningful index (dates, names, group keys) becomes columns; plain row numbers (e.g. after concat) are dropped.
        idx = d.index
        plain = idx.nlevels == 1 and idx.name is None and pd.api.types.is_integer_dtype(idx.dtype)
        if not isinstance(idx, pd.RangeIndex):
            try:
                d = d.reset_index(drop=plain)
            except ValueError:
                d = d.reset_index(drop=True)
        d = d.copy()
        d.columns = _unique(d.columns)
        truncated = len(d) > limit
        if truncated:
            d = d.head(limit)
        j = _json.loads(d.to_json(orient="split", date_format="iso", index=False, default_handler=str))
        out[name] = {"columns": list(d.columns), "dtypes": [str(t) for t in d.dtypes], "data": j["data"],
                     "rows": int(len(df)), "truncated": bool(truncated)}
    return _json.dumps(out)

sources = {}
for _name, _s in _json.loads(__sources_json).items():
    sources[_name] = Source(_name, _runs_frame(_s["runs"], _s["mlflow_experiment"]), pd.DataFrame(_s["experiments"]), _s["runs"])
del _name, _s
`;

export function starterCode(sourceName: string): string {
  const src = sourceName || "baselines";
  return `# sources["${src}"].runs: one row per run (run_id, run_name, stage, params.*, metrics.*, tags.*)
# await load_artifact("${src}", run_id, "fold_metrics.json")   one run's JSON artifact as a DataFrame
# await load_artifacts("${src}", "fold_metrics.json")          that artifact from every run, stacked
# await metric_history("${src}", run_id, "loss")               step, timestamp, value
# pandas is pd, numpy is np. Finish with result({...}): the DataFrames your charts can use.

runs = sources["${src}"].runs
result({"runs": runs})
`;
}
