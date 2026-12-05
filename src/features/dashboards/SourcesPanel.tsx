"use client";

// Data sources of a dashboard: pushed MLflow zips from any section, each pinned to a version and one MLflow experiment.
import { useEffect, useState } from "react";
import { ApiError } from "@/core/api";
import { Button } from "@/core/ui";
import { listMlflowExperiments, listZips } from "./api";
import type { MlflowExperimentInfo, SourceRef, ZipInfo } from "./types";
import s from "./dashboards.module.css";

export const SOURCE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;

const sectionLabel = (folder: string) => folder.replace(/^(\d\d)_/, "$1 ").replace(/_/g, " ");
const zipKey = (z: { section: string; zip?: string; file?: string }) => `${z.section}/${z.zip ?? z.file}`;

function defaultName(zip: string, taken: string[]): string {
  const base = zip.replace(/\.zip$/i, "").replace(/^mlflow_?/i, "").replace(/[^A-Za-z0-9_]/g, "_").replace(/^(\d)/, "_$1") || "source";
  let name = base;
  for (let i = 2; taken.includes(name); i++) name = `${base}${i}`;
  return name;
}

/** Newer pushed versions than the pinned one, per source name (for the "newer data" banner). */
export function newerVersions(sources: SourceRef[], zips: ZipInfo[]): { name: string; pinned: number; latest: number }[] {
  return sources.flatMap((src) => {
    const z = zips.find((x) => zipKey(x) === zipKey(src));
    return z && z.latest > src.version ? [{ name: src.name, pinned: src.version, latest: z.latest }] : [];
  });
}

export function useZips(experiment: string) {
  const [zips, setZips] = useState<ZipInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    listZips(experiment)
      .then((z) => live && setZips(z))
      .catch((e) => live && setError(e instanceof ApiError ? e.message : "Couldn't list the MLflow zips."));
    return () => {
      live = false;
    };
  }, [experiment]);
  return { zips, error };
}

function SourceRow({
  experiment,
  source,
  zips,
  nameError,
  readOnly,
  onChange,
  onRemove,
}: {
  experiment: string;
  source: SourceRef;
  zips: ZipInfo[];
  nameError: string | null;
  readOnly: boolean;
  onChange: (s: SourceRef) => void;
  onRemove: () => void;
}) {
  const [exps, setExps] = useState<MlflowExperimentInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const zip = zips.find((z) => zipKey(z) === zipKey(source));

  useEffect(() => {
    let live = true;
    setExps(null);
    setError(null);
    listMlflowExperiments(experiment, source)
      .then((list) => {
        if (!live) return;
        setExps(list);
        // A new or changed zip: pick its first MLflow experiment that has runs (MLflow's empty "Default" comes first).
        if (!readOnly && list.length && !list.some((x) => x.name === source.mlflow_experiment)) {
          onChange({ ...source, mlflow_experiment: (list.find((x) => x.runs > 0) ?? list[0]).name });
        }
      })
      .catch((e) => live && setError(e instanceof ApiError ? e.message : "Couldn't read this zip."));
    return () => {
      live = false;
    };
    // Re-read only when the zip or version changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [experiment, source.section, source.zip, source.version]);

  const id = `src-${source.name}`;
  return (
    <div className={s.sourceRow}>
      <div className={s.sourceGrid}>
        <label className={s.fieldLabel} htmlFor={`${id}-name`}>
          Name in code
        </label>
        <input
          id={`${id}-name`}
          className={s.input}
          value={source.name}
          disabled={readOnly}
          spellCheck={false}
          onChange={(e) => onChange({ ...source, name: e.target.value })}
        />
        <label className={s.fieldLabel} htmlFor={`${id}-zip`}>
          MLflow zip
        </label>
        <select
          id={`${id}-zip`}
          className={s.input}
          value={zipKey(source)}
          disabled={readOnly}
          onChange={(e) => {
            const z = zips.find((x) => zipKey(x) === e.target.value);
            if (z) onChange({ ...source, section: z.section, zip: z.file, version: z.latest, mlflow_experiment: "" });
          }}
        >
          {!zip && <option value={zipKey(source)}>{`${sectionLabel(source.section)} · ${source.zip} (not found)`}</option>}
          {zips.map((z) => (
            <option key={zipKey(z)} value={zipKey(z)}>
              {`${sectionLabel(z.section)} · ${z.file}`}
            </option>
          ))}
        </select>
        <label className={s.fieldLabel} htmlFor={`${id}-ver`}>
          Version
        </label>
        <select
          id={`${id}-ver`}
          className={s.input}
          value={source.version}
          disabled={readOnly}
          onChange={(e) => onChange({ ...source, version: Number(e.target.value), mlflow_experiment: source.mlflow_experiment })}
        >
          {(zip?.versions ?? [{ version: source.version, created_at: "", size_bytes: null, note: "" }]).map((v) => (
            <option key={v.version} value={v.version}>
              {`v${v.version}${v.version === zip?.latest ? " (latest)" : ""}${v.created_at ? ` · ${v.created_at.slice(0, 10)}` : ""}`}
            </option>
          ))}
        </select>
        <label className={s.fieldLabel} htmlFor={`${id}-exp`}>
          MLflow experiment
        </label>
        <select
          id={`${id}-exp`}
          className={s.input}
          value={source.mlflow_experiment}
          disabled={readOnly || !exps}
          onChange={(e) => onChange({ ...source, mlflow_experiment: e.target.value })}
        >
          {!exps && <option value={source.mlflow_experiment}>{source.mlflow_experiment || "Loading…"}</option>}
          {exps?.map((x) => (
            <option key={x.id} value={x.name}>
              {`${x.name} (${x.runs} runs)`}
            </option>
          ))}
        </select>
      </div>
      {(nameError || error) && <p className={s.errorText}>{nameError ?? error}</p>}
      {!readOnly && (
        <div className={s.rowActions}>
          <Button variant="quiet" onClick={onRemove}>
            Remove
          </Button>
        </div>
      )}
    </div>
  );
}

export function sourceErrors(sources: SourceRef[]): Record<string, string> {
  const out: Record<string, string> = {};
  sources.forEach((src, i) => {
    if (!SOURCE_NAME.test(src.name)) out[i] = "Use letters, digits and _ (not starting with a digit).";
    else if (sources.findIndex((o) => o.name === src.name) !== i) out[i] = "Another source has this name.";
    else if (!src.mlflow_experiment) out[i] = "Pick an MLflow experiment.";
  });
  return out;
}

export function SourcesPanel({
  experiment,
  sources,
  zips,
  zipsError,
  readOnly = false,
  onChange,
}: {
  experiment: string;
  sources: SourceRef[];
  zips: ZipInfo[] | null;
  zipsError: string | null;
  readOnly?: boolean;
  onChange: (next: SourceRef[]) => void;
}) {
  const errors = sourceErrors(sources);

  function add() {
    const z = zips?.[0];
    if (!z) return;
    onChange([
      ...sources,
      { name: defaultName(z.file, sources.map((x) => x.name)), section: z.section, zip: z.file, version: z.latest, mlflow_experiment: "" },
    ]);
  }

  return (
    <div className={s.stack}>
      <p className={s.help}>
        Pushed MLflow zips from any section. Each is pinned to the version you pick, so the dashboard shows the same data every time
        it opens.
      </p>
      {zipsError && <p className={s.errorText}>{zipsError}</p>}
      {zips && zips.length === 0 && <p className={s.help}>No MLflow zip has been pushed in this experiment yet.</p>}
      {zips &&
        sources.map((src, i) => (
          <SourceRow
            key={i}
            experiment={experiment}
            source={src}
            zips={zips}
            nameError={errors[i] ?? null}
            readOnly={readOnly}
            onChange={(next) => onChange(sources.map((o, j) => (j === i ? next : o)))}
            onRemove={() => onChange(sources.filter((_, j) => j !== i))}
          />
        ))}
      {!zips && !zipsError && <p className={s.help}>Loading the MLflow zips…</p>}
      {!readOnly && zips && zips.length > 0 && (
        <div>
          <Button onClick={add}>+ Add source</Button>
        </div>
      )}
    </div>
  );
}
