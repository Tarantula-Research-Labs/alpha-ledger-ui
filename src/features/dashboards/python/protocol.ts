// Messages between the page and the Python worker (public/dashboards/python-worker.js).
import type { Datasets } from "../types";

export interface SourcePayload {
  mlflow_experiment: string;
  runs: unknown[];
  experiments: unknown[];
}

export type ToWorker =
  | {
      type: "run";
      id: number;
      indexURL: string; // Pyodide's files on the CDN, at the pinned version
      helpers: string; // the helper module (helpers.ts), run before the code
      code: string;
      sources: Record<string, SourcePayload>;
      rowLimit: number;
    }
  | { type: "reply"; reqId: number; ok: boolean; text: string };

export type FromWorker =
  | { type: "status"; text: string }
  | { type: "stdout"; text: string }
  | { type: "request"; reqId: number; kind: "artifact" | "history"; args: string }
  | { type: "done"; id: number; datasets: Datasets }
  | { type: "failed"; id: number; error: string; traceback: string };
