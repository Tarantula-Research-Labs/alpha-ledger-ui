"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Dialog } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { formatCount } from "@/core/format";
import { DestinationDialog } from "@/features/playlists/PlaylistDialogs";
import { Player } from "@/features/playlists/Player";
import { clock, totalLength, watchUrl } from "@/features/playlists/playlists";
import { addPick, errorText, swapPick, type PathPick, type StudyPath } from "./goals";
import g from "./goals.module.css";

interface Props {
  goalId: string;
  path: StudyPath;
  onPath: (path: StudyPath) => void;
  /** Build (again = start over; otherwise continue what isn't finished). */
  onBuild: (again: boolean) => void;
  /** A build is being started. */
  starting: boolean;
}

const at = (topic: number, item: number) => `${topic}-${item}`;
const linkOf = (p: PathPick) => (p.kind === "course" ? `https://www.youtube.com/playlist?list=${encodeURIComponent(p.id)}` : watchUrl(p.id));

function facts(p: PathPick): string {
  return [p.channel, p.kind === "course" ? `course of ${p.count} videos` : clock(p.durationSeconds), p.views !== null && `${formatCount(p.views)} views`].filter(Boolean).join(" · ");
}

function Where({ pick }: { pick: PathPick }) {
  const titles = pick.in.map((x) => x.title).join(", ");
  if (pick.source === "mine") return <span className={g.pill} title={titles}>In your playlists</span>;
  return <span className={`${g.pill} ${g.pillNew}`}>{pick.in.length > 0 ? `Added to ${titles}` : "New, from YouTube"}</span>;
}

// The study path: stages, their topics, and for each topic the videos to watch in order, with a reason. A video plays here, and the next one
// of the path follows it. Swap uses the alternative; Add saves a new video in one of your playlists.
export function PathView({ goalId, path, onPath, onBuild, starting }: Props) {
  const [playing, setPlaying] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ topic: number; item: number } | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  // Every video of the path in order (courses open on YouTube, so they aren't in it).
  const videos = path.topics.flatMap((t, ti) => t.picks.flatMap((p, pi) => (p.kind === "video" ? [{ key: at(ti, pi), pick: p }] : [])));
  const now = videos.findIndex((v) => v.key === playing);
  const current = now >= 0 ? videos[now].pick : null;
  const courses = path.topics.reduce((n, t) => n + t.picks.filter((p) => p.kind === "course").length, 0);
  const seconds = videos.reduce((n, v) => n + v.pick.durationSeconds, 0);
  const weeks = path.hoursPerWeek ? Math.max(1, Math.round(seconds / 3600 / path.hoursPerWeek)) : null;
  const done = path.topics.filter((t) => t.state === "done").length;
  const building = path.state === "building";

  useEffect(() => {
    if (playing) stage.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [playing]);

  async function change(key: string, call: () => Promise<StudyPath | null>, failed: string) {
    setBusy(key);
    setError(null);
    try {
      const next = await call();
      if (next) onPath(next);
    } catch (e) {
      setError(errorText(e, failed));
    } finally {
      setBusy(null);
    }
  }

  const stages = [...new Set(path.topics.map((t) => t.stage))];
  return (
    <div className={g.path}>
      <section className={g.summary} aria-label="Progress">
        {building ? (
          <GearSpinner label={`${path.step ?? "Working"}…`} />
        ) : (
          <div className={g.pathHead}>
            <div>
              <strong>
                {videos.length} {videos.length === 1 ? "video" : "videos"} · {totalLength(seconds)}
                {weeks && ` · about ${weeks} ${weeks === 1 ? "week" : "weeks"} at ${path.hoursPerWeek} h a week`}
                {courses > 0 && `, plus ${courses} full ${courses === 1 ? "course" : "courses"}`}
              </strong>
              {path.outdated && <p className={g.hint}>Your goal has changed since this path was built. Build it again to use the new summary.</p>}
              {path.error && (
                <p className={g.hint} data-failed role="alert">
                  {path.error}
                </p>
              )}
            </div>
            <div className={g.actions}>
              {path.state === "stopped" && (
                <Button variant="primary" onClick={() => onBuild(false)} disabled={starting}>
                  Continue
                </Button>
              )}
              <Button onClick={() => setAsking(true)} disabled={starting}>
                Build again
              </Button>
            </div>
          </div>
        )}
        {building && (
          <p className={g.hint}>
            {path.topics.length > 0 ? `${done} of ${path.topics.length} topics done. ` : ""}This takes a few minutes. You can leave this page: it goes on without it.
          </p>
        )}
        {error && (
          <p className={g.hint} data-failed role="alert">
            {error}
          </p>
        )}
      </section>

      {current && (
        <div className={g.stage} ref={stage}>
          <Player
            video={{ videoId: current.id, title: current.title, channel: current.channel, durationSeconds: current.durationSeconds, thumbnail: current.thumbnail, embeddable: current.embeddable }}
            autoplay
            onEnded={() => videos[now + 1] && setPlaying(videos[now + 1].key)}
          />
          <div className={g.pathHead}>
            <strong>{current.title}</strong>
            <div className={g.actions}>
              <Button onClick={() => setPlaying(videos[now - 1].key)} disabled={now === 0}>
                ‹ Previous
              </Button>
              <Button onClick={() => setPlaying(videos[now + 1].key)} disabled={now === videos.length - 1}>
                Next ›
              </Button>
              <Button variant="quiet" onClick={() => setPlaying(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {stages.map((name) => (
        <section key={name} className={g.stageBlock} aria-label={name}>
          <h2>{name}</h2>
          {path.topics.map(
            (t, ti) =>
              t.stage === name && (
                <article key={ti} className={g.summary} aria-label={t.title}>
                  <div>
                    <h3>
                      {ti + 1}. {t.title}
                    </h3>
                    <p className={g.hint}>{[t.level, t.covers].filter(Boolean).join(" · ")}</p>
                  </div>
                  {t.state === "waiting" && <p className={g.hint}>{building ? "Waiting for its turn." : "Not done yet."}</p>}
                  {t.state === "failed" && (
                    <p className={g.hint} data-failed>
                      This topic failed: {t.error} {!building && "Continue tries it again."}
                    </p>
                  )}
                  {t.picks.length > 0 && (
                    <ol className={g.picks}>
                      {t.picks.map((p, pi) => {
                        const key = at(ti, pi);
                        return (
                          <li key={key} className={g.pick} aria-current={playing === key ? "true" : undefined}>
                            <span className={g.thumb}>{p.thumbnail && <img src={p.thumbnail} alt="" loading="lazy" />}</span>
                            <div className={g.pickText}>
                              {p.kind === "video" ? (
                                <button type="button" className={g.play} onClick={() => setPlaying(key)}>
                                  {p.title}
                                </button>
                              ) : (
                                <a className={g.play} href={linkOf(p)} target="_blank" rel="noreferrer">
                                  {p.title}
                                </a>
                              )}
                              <span className={g.hint}>{facts(p)}</span>
                              <span className={g.pickRow}>
                                <Where pick={p} />
                                {p.source === "youtube" && p.in.length === 0 && (
                                  <Button
                                    onClick={() => (p.kind === "course" ? void change(key, () => addPick(goalId, ti, pi), "The course couldn't be imported.") : setAdding({ topic: ti, item: pi }))}
                                    disabled={building || busy !== null}
                                  >
                                    {busy === key ? "Adding…" : p.kind === "course" ? "Import" : "Add"}
                                  </Button>
                                )}
                              </span>
                              {p.reason && <p>{p.reason}</p>}
                              {p.other && (
                                <div className={g.other}>
                                  <span>
                                    Or:{" "}
                                    <a href={linkOf(p.other)} target="_blank" rel="noreferrer">
                                      {p.other.title}
                                    </a>{" "}
                                    <span className={g.hint}>
                                      {facts(p.other)} · {p.other.source === "mine" ? "in your playlists" : "from YouTube"}
                                    </span>
                                  </span>
                                  <Button variant="quiet" onClick={() => void change(key, () => swapPick(goalId, ti, pi), "The swap failed.")} disabled={building || busy !== null} aria-label={`Swap “${p.title}”`}>
                                    Swap
                                  </Button>
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  {t.missing && <p className={g.missing}>Still missing: {t.missing}</p>}
                  {t.youtubeError && <p className={g.missing}>YouTube wasn&apos;t searched for this topic: {t.youtubeError}</p>}
                </article>
              ),
          )}
        </section>
      ))}

      <DestinationDialog
        open={adding !== null}
        onClose={() => setAdding(null)}
        title="Add this video to a playlist"
        hint="It stays in this path too."
        submit="Add"
        busyText="Adding…"
        onSubmit={async (to) => {
          if (!adding) return;
          const next = await addPick(goalId, adding.topic, adding.item, to);
          if (next) onPath(next);
        }}
      />
      <Dialog open={asking} onClose={() => setAsking(false)} title="Build the path again?">
        <div className={g.form}>
          <p>This path is replaced by a new one, with your swaps. Videos you added to playlists stay there.</p>
          <div className={g.actions}>
            <Button variant="quiet" onClick={() => setAsking(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setAsking(false);
                setPlaying(null);
                onBuild(true);
              }}
            >
              Build again
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
