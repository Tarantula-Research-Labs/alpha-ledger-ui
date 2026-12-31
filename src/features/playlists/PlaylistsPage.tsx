"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { readRemembered, writeRemembered } from "@/core/remember";
import { Button, ButtonLink, EmptyState, PageHeader } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { PinIcon, PlaylistsIcon } from "@/core/ui/icons";
import { formatDateTime } from "@/core/format";
import { ServerGate } from "@/features/experiments/ServerGate";
import { useGoals, type GoalCard } from "@/features/goals/goals";
import { AddVideoDialog } from "./AddVideoDialog";
import { TextDialog } from "./PlaylistDialogs";
import { createPlaylist, errorText, importPlaylist, pinPlaylist, totalLength, usePlaylists, videoCount, type PlaylistCard } from "./playlists";
import pl from "./playlists.module.css";

// The page's four sections. A pinned playlist is only in Pinned, whichever kind it is. The goal-based one has the playlists made from your goals,
// and the goals whose study path isn't a playlist yet.
type SectionId = "pinned" | "mine" | "imported" | "goals";
const SECTIONS: { id: SectionId; title: string; /** For the button on a phone. */ short?: string; empty: string }[] = [
  { id: "pinned", title: "Pinned", empty: "Pin a playlist and it moves here." },
  { id: "mine", title: "Self-created", empty: "Make a playlist of your own, then add videos to it." },
  { id: "imported", title: "Imported", empty: "Paste the link of a public or unlisted YouTube playlist to add it." },
  { id: "goals", title: "Systematic and Organized Learning (Goal Based)", short: "Goal Based", empty: "Tell a model what you want to master, and it asks what it needs to know to plan your study." },
];
const SECTION_KEY = "playlists.section";
const sectionOf = (c: PlaylistCard): SectionId => (c.pinnedAt !== null ? "pinned" : c.goalId !== null ? "goals" : c.kind === "mine" ? "mine" : "imported");

const watchedText = (goal: GoalCard | undefined) => goal?.progress && `${goal.progress.replace("/", " of ")} watched`;

function RowFace({ card, goal }: { card: PlaylistCard; goal?: GoalCard }) {
  const about = [
    card.pinnedAt !== null && (card.goalId !== null ? "Goal Based" : card.kind === "mine" ? "Self-created" : "Imported"),
    card.kind === "youtube" && card.channel,
    videoCount(card.videoCount),
    card.videoCount > 0 && totalLength(card.totalSeconds),
    watchedText(goal),
  ];
  return (
    <>
      <span className={pl.thumb}>{card.thumbnail ? <img src={card.thumbnail} alt="" loading="lazy" /> : <PlaylistsIcon />}</span>
      <span className={pl.vtext}>
        <strong className={pl.cardTitle}>{card.title}</strong>
        <span className={pl.cardMeta}>{about.filter(Boolean).join(" · ")}</span>
      </span>
    </>
  );
}

function Row({ card, goal, onPin, pinning }: { card: PlaylistCard; /** The goal it was made from. */ goal?: GoalCard; onPin: () => void; pinning: boolean }) {
  const pinned = card.pinnedAt !== null;
  return (
    <li className={pl.row}>
      <Link href={`/playlists/${encodeURIComponent(card.id)}`} className={pl.rowMain}>
        <RowFace card={card} goal={goal} />
      </Link>
      <button
        type="button"
        className={pl.pin}
        aria-pressed={pinned}
        aria-label={`Pin “${card.title}”`}
        title={pinned ? "Unpin" : "Pin to the top"}
        onClick={onPin}
        disabled={pinning}
      >
        <PinIcon filled={pinned} />
      </button>
    </li>
  );
}

const PATH_STATE = { building: "Building the path…", ready: "Study path ready", stopped: "Path not finished" };

function GoalRow({ goal }: { goal: GoalCard }) {
  return (
    <li className={pl.row}>
      <Link href={`/playlists/goals/${goal.id}`} className={`${pl.rowMain} ${pl.goalRow}`}>
        <span className={pl.vtext}>
          <strong className={pl.cardTitle}>{goal.title}</strong>
          <span className={pl.cardMeta}>
            {goal.path === "ready" && goal.progress ? `Not finalized · ${watchedText(goal)}` : goal.path ? PATH_STATE[goal.path] : goal.state === "ready" ? "Ready to build" : "Questions to answer"} · {formatDateTime(goal.updatedAt)}
          </span>
        </span>
      </Link>
    </li>
  );
}

// Every playlist, in four sections side by side: Pinned, Self-created, Imported and goal-based learning (on a phone, four buttons switch between them).
// Click one to open its videos. Add video asks Gemini and ChatGPT which playlist a new video belongs in. Add a YouTube playlist by link,
// or make your own. History lists every video you moved, and can undo it.
export function PlaylistsPage() {
  const { cards, loading, error, reload, added, changed } = usePlaylists();
  const { goals, error: goalsError, reload: reloadGoals } = useGoals();
  const [addingVideo, setAddingVideo] = useState(false);
  const [adding, setAdding] = useState(false);
  const [making, setMaking] = useState(false);
  const [pinning, setPinning] = useState<string | null>(null); // the playlist whose pin is being saved
  const [pinError, setPinError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<SectionId | null>(null); // the section open on a phone; null until you pick one

  useEffect(() => {
    const saved = readRemembered<SectionId>(SECTION_KEY);
    if (SECTIONS.some((s) => s.id === saved)) setChosen(saved);
  }, []);

  const inSection = (id: SectionId) => (cards ?? []).filter((c) => sectionOf(c) === id);
  // A goal shows here itself until its path is a playlist; then the playlist takes its place.
  const openGoals = (goals ?? []).filter((x) => !(cards ?? []).some((c) => c.goalId === x.id));
  const countOf = (id: SectionId) => inSection(id).length + (id === "goals" ? openGoals.length : 0);
  const open: SectionId = chosen ?? (inSection("pinned").length > 0 ? "pinned" : "mine");

  async function togglePin(card: PlaylistCard) {
    setPinning(card.id);
    setPinError(null);
    try {
      changed(await pinPlaylist(card.id, card.pinnedAt === null));
    } catch (e) {
      setPinError(errorText(e, "Couldn't save the pin. Try again."));
    } finally {
      setPinning(null);
    }
  }

  const actions = (
    <div className={pl.actions}>
      {pinError && (
        <span className={pl.note} data-failed role="alert">
          {pinError}
        </span>
      )}
      {cards && (
        <Button variant="primary" onClick={() => setAddingVideo(true)}>
          Add video
        </Button>
      )}
      <ButtonLink href="/playlists/history">History</ButtonLink>
    </div>
  );

  const ADD: Record<SectionId, ReactNode> = {
    pinned: null,
    mine: <Button onClick={() => setMaking(true)}>New playlist</Button>,
    imported: <Button onClick={() => setAdding(true)}>Add playlist</Button>,
    goals: <ButtonLink href="/playlists/goals/new">New goal</ButtonLink>,
  };

  return (
    <div className={pl.page}>
      <PageHeader title="Playlists" sub="Your YouTube study playlists in one place, apart from everything else on YouTube." actions={actions} />
      <ServerGate>
        {loading ? (
          <GearSpinner label="Loading your playlists…" />
        ) : error ? (
          <EmptyState title="The playlists couldn't be loaded." action={<Button onClick={() => void reload()}>Try again</Button>}>
            <p>{error}</p>
          </EmptyState>
        ) : (
          <>
            <div className={pl.sections} role="group" aria-label="Section to show">
              {SECTIONS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={open === s.id}
                  onClick={() => {
                    setChosen(s.id);
                    writeRemembered(SECTION_KEY, s.id);
                  }}
                >
                  {s.short ?? s.title} <span>{countOf(s.id)}</span>
                </button>
              ))}
            </div>
            <div className={pl.panels}>
              {SECTIONS.map((s) => (
                <section key={s.id} className={pl.panel} data-open={open === s.id || undefined} aria-label={s.title}>
                  <div className={pl.panelHead}>
                    <h2>
                      {s.title} <span>{countOf(s.id)}</span>
                    </h2>
                    {ADD[s.id]}
                  </div>
                  {s.id === "goals" && goalsError ? (
                    <div className={pl.panelEmpty}>
                      <p>{goalsError}</p>
                      <Button onClick={() => void reloadGoals()}>Try again</Button>
                    </div>
                  ) : countOf(s.id) === 0 ? (
                    <p className={pl.panelEmpty}>{s.empty}</p>
                  ) : (
                    <ul className={pl.rows}>
                      {s.id === "goals" && openGoals.map((goal) => <GoalRow key={goal.id} goal={goal} />)}
                      {inSection(s.id).map((c) => (
                        <Row key={c.id} card={c} goal={goals?.find((x) => x.id === c.goalId)} onPin={() => void togglePin(c)} pinning={pinning === c.id} />
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          </>
        )}
      </ServerGate>
      <AddVideoDialog open={addingVideo} onClose={() => setAddingVideo(false)} cards={cards ?? []} onSaved={added} />
      <TextDialog
        open={adding}
        onClose={() => setAdding(false)}
        title="Add a YouTube playlist"
        label="Playlist link"
        placeholder="https://www.youtube.com/playlist?list=…"
        hint="Public or unlisted playlists only. The name, channel and videos come from YouTube."
        submit="Add playlist"
        busyText="Reading the playlist…"
        onSubmit={async (url) => added(await importPlaylist(url))}
      />
      <TextDialog
        open={making}
        onClose={() => setMaking(false)}
        title="New playlist"
        label="Name"
        placeholder="e.g. Stochastic calculus, to watch"
        hint="A playlist of your own. Open it afterwards and add single videos by link."
        submit="Create"
        busyText="Creating…"
        onSubmit={async (title) => added(await createPlaylist(title))}
      />
    </div>
  );
}
