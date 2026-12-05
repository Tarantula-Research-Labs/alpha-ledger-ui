"use client";

// The dashboard's prep code: editor, Run / Stop, what Python printed, and the error with its traceback.
import { Button } from "@/core/ui";
import { CodeEditor } from "./CodeEditor";
import type { PythonRunState } from "./python/usePython";
import { TIME_LIMIT_MS } from "./python/usePython";
import s from "./dashboards.module.css";

export function RunStatus({ run }: { run: PythonRunState & { running: boolean } }) {
  if (run.running) {
    return (
      <span className={s.status} role="status">
        <span className={s.spinner} aria-hidden="true" />
        {run.status || "Working…"}
      </span>
    );
  }
  if (run.state === "done")
    return (
      <span className={s.statusOk} role="status">
        Done{run.seconds !== null ? ` in ${run.seconds.toFixed(1)} s` : ""}
      </span>
    );
  if (run.state === "error")
    return (
      <span className={s.statusErr} role="status">
        Failed
      </span>
    );
  return null;
}

export function CodePanel({
  code,
  onChange,
  run,
  onRun,
  onStop,
  readOnly = false,
  canRun = true,
}: {
  code: string;
  onChange: (code: string) => void;
  run: PythonRunState & { running: boolean };
  onRun: () => void;
  onStop: () => void;
  readOnly?: boolean;
  canRun?: boolean;
}) {
  return (
    <div className={s.stack}>
      <div className={s.toolbar}>
        <Button variant="primary" onClick={onRun} disabled={run.running || !canRun} title="Run (Ctrl+Enter)">
          ▶ Run
        </Button>
        {run.running && <Button onClick={onStop}>Stop</Button>}
        <RunStatus run={run} />
      </div>
      <div className={s.editorBox}>
        <CodeEditor value={code} onChange={onChange} onRun={canRun && !run.running ? onRun : undefined} readOnly={readOnly} />
      </div>
      <p className={s.help}>
        Runs in your browser (Python + pandas, loaded once). Stops after {TIME_LIMIT_MS / 1000} s. Ctrl+Enter runs it.
      </p>
      {run.stdout && (
        <div>
          <div className={s.fieldLabel}>Printed</div>
          <pre className={s.stdout}>{run.stdout}</pre>
        </div>
      )}
      {run.state === "error" && run.error && (
        <div className={s.errorBox} role="alert">
          <strong>{run.error}</strong>
          {run.traceback && run.traceback !== run.error && (
            <details open>
              <summary>Traceback</summary>
              <pre>{run.traceback}</pre>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
