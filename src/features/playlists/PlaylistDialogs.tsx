"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button, Dialog, inputClass } from "@/core/ui";
import { errorText, listPlaylists, type Destination, type PlaylistCard } from "./playlists";
import pl from "./playlists.module.css";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  label: string;
  placeholder?: string;
  hint?: string;
  /** What is in the box when the dialog opens (Rename starts with the current name). */
  initial?: string;
  submit: string;
  /** Shown on the button while the server works (reading a playlist from YouTube takes a few seconds). */
  busyText: string;
  /** Does the work with what was typed. Throw to show an error; return to close the dialog. */
  onSubmit: (value: string) => Promise<void>;
}

// One box and one button: used to add a playlist by link, make a playlist, rename it, and add a video by link.
export function TextDialog({ open, onClose, title, label, placeholder, hint, initial = "", submit, busyText, onSubmit }: Props) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValue(initial);
      setError(null);
    }
  }, [open, initial]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!value.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(value.trim());
      onClose();
    } catch (err) {
      setError(errorText(err, "That didn't work. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={busy ? () => {} : onClose} title={title}>
      <form className={pl.form} onSubmit={(e) => void send(e)}>
        <label className={pl.field}>
          {label}
          <input className={inputClass} value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} disabled={busy} autoComplete="off" autoFocus />
        </label>
        {hint && <p className={pl.hint}>{hint}</p>}
        {error && (
          <p className={pl.hint} data-failed role="alert">
            {error}
          </p>
        )}
        <div className={pl.dialogActions}>
          <Button variant="quiet" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={busy || !value.trim()}>
            {busy ? busyText : submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

interface DestinationProps {
  open: boolean;
  onClose: () => void;
  title: string;
  hint: string;
  /** A playlist that can't be picked (the one the videos are in). */
  except?: string;
  submit: string;
  busyText: string;
  /** Does the move. Throw to show an error; return to close the dialog. */
  onSubmit: (to: Destination) => Promise<void>;
}

const NEW = "";

// Where videos go: one of your own playlists (not one made from a goal: that one follows its study path), or a new one. Used by Move to….
export function DestinationDialog({ open, onClose, title, hint, except, submit, busyText, onSubmit }: DestinationProps) {
  const [mine, setMine] = useState<PlaylistCard[] | null>(null);
  const [picked, setPicked] = useState(NEW);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let left = false;
    setMine(null);
    setPicked(NEW);
    setName("");
    setError(null);
    listPlaylists().then(
      (cards) => !left && setMine(cards.filter((c) => c.kind === "mine" && c.goalId === null && c.id !== except)),
      (e) => {
        if (left) return;
        setMine([]);
        setError(errorText(e, "Your playlists couldn't be loaded."));
      },
    );
    return () => {
      left = true;
    };
  }, [open, except]);

  const ready = picked !== NEW || name.trim() !== "";

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(picked !== NEW ? { toId: picked } : { newTitle: name.trim() });
      onClose();
    } catch (err) {
      setError(errorText(err, "That didn't work. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={busy ? () => {} : onClose} title={title}>
      <form className={pl.form} onSubmit={(e) => void send(e)}>
        <label className={pl.field}>
          Playlist
          <select className={inputClass} value={picked} onChange={(e) => setPicked(e.target.value)} disabled={busy || mine === null}>
            <option value={NEW}>{mine === null ? "Loading your playlists…" : "New playlist"}</option>
            {mine?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
        {picked === NEW && (
          <label className={pl.field}>
            Name
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Stochastic calculus" maxLength={150} disabled={busy} autoComplete="off" />
          </label>
        )}
        <p className={pl.hint}>{hint}</p>
        {error && (
          <p className={pl.hint} data-failed role="alert">
            {error}
          </p>
        )}
        <div className={pl.dialogActions}>
          <Button variant="quiet" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={busy || !ready}>
            {busy ? busyText : submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
