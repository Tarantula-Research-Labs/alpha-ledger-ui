// Custom dashboards: runs a dashboard's Python code with Pyodide (Python + pandas in WebAssembly), off the page's thread.
// A plain module worker, served as is (bundlers turn workers into classic ones, which Pyodide refuses).
// It never touches the page, the server or any key: data comes in as messages, and when the code asks for a run
// artifact or a metric history, the worker asks the page, which reads it through /api and replies.
// The page sends Pyodide's CDN address (at the version of the pinned npm package) and the helper module.
// Messages: see src/features/dashboards/python/protocol.ts.

let py = null; // Promise of the loaded Pyodide
let nextReq = 1;
const waiting = new Map();

function python(indexURL) {
  if (!py) {
    py = (async () => {
      self.postMessage({ type: "status", text: "Loading Python…" });
      const { loadPyodide } = await import(`${indexURL}pyodide.mjs`);
      const p = await loadPyodide({ indexURL });
      self.postMessage({ type: "status", text: "Loading pandas…" });
      await p.loadPackage(["numpy", "pandas"]);
      p.setStdout({ batched: (text) => self.postMessage({ type: "stdout", text }) });
      p.setStderr({ batched: (text) => self.postMessage({ type: "stdout", text }) });
      p.registerJsModule("_ledger", {
        // Called from Python: returns a Promise that Python awaits.
        request: (kind, args) =>
          new Promise((resolve, reject) => {
            const reqId = nextReq++;
            waiting.set(reqId, { resolve, reject });
            self.postMessage({ type: "request", reqId, kind, args });
          }),
      });
      return p;
    })();
    py.catch(() => {
      py = null;
    });
  }
  return py;
}

// Python's traceback without Pyodide's own frames, and its last line (the error itself).
function splitError(e) {
  const text = e && e.message ? e.message : String(e);
  const lines = text.split("\n");
  const kept = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*File "\/lib\//.test(lines[i])) {
      if (i + 1 < lines.length && !/^\s*File "/.test(lines[i + 1])) i++; // its source line
      continue;
    }
    kept.push(lines[i]);
  }
  const traceback = kept.join("\n").trim();
  const error = kept.filter((l) => l.trim()).pop() || text;
  return { error, traceback };
}

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === "reply") {
    const w = waiting.get(msg.reqId);
    waiting.delete(msg.reqId);
    if (w) (msg.ok ? w.resolve : (t) => w.reject(new Error(t)))(msg.text);
    return;
  }
  if (msg.type !== "run") return;
  let ns = null;
  try {
    const p = await python(msg.indexURL);
    await p.loadPackagesFromImports(msg.code, { messageCallback: (m) => self.postMessage({ type: "status", text: m }) });
    self.postMessage({ type: "status", text: "Running…" });
    ns = p.globals.get("dict")();
    ns.set("__sources_json", JSON.stringify(msg.sources));
    await p.runPythonAsync(msg.helpers, { globals: ns, filename: "<helpers>" });
    await p.runPythonAsync(msg.code, { globals: ns, filename: "dashboard.py" });
    const exported = await p.runPythonAsync(`_export(${Number(msg.rowLimit)})`, { globals: ns });
    self.postMessage({ type: "done", id: msg.id, datasets: JSON.parse(String(exported)) });
  } catch (err) {
    self.postMessage({ type: "failed", id: msg.id, ...splitError(err) });
  } finally {
    if (ns) ns.destroy();
  }
};
