"use client";

// Share button in the dashboard editor: a read-only link to a frozen copy of the version on screen
// (its pages, charts and computed data). The public page needs no sign-in, no Python and no server.
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/core/api";
import { formatDate } from "@/core/format";
import { Button, Dialog } from "@/core/ui";
import { createDashboardShare, listShares, revokeShare, shareStatus, shareUrl, type ShareMeta } from "@/features/share/shareApi";
import s from "./dashboards.module.css";

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? "Copied" : "Copy link"}
    </Button>
  );
}

export function DashboardShareButton({
  experiment,
  section,
  dashboardId,
  title,
  version,
  hasResults,
  dirty,
}: {
  experiment: string;
  section: string;
  dashboardId: string;
  title: string;
  version: number;
  hasResults: boolean;
  dirty: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState<ShareMeta[] | null>(null);
  const [created, setCreated] = useState<ShareMeta | null>(null);

  const refresh = useCallback(async () => {
    try {
      const all = await listShares();
      setLinks(all.filter((m) => m.kind === "dashboard" && m.experiment === experiment && m.section === section && m.dashboard_id === dashboardId));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load the share links.");
    }
  }, [experiment, section, dashboardId]);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      setCreated(await createDashboardShare({ experiment, section, dashboard_id: dashboardId, version, days }));
      void refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't create the link.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(m: ShareMeta) {
    if (!window.confirm("Revoke this link? Anyone who has it will no longer be able to open the dashboard.")) return;
    try {
      await revokeShare(m.code);
      if (created?.code === m.code) setCreated(null);
      void refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't revoke the link.");
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>Share</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Share ${title}`} wide>
        <p className={s.help}>
          Creates a read-only link to a frozen copy of v{version} as saved: its pages, charts and data. Anyone with the link can view it
          without logging in, and nothing else in Alpha Ledger. It keeps working when the server is off.
        </p>
        {dirty && <p className={s.staleNote}>You have unsaved changes. The link shows v{version} as it was saved, without them.</p>}
        {!hasResults ? (
          <p className={s.errorText}>This version was saved without its data. Run the code, save, then share the new version.</p>
        ) : (
          <div className={s.toolbar}>
            <label className={s.fieldLabel} htmlFor="dash-share-days">
              Valid for
            </label>
            <select id="dash-share-days" className={`${s.input} ${s.versionSelect}`} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
              <option value={90}>90 days</option>
              <option value={365}>1 year</option>
            </select>
            <Button variant="primary" onClick={() => void create()} disabled={busy}>
              {busy ? "Creating…" : "Create link"}
            </Button>
          </div>
        )}
        {created && (
          <div className={s.banner}>
            <code className={s.shareUrl}>{shareUrl(created.code)}</code>
            <CopyButton text={shareUrl(created.code)} />
          </div>
        )}
        {error && <p className={s.errorText}>{error}</p>}

        <h3 className={s.subhead}>Links for this dashboard</h3>
        {links === null ? (
          <p className={s.help}>Loading…</p>
        ) : links.length === 0 ? (
          <p className={s.help}>No links yet.</p>
        ) : (
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th scope="col">Created</th>
                  <th scope="col">Valid until</th>
                  <th scope="col">Version</th>
                  <th scope="col">Status</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {links.map((m) => {
                  const st = shareStatus(m);
                  return (
                    <tr key={m.code}>
                      <td>{formatDate(m.created_at)}</td>
                      <td>{formatDate(m.expires_at)}</td>
                      <td>v{m.version}</td>
                      <td>{st}</td>
                      <td className={s.rowButtons}>
                        {st === "active" && (
                          <>
                            <CopyButton text={shareUrl(m.code)} />
                            <Button variant="quiet" onClick={() => void revoke(m)}>
                              Revoke
                            </Button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Dialog>
    </>
  );
}
