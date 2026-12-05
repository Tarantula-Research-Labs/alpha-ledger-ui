"use client";

// One dashboard: pages of chart and text tiles. Edit mode adds a side panel (Sources, Code, Data, Tile settings),
// drag and resize, and Save. Every Save writes a new version; older versions open read-only.
// Reopening shows the same thing: data versions are pinned in the dashboard, and the datasets the code produced
// are saved with each version (results.json), so the charts appear without loading Python.
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/core/api";
import { formatDateTime } from "@/core/format";
import { Button, Tabs } from "@/core/ui";
import { createDashboard, fetchResults, getDashboard, getVersion, saveVersion, uploadResults } from "./api";
import { ChartBuilder } from "./charts/ChartBuilder";
import { CodePanel } from "./CodePanel";
import { DashboardShareButton } from "./DashboardShareButton";
import { DatasetPreview } from "./DatasetPreview";
import { copyTile, newChartTile, newDoc, newTextTile, snapshot, toDoc } from "./doc";
import { PageGrid } from "./PageGrid";
import { usePython } from "./python/usePython";
import { newerVersions, sourceErrors, SourcesPanel, useZips } from "./SourcesPanel";
import { fingerprint, newId } from "./table";
import type { DashboardDoc, DashboardInfo, Datasets, Page, Tile, TileLayout, VersionInfo } from "./types";
import { useNarrow } from "./useNarrow";
import s from "./dashboards.module.css";

type PanelTab = "sources" | "code" | "data" | "tile";
type Notice = { tone: "ok" | "warn" | "error"; text: string } | null;

const message = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);


export function DashboardEditor({
  experiment,
  section,
  dashboardId,
  onBack,
  onCreated,
}: {
  experiment: string;
  section: string;
  dashboardId: string | null; // null = a new dashboard, saved on the first Save
  onBack: () => void;
  onCreated: (id: string) => void;
}) {
  const narrow = useNarrow();
  const { zips, error: zipsError } = useZips(experiment);
  const py = usePython(experiment);
  const runPython = py.execute;

  const [id, setId] = useState<string | null>(dashboardId);
  const [info, setInfo] = useState<DashboardInfo | null>(null);
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [viewing, setViewing] = useState<number | null>(null);
  const [title, setTitle] = useState("Untitled dashboard");
  const [doc, setDoc] = useState<DashboardDoc | null>(null);
  const [saved, setSaved] = useState("");
  const [data, setData] = useState<{ datasets: Datasets; print: string } | null>(null);
  const [mode, setMode] = useState<"edit" | "view">(dashboardId ? "view" : "edit");
  const [pageId, setPageId] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<PanelTab>(dashboardId ? "code" : "sources");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // "Saving…", "Updating…"
  const [notice, setNotice] = useState<Notice>(null);

  const latest = info?.latest ?? 0;
  const readOnly = !!id && viewing !== null && viewing !== latest;
  const editing = mode === "edit" && !readOnly && !narrow;
  const dirty = !!doc && snapshot(title, doc) !== saved;
  const docPrint = doc ? fingerprint(doc) : "";
  const stale = !!data && !!doc && data.print !== docPrint;
  const page = doc?.pages.find((p) => p.id === pageId) ?? doc?.pages[0];
  const selectedTile = page?.tiles.find((t) => t.id === selected) ?? null;
  const errors = doc ? sourceErrors(doc.sources) : {};
  const sourcesOk = !Object.keys(errors).length;

  const run = useCallback(
    async (d: DashboardDoc) => {
      const out = await runPython(d.prep_code, d.sources);
      if (out) setData({ datasets: out, print: fingerprint(d) });
      return out;
    },
    [runPython],
  );

  const open = useCallback(
    async (dashId: string, version: number | "latest") => {
      setLoadError(null);
      setNotice(null);
      try {
        const [meta, ver] = await Promise.all([getDashboard(experiment, section, dashId), getVersion(experiment, section, dashId, version)]);
        const d = toDoc(ver.doc);
        setInfo(meta.dashboard);
        setVersions(meta.versions);
        setViewing(ver.version);
        setTitle(ver.doc.title);
        setDoc(d);
        setSaved(snapshot(ver.doc.title, d));
        setPageId(d.pages[0].id);
        setSelected(null);
        setData(null);
        if (ver.results_url) {
          try {
            const r = await fetchResults(ver.results_url);
            if (r.fingerprint === fingerprint(d)) {
              setData({ datasets: r.datasets, print: r.fingerprint });
              return;
            }
          } catch {
            // No cached data after all: compute it below.
          }
        }
        void run(d);
      } catch (e) {
        setLoadError(message(e, "This dashboard couldn't be opened."));
      }
    },
    [experiment, section, run],
  );

  // First load: an existing dashboard, or a new one once the zips are known (for its first data source).
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    if (dashboardId) {
      started.current = true;
      void open(dashboardId, "latest");
    } else if (zips) {
      started.current = true;
      const d = newDoc(section, zips);
      setDoc(d);
      setSaved(snapshot("Untitled dashboard", d));
      setPageId(d.pages[0].id);
    }
  }, [dashboardId, zips, section, open]);

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /* ---------- changing the doc ---------- */

  const change = (fn: (d: DashboardDoc) => DashboardDoc) => setDoc((d) => (d ? fn(d) : d));
  const changePage = (fn: (p: Page) => Page) => change((d) => ({ ...d, pages: d.pages.map((p) => (p.id === page?.id ? fn(p) : p)) }));
  const changeTile = (tileId: string, fn: (t: Tile) => Tile) => changePage((p) => ({ ...p, tiles: p.tiles.map((t) => (t.id === tileId ? fn(t) : t)) }));

  function addTile(kind: "chart" | "text") {
    if (!page) return;
    const t = kind === "chart" ? newChartTile(page, data?.datasets ?? null) : newTextTile(page);
    changePage((p) => ({ ...p, tiles: [...p.tiles, t] }));
    setSelected(t.id);
    setTab("tile");
  }

  function addPage() {
    const p: Page = { id: newId("p"), title: `Page ${(doc?.pages.length ?? 0) + 1}`, tiles: [] };
    change((d) => ({ ...d, pages: [...d.pages, p] }));
    setPageId(p.id);
    setSelected(null);
  }

  function removePage() {
    if (!doc || !page || doc.pages.length < 2) return;
    if (page.tiles.length && !window.confirm(`Delete the page "${page.title}" and its ${page.tiles.length} tiles?`)) return;
    const rest = doc.pages.filter((p) => p.id !== page.id);
    change((d) => ({ ...d, pages: rest }));
    setPageId(rest[0].id);
    setSelected(null);
  }

  /* ---------- saving ---------- */

  async function save(next: DashboardDoc, fresh?: { datasets: Datasets; print: string }): Promise<boolean> {
    if (Object.keys(sourceErrors(next.sources)).length) {
      setNotice({ tone: "error", text: "Fix the data sources first (Sources tab)." });
      setMode("edit");
      setTab("sources");
      return false;
    }
    const name = title.trim() || "Untitled dashboard";
    setBusy("Saving…");
    setNotice(null);
    try {
      const reply = id ? await saveVersion(experiment, section, id, name, next) : await createDashboard(experiment, section, name, next);
      const n = reply.version.version;
      const savedId = reply.dashboard.id;
      setInfo(reply.dashboard);
      setViewing(n);
      setTitle(name);
      setSaved(snapshot(name, next));
      let version = reply.version;
      let extra = "";
      const results = fresh ?? data;
      if (results && results.print === fingerprint(next)) {
        try {
          version = await uploadResults(experiment, section, savedId, n, {
            v: 1,
            fingerprint: results.print,
            computed_at: new Date().toISOString(),
            datasets: results.datasets,
          });
        } catch (e) {
          extra = ` ${message(e, "The prepared data couldn't be cached")}`;
        }
      } else {
        extra = " The code changed since the last run, so the charts will be computed when it opens. Run, then save, to cache them.";
      }
      setVersions((v) => [version, ...v.filter((x) => x.version !== n)]);
      setNotice({ tone: extra ? "warn" : "ok", text: `Saved as v${n}.${extra}` });
      if (!id) {
        setId(savedId);
        onCreated(savedId);
      }
      return true;
    } catch (e) {
      setNotice({ tone: "error", text: message(e, "Couldn't save the dashboard.") });
      return false;
    } finally {
      setBusy(null);
    }
  }

  const newer = doc && zips && !readOnly ? newerVersions(doc.sources, zips) : [];

  async function updateToLatest() {
    if (!doc || !zips) return;
    const next: DashboardDoc = {
      ...doc,
      sources: doc.sources.map((src) => {
        const z = newer.find((x) => x.name === src.name);
        return z ? { ...src, version: z.latest } : src;
      }),
    };
    setDoc(next);
    setBusy("Updating…");
    const out = await runPython(next.prep_code, next.sources);
    setBusy(null);
    if (!out) {
      setNotice({ tone: "error", text: "The code failed on the newer data, so nothing was saved. See the Code tab." });
      setMode("edit");
      setTab("code");
      return;
    }
    const fresh = { datasets: out, print: fingerprint(next) };
    setData(fresh);
    await save(next, fresh);
  }

  function back() {
    if (dirty && !window.confirm("Leave without saving? Your changes will be lost.")) return;
    onBack();
  }

  /* ---------- drawing ---------- */

  if (loadError) {
    return (
      <div className={s.editor}>
        <div className={s.editorBar}>
          <Button onClick={onBack}>‹ All dashboards</Button>
        </div>
        <p className={s.errorText}>{loadError}</p>
      </div>
    );
  }
  if (!doc || !page) {
    return (
      <div className={s.editor}>
        <div className={s.editorBar}>
          <Button onClick={onBack}>‹ All dashboards</Button>
        </div>
        <p className={s.help}>{zipsError ?? "Loading the dashboard…"}</p>
      </div>
    );
  }

  const panel = (
    <aside className={s.sidePanel} aria-label="Dashboard settings">
      <Tabs<PanelTab>
        label="Settings"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "sources", label: "Sources" },
          { id: "code", label: "Code" },
          { id: "data", label: "Data" },
          { id: "tile", label: "Tile" },
        ]}
      />
      <div className={s.panelBody}>
        {tab === "sources" && (
          <SourcesPanel experiment={experiment} sources={doc.sources} zips={zips} zipsError={zipsError} onChange={(src) => change((d) => ({ ...d, sources: src }))} />
        )}
        {tab === "code" && (
          <>
            {stale && <p className={s.staleNote}>The code or sources changed since the last run. Run to update the charts.</p>}
            <CodePanel
              code={doc.prep_code}
              onChange={(c) => change((d) => ({ ...d, prep_code: c }))}
              run={py}
              onRun={() => void run(doc)}
              onStop={() => py.stop()}
              canRun={sourcesOk}
            />
            {!sourcesOk && <p className={s.errorText}>Fix the data sources first (Sources tab).</p>}
          </>
        )}
        {tab === "data" && (data ? <DatasetPreview datasets={data.datasets} /> : <p className={s.help}>Run the code to see the datasets.</p>)}
        {tab === "tile" &&
          (!selectedTile ? (
            <p className={s.help}>Click a tile on the page to change it, or add one with + Chart / + Text.</p>
          ) : selectedTile.kind === "chart" ? (
            <ChartBuilder spec={selectedTile.spec} datasets={data?.datasets ?? null} onChange={(spec) => changeTile(selectedTile.id, (t) => ({ ...t, spec }) as Tile)} />
          ) : (
            <div className={s.stack}>
              <label className={s.fieldLabel} htmlFor="text-tile">
                Text (Markdown)
              </label>
              <textarea
                id="text-tile"
                className={s.input}
                rows={14}
                value={selectedTile.markdown}
                onChange={(e) => changeTile(selectedTile.id, (t) => ({ ...t, markdown: e.target.value }) as Tile)}
              />
            </div>
          ))}
      </div>
    </aside>
  );

  return (
    // data-unsaved lets the section page ask before switching views (see hasUnsavedDashboard).
    <div className={s.editor} data-unsaved={dirty ? "true" : undefined}>
      <div className={s.editorBar}>
        <Button onClick={back}>‹ All dashboards</Button>
        {editing ? (
          <input className={`${s.input} ${s.titleInput}`} aria-label="Dashboard title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        ) : (
          <h2 className={s.editorTitle}>{title}</h2>
        )}
        {id && versions.length > 0 && (
          <select
            className={`${s.input} ${s.versionSelect}`}
            aria-label="Version"
            value={viewing ?? latest}
            onChange={(e) => {
              if (dirty && !window.confirm("Open another version? Your unsaved changes will be lost.")) return;
              void open(id, Number(e.target.value));
            }}
          >
            {versions.map((v) => (
              <option key={v.version} value={v.version}>
                {`v${v.version}${v.version === latest ? " (latest)" : ""} · ${formatDateTime(v.saved_at)}`}
              </option>
            ))}
          </select>
        )}
        <span className={s.toolbarGap} />
        {(busy || py.running) && (
          <span className={s.status} role="status">
            <span className={s.spinner} aria-hidden="true" />
            {busy ?? (py.status || "Running…")}
          </span>
        )}
        {dirty && !busy && <span className={s.unsaved}>Unsaved changes</span>}
        {!narrow && !readOnly && (
          <div className={s.segmented} role="group" aria-label="Mode">
            <button type="button" aria-pressed={mode === "view"} onClick={() => setMode("view")}>
              View
            </button>
            <button type="button" aria-pressed={mode === "edit"} onClick={() => setMode("edit")}>
              Edit
            </button>
          </div>
        )}
        {!readOnly && !narrow && (
          <Button variant="primary" onClick={() => void save(doc)} disabled={!!busy || (!dirty && !!id)}>
            Save
          </Button>
        )}
        {id && viewing !== null && !narrow && (
          <DashboardShareButton
            experiment={experiment}
            section={section}
            dashboardId={id}
            title={title}
            version={viewing}
            hasResults={!!versions.find((v) => v.version === viewing)?.has_results}
            dirty={dirty}
          />
        )}
      </div>

      {readOnly && (
        <div className={s.banner}>
          Viewing v{viewing}, an older version (read-only).
          <Button onClick={() => id && void open(id, "latest")}>Back to latest</Button>
        </div>
      )}
      {newer.length > 0 && (
        <div className={s.banner}>
          Newer data has been pushed: {newer.map((n) => `${n.name} v${n.pinned} → v${n.latest}`).join(", ")}.
          <Button onClick={() => void updateToLatest()} disabled={!!busy || py.running}>
            Update to latest
          </Button>
        </div>
      )}
      {notice && (
        <div className={notice.tone === "error" ? s.noticeError : notice.tone === "warn" ? s.noticeWarn : s.noticeOk} role="status">
          {notice.text}
          <button type="button" className={s.noticeClose} aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}
      {!editing && py.state === "error" && !data && (
        <div className={s.noticeError} role="alert">
          The charts couldn&apos;t be computed: {py.error}
          {!readOnly && !narrow && (
            <Button
              onClick={() => {
                setMode("edit");
                setTab("code");
              }}
            >
              Open the code
            </Button>
          )}
        </div>
      )}

      <div className={s.pageTabs} role="tablist" aria-label="Pages">
        {doc.pages.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={p.id === page.id}
            className={s.pageTab}
            onClick={() => {
              setPageId(p.id);
              setSelected(null);
            }}
          >
            {p.title || "Untitled page"}
          </button>
        ))}
        {editing && (
          <>
            <Button variant="quiet" onClick={addPage}>
              + Page
            </Button>
            <span className={s.toolbarGap} />
            <input
              className={`${s.input} ${s.pageTitleInput}`}
              aria-label="Page title"
              value={page.title}
              maxLength={80}
              onChange={(e) => changePage((p) => ({ ...p, title: e.target.value }))}
            />
            {doc.pages.length > 1 && (
              <Button variant="quiet" onClick={removePage}>
                Delete page
              </Button>
            )}
            <Button onClick={() => addTile("chart")}>+ Chart</Button>
            <Button onClick={() => addTile("text")}>+ Text</Button>
          </>
        )}
      </div>

      <div className={editing ? s.editBody : undefined}>
        <div className={s.canvas}>
          <PageGrid
            page={page}
            datasets={data?.datasets ?? null}
            editing={editing}
            narrow={narrow}
            selected={selected}
            onSelect={(tileId) => {
              setSelected(tileId);
              setTab("tile");
            }}
            onLayout={(layouts: Record<string, TileLayout>) =>
              changePage((p) => ({ ...p, tiles: p.tiles.map((t) => (layouts[t.id] ? { ...t, layout: layouts[t.id] } : t)) }))
            }
            onDuplicate={(tileId) => {
              const t = page.tiles.find((x) => x.id === tileId);
              if (t) changePage((p) => ({ ...p, tiles: [...p.tiles, copyTile(t, p)] }));
            }}
            onRemove={(tileId) => {
              changePage((p) => ({ ...p, tiles: p.tiles.filter((t) => t.id !== tileId) }));
              if (selected === tileId) setSelected(null);
            }}
            emptyAction={
              editing ? (
                <div className={s.toolbar}>
                  <Button onClick={() => addTile("chart")}>+ Chart</Button>
                  <Button onClick={() => addTile("text")}>+ Text</Button>
                </div>
              ) : undefined
            }
          />
        </div>
        {editing && panel}
      </div>
      {info && !editing && (
        <p className={s.footNote}>
          {readOnly ? `v${viewing}` : `v${latest}`} · data:{" "}
          {doc.sources.map((src) => `${src.name} = ${src.zip} v${src.version} (${src.mlflow_experiment})`).join(", ") || "none"}
        </p>
      )}
    </div>
  );
}
