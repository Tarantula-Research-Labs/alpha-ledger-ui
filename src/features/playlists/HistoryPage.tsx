"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, ButtonLink, Dialog, EmptyState, PageHeader } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { formatDateTime } from "@/core/format";
import { useLedger } from "@/data/LedgerProvider";
import { ServerGate } from "@/features/experiments/ServerGate";
import { modelLabel } from "@/features/study/study";
import { errorText, getMoved, listActions, undoAction, videoCount, type MovedVideo, type PlaylistAction } from "./playlists";
import pl from "./playlists.module.css";

const DONE = { move: "Moved", merge: "Merged", sort: "Sorted" };

const quoted = (names: string[]) => names.map((n) => `“${n}”`).join(", ");

function state(a: PlaylistAction): string | null {
  if (a.undone === a.videos) return "Undone";
  if (a.undone > 0) return `${a.undone} of ${a.videos} undone`;
  return a.finished ? null : "Stopped halfway: some videos may be in both playlists. Undo repairs it.";
}

function undoneText(putBack: number, gone: number): string {
  const text = `${videoCount(putBack)} put back.`;
  return gone > 0 ? `${text} ${gone} had already left the playlist ${gone === 1 ? "it was" : "they were"} moved to, so check for a second copy.` : text;
}

// One move, merge or sort: what happened, its videos (loaded when you open them), and Undo for all of it or for one video.
function Action({ action, onChange }: { action: PlaylistAction; onChange: (a: PlaylistAction) => void }) {
  const [open, setOpen] = useState(false);
  const [videos, setVideos] = useState<MovedVideo[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const status = state(action);

  async function toggle() {
    setOpen(!open);
    if (open || videos) return;
    try {
      setVideos(await getMoved(action.id));
    } catch (e) {
      setOpen(false);
      setNote({ text: errorText(e, "The videos couldn't be loaded."), failed: true });
    }
  }

  async function undo(only?: number) {
    setBusy(true);
    setNote(null);
    try {
      const r = await undoAction(action.id, only);
      setVideos(r.videos);
      onChange(r.action);
      setNote({ text: undoneText(r.putBack, r.gone), failed: false });
    } catch (e) {
      setNote({ text: errorText(e, "The undo failed. Try again."), failed: true });
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  return (
    <li className={pl.action}>
      <div className={pl.actionHead}>
        <div className={pl.actionText}>
          <strong>
            {DONE[action.kind]} {videoCount(action.videos)}
            {action.model && ` with ${modelLabel(action.model)}`}
          </strong>
          <span className={pl.actionPath}>
            {quoted(action.from)} → {quoted(action.to)}
          </span>
          <span className={pl.cardMeta}>
            {formatDateTime(action.createdAt)}
            {status && ` · ${status}`}
          </span>
        </div>
        <div className={pl.actions}>
          <Button onClick={() => void toggle()} aria-expanded={open}>
            {open ? "Hide videos" : "Show videos"}
          </Button>
          {action.undone < action.videos && (
            <Button onClick={() => setAsking(true)} disabled={busy}>
              Undo all
            </Button>
          )}
        </div>
      </div>
      {note && (
        <p className={pl.hint} data-failed={note.failed || undefined} role={note.failed ? "alert" : "status"}>
          {note.text}
        </p>
      )}
      {open &&
        (videos ? (
          <ul className={pl.movedList}>
            {videos.map((v) => (
              <li key={v.n} className={pl.movedRow}>
                <div className={pl.actionText}>
                  <a href={v.url} target="_blank" rel="noreferrer">
                    {v.title}
                  </a>
                  <span className={pl.cardMeta}>
                    {v.channel} · was number {v.position} in “{v.fromTitle}”{action.to.length > 1 && `, went to “${v.toTitle}”`}
                  </span>
                </div>
                {v.undoneAt ? (
                  <span className={pl.cardMeta}>Put back</span>
                ) : (
                  <Button variant="quiet" onClick={() => void undo(v.n)} disabled={busy} aria-label={`Undo “${v.title}”`}>
                    Undo
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <GearSpinner label="Loading the videos…" />
        ))}
      <Dialog open={asking} onClose={() => !busy && setAsking(false)} title="Undo this?">
        <div className={pl.form}>
          <p>
            {videoCount(action.videos - action.undone)} will go back to {quoted(action.from)}.
          </p>
          <div className={pl.dialogActions}>
            <Button variant="quiet" onClick={() => setAsking(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void undo()} disabled={busy}>
              {busy ? "Undoing…" : "Undo all"}
            </Button>
          </div>
        </div>
      </Dialog>
    </li>
  );
}

// Every move, merge and sort, newest first.
export function HistoryPage() {
  const { server } = useLedger();
  const [actions, setActions] = useState<PlaylistAction[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setActions(await listActions());
    } catch (e) {
      setError(errorText(e, "The server can't be reached."));
    }
  }, []);

  useEffect(() => {
    if (server === "ready") void load();
  }, [server, load]);

  return (
    <div className={pl.page}>
      <PageHeader title="Playlists history" back={{ href: "/playlists", label: "All playlists" }} sub="Every video you moved, merged or sorted, with its link and where it was. Undo puts videos back." />
      <ServerGate>
        {error ? (
          <EmptyState title="The history couldn't be loaded." action={<Button onClick={() => void load()}>Try again</Button>}>
            <p>{error}</p>
          </EmptyState>
        ) : !actions ? (
          <GearSpinner label="Loading the history…" />
        ) : actions.length === 0 ? (
          <EmptyState title="Nothing moved yet" action={<ButtonLink href="/playlists">All playlists</ButtonLink>}>
            <p>Open a playlist and use Select to move videos, or use Merge or Sort with AI on the Playlists page. Each move is listed here.</p>
          </EmptyState>
        ) : (
          <ul className={pl.history}>
            {actions.map((a) => (
              <Action key={a.id} action={a} onChange={(next) => setActions((all) => all && all.map((x) => (x.id === next.id ? next : x)))} />
            ))}
          </ul>
        )}
      </ServerGate>
    </div>
  );
}
