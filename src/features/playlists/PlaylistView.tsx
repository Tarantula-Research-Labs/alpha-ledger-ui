"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, ButtonLink, Dialog, EmptyState, PageHeader } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { ServerGate } from "@/features/experiments/ServerGate";
import { VideoPanel, type VideoTab } from "@/features/videos/VideoPanel";
import type { PlayerControl } from "@/features/videos/videos";
import { DestinationDialog, TextDialog } from "./PlaylistDialogs";
import { Player } from "./Player";
import { addVideo, clock, errorText, moveVideos, pinPlaylist, refreshPlaylist, removePlaylist, removeVideo, renamePlaylist, totalLength, usePlaylist, videoCount, watchUrl } from "./playlists";
import pl from "./playlists.module.css";

const TABS = [
  { id: "videos", label: "Videos" },
  { id: "ask", label: "Ask" },
  { id: "transcript", label: "Transcript" },
] as const;

// One playlist: the player and the video that is open on one side; on the other the list of videos, or questions about the open video, or its transcript.
// The open video is in the address bar (?v=), so a refresh keeps your place. When a video ends, the next one starts.
// Any playlist can be pinned and renamed. A YouTube playlist can be refreshed; one of your own can have videos added and taken out.
// Select picks videos to move into one of your own playlists (History can undo it).
export function PlaylistView({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const { playlist, loading, error, reload, set } = usePlaylist(id);

  const [autoplay, setAutoplay] = useState(false); // false until you pick a video (or one finishes): a page that has just opened waits for Play
  const [refreshing, setRefreshing] = useState(false);
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [pinning, setPinning] = useState(false);
  const [addingVideo, setAddingVideo] = useState(false);
  const [selected, setSelected] = useState<Set<string> | null>(null); // the ticked videos; null when you aren't selecting
  const [moving, setMoving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [tab, setTab] = useState<"videos" | VideoTab>("videos");
  const [panel, setPanel] = useState<VideoTab | null>(null); // the last of Ask and Transcript: it stays there, hidden, so an answer on its way isn't lost
  const player = useRef<PlayerControl | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => void (noteTimer.current && clearTimeout(noteTimer.current)), []);

  const videos = playlist?.videos ?? [];
  const wanted = params.get("v");
  const index = Math.max(0, videos.findIndex((v) => v.videoId === wanted));
  const current = videos[index] ?? null;

  // Keep the open video in view in the list (it moves on by itself when one ends).
  useEffect(() => {
    const l = list.current;
    const row = l?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!l || !row) return;
    if (row.offsetTop < l.scrollTop || row.offsetTop + row.offsetHeight > l.scrollTop + l.clientHeight) {
      l.scrollTop = row.offsetTop - l.clientHeight / 2 + row.offsetHeight / 2;
    }
  }, [current?.videoId]);

  function open(videoId: string) {
    setAutoplay(true);
    if (videoId === current?.videoId) return;
    router.replace(`/playlists/${encodeURIComponent(id)}?v=${encodeURIComponent(videoId)}`, { scroll: false });
  }

  // A click on the list, or Previous / Next: on a narrow screen, bring the player into view too.
  function pick(videoId: string) {
    open(videoId);
    if (window.matchMedia("(max-width: 1100px)").matches) stage.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function ended() {
    const next = videos[index + 1];
    if (next) open(next.videoId);
  }

  async function refresh() {
    setRefreshing(true);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    try {
      const r = await refreshPlaylist(id);
      set(r.playlist);
      setNote({ text: r.added === 0 && r.removed === 0 ? "Up to date" : `${r.added} new, ${r.removed} removed`, failed: false });
      noteTimer.current = setTimeout(() => setNote(null), 10_000);
    } catch (e) {
      setNote({ text: errorText(e, "The refresh failed."), failed: true });
    } finally {
      setRefreshing(false);
    }
  }

  async function togglePin() {
    if (!playlist) return;
    setPinning(true);
    try {
      const card = await pinPlaylist(id, playlist.pinnedAt === null);
      set((p) => p && { ...p, ...card });
    } catch (e) {
      setNote({ text: errorText(e, "Couldn't save the pin."), failed: true });
    } finally {
      setPinning(false);
    }
  }

  async function takeOut(videoId: string) {
    try {
      set(await removeVideo(id, videoId));
    } catch (e) {
      setNote({ text: errorText(e, "Couldn't remove the video."), failed: true });
    }
  }

  function tick(videoId: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (!next.delete(videoId)) next.add(videoId);
      return next;
    });
  }

  async function confirmRemove() {
    setRemoveBusy(true);
    try {
      await removePlaylist(id);
      router.push("/playlists");
    } catch (e) {
      setRemoveError(errorText(e, "Couldn't remove the playlist."));
      setRemoveBusy(false);
    }
  }

  const mine = playlist?.kind === "mine";
  const back = { href: "/playlists", label: "All playlists" };

  if (!playlist) {
    return (
      <div className={pl.page}>
        <PageHeader title="Playlist" back={back} />
        <ServerGate>
          {loading ? (
            <GearSpinner label="Loading the playlist…" />
          ) : error?.missing ? (
            <EmptyState title="This playlist isn't here" action={<ButtonLink href="/playlists">All playlists</ButtonLink>}>
              <p>It may have been removed.</p>
            </EmptyState>
          ) : (
            <EmptyState title="The playlist couldn't be loaded." action={<Button onClick={() => void reload()}>Try again</Button>}>
              <p>{error?.message}</p>
            </EmptyState>
          )}
        </ServerGate>
      </div>
    );
  }

  const actions = (
    <div className={pl.actions}>
      {note && (
        <span className={pl.note} data-failed={note.failed || undefined} role="status">
          {note.text}
        </span>
      )}
      {playlist.goalId ? (
        <ButtonLink href={`/playlists/goals/${playlist.goalId}`}>Study path and chat</ButtonLink>
      ) : mine ? (
        <Button variant="primary" onClick={() => setAddingVideo(true)}>
          Add video
        </Button>
      ) : (
        <Button variant="primary" onClick={() => void refresh()} disabled={refreshing}>
          {refreshing ? "Refreshing…" : "Refresh"}
        </Button>
      )}
      <Button onClick={() => void togglePin()} disabled={pinning}>
        {playlist.pinnedAt ? "Unpin" : "Pin"}
      </Button>
      <Button onClick={() => setRenaming(true)}>Rename</Button>
      <Button
        variant="quiet"
        onClick={() => {
          setRemoveError(null);
          setRemoving(true);
        }}
      >
        Remove
      </Button>
    </div>
  );

  return (
    <div className={pl.page}>
      <PageHeader
        title={playlist.title}
        back={back}
        sub={`${playlist.goalId ? "From your goal" : mine ? "Your playlist" : playlist.channel} · ${videoCount(playlist.videoCount)}${playlist.videoCount > 0 ? ` · ${totalLength(playlist.totalSeconds)}` : ""}`}
        actions={actions}
      />
      <ServerGate>
        {!current ? (
          <EmptyState
            title="No videos in this playlist"
            action={mine ? <Button variant="primary" onClick={() => setAddingVideo(true)}>Add a video</Button> : undefined}
          >
            <p>{mine ? "Paste the link of a YouTube video to add it." : "YouTube returned none, or you moved them all out. Refresh looks for new ones."}</p>
          </EmptyState>
        ) : (
          <div className={pl.view}>
            <div className={pl.stage} ref={stage}>
              <Player video={current} playlistId={mine ? undefined : playlist.id} autoplay={autoplay} onEnded={ended} control={player} />
              <div className={pl.nowPlaying}>
                <h2>{current.title}</h2>
                <p>
                  {current.channel} · {clock(current.durationSeconds)}
                </p>
                <div className={pl.nowActions}>
                  <Button onClick={() => pick(videos[index - 1].videoId)} disabled={index === 0}>
                    ‹ Previous
                  </Button>
                  <Button onClick={() => pick(videos[index + 1].videoId)} disabled={index === videos.length - 1}>
                    Next ›
                  </Button>
                  <a className={pl.openLink} href={watchUrl(current.videoId, mine ? undefined : playlist.id)} target="_blank" rel="noreferrer">
                    Open on YouTube
                  </a>
                </div>
              </div>
            </div>
            <aside className={pl.listPane} aria-label="Videos" data-tab={tab}>
              <div className={pl.tabs} role="group" aria-label="Beside the video">
                {TABS.map((t) => (
                  <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => {
                      setTab(t.id);
                      if (t.id !== "videos") setPanel(t.id);
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {panel && (
                <div className={pl.sideBox} hidden={tab === "videos"}>
                  <VideoPanel key={current.videoId} video={current} tab={panel} player={player} />
                </div>
              )}
              <div className={pl.listHead} hidden={tab !== "videos"}>
                {selected ? (
                  <>
                    <label className={pl.all}>
                      <input
                        type="checkbox"
                        checked={selected.size === videos.length}
                        onChange={(e) => setSelected(new Set(e.target.checked ? videos.map((v) => v.videoId) : []))}
                      />
                      {selected.size} selected
                    </label>
                    <Button variant="primary" onClick={() => setMoving(true)} disabled={selected.size === 0}>
                      Move to…
                    </Button>
                    <Button variant="quiet" onClick={() => setSelected(null)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <>
                    <span>
                      {videoCount(videos.length)} · {totalLength(playlist.totalSeconds)}
                    </span>
                    <Button onClick={() => setSelected(new Set())}>Select</Button>
                  </>
                )}
              </div>
              <ol className={pl.videoList} ref={list} hidden={tab !== "videos"}>
                {videos.map((v, i) => (
                  <li key={v.videoId} className={pl.videoItem}>
                    <button
                      type="button"
                      className={pl.videoRow}
                      aria-current={v.videoId === current.videoId ? "true" : undefined}
                      aria-pressed={selected ? selected.has(v.videoId) : undefined}
                      onClick={() => (selected ? tick(v.videoId) : pick(v.videoId))}
                    >
                      <span className={pl.num}>{selected ? <input type="checkbox" checked={selected.has(v.videoId)} readOnly tabIndex={-1} aria-hidden="true" /> : i + 1}</span>
                      <span className={pl.vthumb}>
                        {v.thumbnail && <img src={v.thumbnail} alt="" loading="lazy" />}
                        <span className={pl.len}>{clock(v.durationSeconds)}</span>
                      </span>
                      <span className={pl.vtext}>
                        <span className={pl.vtitle}>{v.title}</span>
                        <span className={pl.vmeta}>
                          {v.channel}
                          {!v.embeddable && " · YouTube only"}
                        </span>
                      </span>
                    </button>
                    {mine && !selected && (
                      <button type="button" className={pl.vremove} aria-label={`Take “${v.title}” out of this playlist`} title="Take out of this playlist" onClick={() => void takeOut(v.videoId)}>
                        ×
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            </aside>
          </div>
        )}
      </ServerGate>
      <TextDialog
        open={addingVideo}
        onClose={() => setAddingVideo(false)}
        title="Add a video"
        label="Video link"
        placeholder="https://www.youtube.com/watch?v=…"
        hint="It goes to the end of this playlist."
        submit="Add video"
        busyText="Adding…"
        onSubmit={async (url) => set(await addVideo(id, url))}
      />
      <TextDialog
        open={renaming}
        onClose={() => setRenaming(false)}
        title="Rename playlist"
        label="Name"
        initial={playlist.title}
        hint={mine ? undefined : `Refresh keeps your name. On YouTube it is “${playlist.youtubeTitle ?? playlist.title}”.`}
        submit="Save"
        busyText="Saving…"
        onSubmit={async (title) => {
          const card = await renamePlaylist(id, title);
          set((p) => p && { ...p, ...card });
        }}
      />
      <DestinationDialog
        open={moving}
        onClose={() => setMoving(false)}
        title={`Move ${videoCount(selected?.size ?? 0)}`}
        hint={mine ? "They go to the end of that playlist. History can put them back." : "They go to the end of that playlist and stay out of this one after a Refresh. History can put them back."}
        except={id}
        submit="Move"
        busyText="Moving…"
        onSubmit={async (to) => {
          const out = selected ?? new Set<string>();
          const r = await moveVideos(id, [...out], to);
          const card = r.cards.find((c) => c.id === id);
          if (current && out.has(current.videoId)) setAutoplay(false); // the open video left: the next one waits for Play
          set((p) => p && { ...p, ...card, videos: p.videos.filter((v) => !out.has(v.videoId)) });
          setSelected(null);
          setNote({ text: `${videoCount(r.action.videos)} moved to “${r.action.to[0]}”`, failed: false });
        }}
      />
      <Dialog open={removing} onClose={() => !removeBusy && setRemoving(false)} title="Remove this playlist?">
        <div className={pl.form}>
          <p>
            <strong>{playlist.title}</strong> will disappear from Playlists.{" "}
            {mine ? "Its videos stay in storage, but a playlist of your own can't be brought back from the app." : "Its list stays in storage, and adding the same link again brings it back."}
          </p>
          {removeError && (
            <p className={pl.hint} data-failed role="alert">
              {removeError}
            </p>
          )}
          <div className={pl.dialogActions}>
            <Button variant="quiet" onClick={() => setRemoving(false)} disabled={removeBusy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void confirmRemove()} disabled={removeBusy}>
              {removeBusy ? "Removing…" : "Remove"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
