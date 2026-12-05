"use client";

// Runs a dashboard's prep code: the page fetches each source's runs through /api, hands them to the Python worker,
// answers the worker's requests for artifacts and metric histories, and collects the datasets it returns.
// The worker stays alive between runs (Python stays loaded); Stop or the time limit ends it.
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/core/api";
import { getArtifact, getMetricHistory, listMlflowExperiments, listRuns } from "../api";
import type { Datasets, SourceRef } from "../types";
import pyodidePackage from "pyodide/package.json";
import { HELPERS, ROW_LIMIT } from "./helpers";
import type { FromWorker, SourcePayload, ToWorker } from "./protocol";

export const TIME_LIMIT_MS = 60_000;
// Pyodide loads from the CDN at exactly the version of the pinned npm package (package.json).
export const PYODIDE_URL = `https://cdn.jsdelivr.net/pyodide/v${pyodidePackage.version}/full/`;
const WORKER_URL = "/dashboards/python-worker.js";

export type RunState = "idle" | "loading" | "running" | "done" | "error";

export interface PythonRunState {
  state: RunState;
  status: string; // what's happening now, e.g. "Loading Python…"
  stdout: string;
  error: string | null; // last line of the Python error, or why the run couldn't start
  traceback: string | null;
  datasets: Datasets | null;
  seconds: number | null; // how long the code itself ran
}

const IDLE: PythonRunState = { state: "idle", status: "", stdout: "", error: null, traceback: null, datasets: null, seconds: null };

const message = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));

export function usePython(experiment: string) {
  const [run, setRun] = useState<PythonRunState>(IDLE);
  const worker = useRef<Worker | null>(null);
  const settle = useRef<((d: Datasets | null) => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runId = useRef(0);

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const kill = useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
    clearTimer();
  }, []);

  useEffect(() => kill, [kill]);

  const stop = useCallback(
    (why = "Stopped.") => {
      kill();
      setRun((r) => ({ ...r, state: "error", status: "", error: why, traceback: null }));
      settle.current?.(null);
      settle.current = null;
    },
    [kill],
  );

  const execute = useCallback(
    async (code: string, sources: SourceRef[]): Promise<Datasets | null> => {
      if (settle.current) return null; // one run at a time
      const id = ++runId.current;
      setRun({ ...IDLE, state: "loading", status: "Loading data…" });

      let payload: Record<string, SourcePayload>;
      try {
        const loaded = await Promise.all(
          sources.map(async (s) => {
            const [runs, experiments] = await Promise.all([listRuns(experiment, s), listMlflowExperiments(experiment, s)]);
            return [s.name, { mlflow_experiment: s.mlflow_experiment, runs, experiments }] as const;
          }),
        );
        payload = Object.fromEntries(loaded);
      } catch (e) {
        setRun({ ...IDLE, state: "error", error: `Couldn't load the data: ${message(e)}` });
        return null;
      }

      return new Promise<Datasets | null>((resolve) => {
        settle.current = resolve;
        const started = { at: 0 };
        if (!worker.current) worker.current = new Worker(WORKER_URL, { type: "module" });
        const w = worker.current;

        const reply = (m: ToWorker) => w.postMessage(m);
        const finish = (next: Partial<PythonRunState>, datasets: Datasets | null) => {
          clearTimer();
          w.onmessage = null;
          setRun((r) => ({ ...r, status: "", ...next }));
          settle.current = null;
          resolve(datasets);
        };

        w.onerror = () => {
          kill();
          finish({ state: "error", error: "Python couldn't start. Check your connection (it loads from cdn.jsdelivr.net) and run again." }, null);
        };
        w.onmessage = async (e: MessageEvent<FromWorker>) => {
          const m = e.data;
          if (m.type === "status") {
            if (m.text === "Running…" && !started.at) {
              started.at = performance.now();
              timer.current = setTimeout(() => stop(`Stopped: the code ran for more than ${TIME_LIMIT_MS / 1000} seconds.`), TIME_LIMIT_MS);
            }
            setRun((r) => ({ ...r, state: m.text === "Running…" ? "running" : "loading", status: m.text }));
          } else if (m.type === "stdout") {
            setRun((r) => ({ ...r, stdout: (r.stdout + m.text + "\n").slice(-20_000) }));
          } else if (m.type === "request") {
            try {
              const args = JSON.parse(m.args) as { source: string; run_id: string; path?: string; metric?: string };
              const src = sources.find((s) => s.name === args.source);
              if (!src) throw new Error(`There's no source called ${args.source}.`);
              const data =
                m.kind === "artifact"
                  ? await getArtifact(experiment, src, args.run_id, args.path ?? "")
                  : await getMetricHistory(experiment, src, args.run_id, args.metric ?? "");
              reply({ type: "reply", reqId: m.reqId, ok: true, text: JSON.stringify(data) });
            } catch (err) {
              reply({ type: "reply", reqId: m.reqId, ok: false, text: message(err) });
            }
          } else if (m.id !== id) {
            return; // an old run's answer
          } else if (m.type === "done") {
            const seconds = started.at ? (performance.now() - started.at) / 1000 : null;
            finish({ state: "done", datasets: m.datasets, seconds }, m.datasets);
          } else {
            finish({ state: "error", error: m.error, traceback: m.traceback }, null);
          }
        };
        reply({ type: "run", id, indexURL: PYODIDE_URL, helpers: HELPERS, code, sources: payload, rowLimit: ROW_LIMIT });
      });
    },
    [experiment, kill, stop],
  );

  return { ...run, running: run.state === "loading" || run.state === "running", execute, stop };
}
