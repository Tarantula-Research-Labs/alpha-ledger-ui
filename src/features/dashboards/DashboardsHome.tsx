"use client";

// The Dashboards area of a section: the list (new, open, duplicate, delete), or one dashboard open.
// Which one is open is kept by the caller (the section page keeps it in the address, so a reload stays put).
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/core/api";
import { formatDateTime } from "@/core/format";
import { Button, EmptyState, Panel } from "@/core/ui";
import { createDashboard, deleteDashboard, fetchResults, getVersion, listDashboards, uploadResults } from "./api";
import { DashboardEditor } from "./DashboardEditor";
import { toDoc } from "./doc";
import { fingerprint } from "./table";
import type { DashboardInfo } from "./types";
import s from "./dashboards.module.css";

/** Ask before leaving an open dashboard with unsaved changes. True = go ahead. */
export function confirmLeaveDashboard(): boolean {
  return !document.querySelector("[data-unsaved]") || window.confirm("Leave without saving? Your changes will be lost.");
}

export function DashboardsHome({
  experiment,
  section,
  openId,
  onOpen,
}: {
  experiment: string;
  section: string;
  openId: string | null; // null = the list, "new" = a new dashboard, else a dashboard id
  onOpen: (id: string | null, replace?: boolean) => void;
}) {
  const [list, setList] = useState<DashboardInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // A new editor for every open from the list; saving a new dashboard (new → its id) keeps the same editor.
  const [session, setSession] = useState(0);
  const openFromList = (id: string) => {
    setSession((n) => n + 1);
    onOpen(id);
  };

  const refresh = useCallback(async () => {
    try {
      setList(await listDashboards(experiment, section));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load the dashboards.");
    }
  }, [experiment, section]);

  useEffect(() => {
    if (!openId) void refresh();
  }, [openId, refresh]);

  async function duplicate(d: DashboardInfo) {
    setBusy(d.id);
    try {
      const ver = await getVersion(experiment, section, d.id, "latest");
      const doc = toDoc(ver.doc);
      const copy = await createDashboard(experiment, section, `${d.title} (copy)`.slice(0, 200), doc);
      // Bring the cached data along, so the copy opens without running Python.
      if (ver.results_url) {
        try {
          const r = await fetchResults(ver.results_url);
          if (r.fingerprint === fingerprint(doc)) await uploadResults(experiment, section, copy.dashboard.id, copy.version.version, r);
        } catch {
          // The copy computes its charts when it opens.
        }
      }
      await refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't duplicate the dashboard.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(d: DashboardInfo) {
    if (!window.confirm(`Delete "${d.title}"? Its saved versions move to the trash and its share links stop working.`)) return;
    setBusy(d.id);
    try {
      await deleteDashboard(experiment, section, d.id);
      await refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't delete the dashboard.");
    } finally {
      setBusy(null);
    }
  }

  if (openId) {
    return (
      <DashboardEditor
        key={session}
        experiment={experiment}
        section={section}
        dashboardId={openId === "new" ? null : openId}
        onBack={() => onOpen(null)}
        onCreated={(id) => onOpen(id, true)}
      />
    );
  }

  return (
    <Panel
      title="Dashboards"
      icon
      actions={
        <Button variant="primary" onClick={() => openFromList("new")}>
          + New dashboard
        </Button>
      }
    >
      <p className={s.help}>
        Your own dashboards from pushed MLflow zips: prepare the data with Python (pandas, in your browser), then lay out charts on
        pages. Each save is a new version.
      </p>
      {error && <p className={s.errorText}>{error}</p>}
      {list === null && !error && <p className={s.help}>Loading…</p>}
      {list && list.length === 0 && (
        <EmptyState title="No dashboards yet" action={<Button onClick={() => openFromList("new")}>+ New dashboard</Button>} />
      )}
      {list && list.length > 0 && (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th scope="col">Dashboard</th>
                <th scope="col">Version</th>
                <th scope="col">Last saved</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.id}>
                  <td>
                    <button type="button" className={s.linkButton} onClick={() => openFromList(d.id)}>
                      {d.title}
                    </button>
                  </td>
                  <td>v{d.latest}</td>
                  <td>{formatDateTime(d.updated_at)}</td>
                  <td className={s.rowButtons}>
                    <Button variant="quiet" onClick={() => openFromList(d.id)}>
                      Open
                    </Button>
                    <Button variant="quiet" onClick={() => void duplicate(d)} disabled={busy === d.id}>
                      Duplicate
                    </Button>
                    <Button variant="quiet" onClick={() => void remove(d)} disabled={busy === d.id}>
                      Delete
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
