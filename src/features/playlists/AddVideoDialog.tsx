"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Dialog, inputClass } from "@/core/ui";
import { modelLabel } from "@/features/study/study";
import { clock, errorText, lookVideo, saveVideo, suggestPlaylist, type Destination, type Playlist, type PlaylistCard, type PlaylistVideo, type Provider, type Suggestion } from "./playlists";
import pl from "./playlists.module.css";

const PROVIDERS: { id: Provider; name: string }[] = [
  { id: "gemini", name: "Gemini" },
  { id: "openai", name: "ChatGPT" },
];
const NEW = "";

type Answer = { state: "waiting" } | { state: "failed"; message: string } | { state: "ready"; suggestion: Suggestion };
type Answers = Record<Provider, Answer>;
const WAITING: Answers = { gemini: { state: "waiting" }, openai: { state: "waiting" } };

// Add a video: paste its link, and Gemini and ChatGPT each say which of your playlists it belongs in, or what to call a new one.
// They are asked separately, so one that is slow or down doesn't hold up the other. You pick a suggestion (or choose yourself), and
// only then is the video saved.
export function AddVideoDialog({ open, onClose, cards, onSaved }: { open: boolean; onClose: () => void; cards: PlaylistCard[]; onSaved: (p: Playlist) => void }) {
  const [url, setUrl] = useState("");
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<{ video: PlaylistVideo; in: { id: string; title: string }[] } | null>(null);
  const [answers, setAnswers] = useState<Answers | null>(null); // null until the models are asked
  const [newNames, setNewNames] = useState<Partial<Record<Provider, string>>>({}); // a suggested new name, which you can edit
  const [ownPick, setOwnPick] = useState(NEW);
  const [ownName, setOwnName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Playlist | null>(null);
  const round = useRef(0); // answers to an earlier link (or a closed dialog) are ignored

  const mine = cards.filter((c) => c.kind === "mine" && c.goalId === null);

  function reset() {
    round.current++;
    setUrl("");
    setLooking(false);
    setFound(null);
    setAnswers(null);
    setNewNames({});
    setOwnPick(NEW);
    setOwnName("");
    setError(null);
    setSaved(null);
  }

  useEffect(() => {
    if (open) reset();
    else round.current++;
  }, [open]);

  function ask(provider: Provider, videoId: string) {
    const mineRound = round.current;
    const put = (a: Answer) => round.current === mineRound && setAnswers((all) => ({ ...(all ?? WAITING), [provider]: a }));
    put({ state: "waiting" });
    suggestPlaylist(videoId, provider).then(
      (suggestion) => {
        put({ state: "ready", suggestion });
        if (round.current === mineRound && suggestion.toId === null) setNewNames((n) => ({ ...n, [provider]: suggestion.title }));
      },
      (e) => put({ state: "failed", message: errorText(e, "It couldn't be asked.") }),
    );
  }

  const askBoth = (videoId: string) => PROVIDERS.forEach((p) => ask(p.id, videoId));

  async function look(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    const now = ++round.current;
    setLooking(true);
    setError(null);
    try {
      const r = await lookVideo(url.trim());
      if (round.current !== now) return;
      setFound(r);
      if (r.in.length === 0) askBoth(r.video.videoId); // one you already have is only sorted again if you ask for it
    } catch (err) {
      if (round.current === now) setError(errorText(err, "The video couldn't be read."));
    } finally {
      if (round.current === now) setLooking(false);
    }
  }

  async function save(to: Destination) {
    if (!found) return;
    setSaving(true);
    setError(null);
    try {
      const p = await saveVideo(found.video.videoId, to);
      onSaved(p);
      setSaved(p);
    } catch (e) {
      setError(errorText(e, "The video couldn't be saved."));
    } finally {
      setSaving(false);
    }
  }

  function answerBody(p: (typeof PROVIDERS)[number], a: Answer, videoId: string) {
    if (a.state === "waiting") return <p className={pl.hint}>Thinking…</p>;
    if (a.state === "failed")
      return (
        <>
          <p className={pl.hint} data-failed role="alert">
            {a.message}
          </p>
          <Button onClick={() => ask(p.id, videoId)} disabled={saving}>
            Ask again
          </Button>
        </>
      );
    const s = a.suggestion;
    const name = newNames[p.id] ?? s.title;
    return (
      <>
        {s.toId ? (
          <strong>{s.title}</strong>
        ) : (
          <label className={pl.field}>
            New playlist
            <input className={inputClass} value={name} onChange={(e) => setNewNames((n) => ({ ...n, [p.id]: e.target.value }))} maxLength={150} disabled={saving} />
          </label>
        )}
        {s.reason && <p className={pl.hint}>{s.reason}</p>}
        <Button variant="primary" onClick={() => void save(s.toId ? { toId: s.toId } : { newTitle: name.trim() })} disabled={saving || (!s.toId && !name.trim())}>
          {s.toId ? "Save here" : "Create and save"}
        </Button>
      </>
    );
  }

  let body;
  if (saved && found) {
    body = (
      <div className={pl.form}>
        <p role="status">
          <strong>{found.video.title}</strong> is saved in “{saved.title}”.
        </p>
        <div className={pl.dialogActions}>
          <Link className={pl.openLink} href={`/playlists/${encodeURIComponent(saved.id)}?v=${encodeURIComponent(found.video.videoId)}`}>
            Open playlist
          </Link>
          <Button onClick={reset}>Add another</Button>
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    );
  } else if (found) {
    const { video } = found;
    body = (
      <div className={pl.form}>
        <div className={pl.found}>
          <span className={pl.thumb}>{video.thumbnail && <img src={video.thumbnail} alt="" />}</span>
          <span className={pl.vtext}>
            <strong className={pl.cardTitle}>{video.title}</strong>
            <span className={pl.cardMeta}>
              {video.channel} · {clock(video.durationSeconds)}
            </span>
          </span>
        </div>
        {found.in.length > 0 && <p className={pl.hint}>You already have this video in {found.in.map((x) => `“${x.title}”`).join(", ")}.</p>}
        {answers ? (
          <div className={pl.answers}>
            {PROVIDERS.map((p) => {
              const a = answers[p.id];
              return (
                <section key={p.id} className={pl.answer} aria-label={p.name}>
                  <span className={pl.cardMeta}>
                    {p.name} {a.state === "ready" && `· ${modelLabel(a.suggestion.model)}`}
                  </span>
                  {answerBody(p, a, video.videoId)}
                </section>
              );
            })}
          </div>
        ) : (
          <Button onClick={() => askBoth(video.videoId)} disabled={saving}>
            Suggest a playlist anyway
          </Button>
        )}
        <form
          className={pl.ownChoice}
          onSubmit={(e) => {
            e.preventDefault();
            if (ownPick !== NEW || ownName.trim()) void save(ownPick !== NEW ? { toId: ownPick } : { newTitle: ownName.trim() });
          }}
        >
          <label className={pl.field}>
            Or choose yourself
            <select className={inputClass} value={ownPick} onChange={(e) => setOwnPick(e.target.value)} disabled={saving}>
              <option value={NEW}>New playlist</option>
              {mine.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          {ownPick === NEW && (
            <input className={inputClass} value={ownName} onChange={(e) => setOwnName(e.target.value)} placeholder="Name of the new playlist" aria-label="Name of the new playlist" maxLength={150} disabled={saving} />
          )}
          <Button type="submit" disabled={saving || (ownPick === NEW && !ownName.trim())}>
            {ownPick === NEW ? "Create and save" : "Save here"}
          </Button>
        </form>
        {error && (
          <p className={pl.hint} data-failed role="alert">
            {error}
          </p>
        )}
        <div className={pl.dialogActions}>
          <Button variant="quiet" onClick={reset} disabled={saving}>
            Another link
          </Button>
        </div>
      </div>
    );
  } else {
    body = (
      <form className={pl.form} onSubmit={(e) => void look(e)}>
        <label className={pl.field}>
          Video link
          <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" disabled={looking} autoComplete="off" autoFocus />
        </label>
        <p className={pl.hint}>Gemini and ChatGPT each suggest one of your playlists, or a name for a new one. Nothing is saved until you pick.</p>
        {error && (
          <p className={pl.hint} data-failed role="alert">
            {error}
          </p>
        )}
        <div className={pl.dialogActions}>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={looking || !url.trim()}>
            {looking ? "Reading the video…" : "Suggest a playlist"}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <Dialog open={open} onClose={saving ? () => {} : onClose} title={saved ? "Saved" : "Add a video"}>
      {body}
    </Dialog>
  );
}
