"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { readRemembered, writeRemembered } from "@/core/remember";
import { Button, ButtonLink, EmptyState, PageHeader } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { PinIcon, PlaylistsIcon } from "@/core/ui/icons";
import { ServerGate } from "@/features/experiments/ServerGate";
import { AddVideoDialog } from "./AddVideoDialog";
import { DestinationDialog, TextDialog } from "./PlaylistDialogs";
import { createPlaylist, errorText, importPlaylist, mergePlaylists, pinPlaylist, totalLength, usePlaylists, videoCount, type PlaylistCard } from "./playlists";
import pl from "./playlists.module.css";

// The page's four sections. A pinned playlist is only in Pinned, whichever kind it is. Nothing goes in the goal-based one yet: Luv will
// decide what belongs there (sectionOf is the place to say so).
type SectionId = "pinned" | "mine" | "imported" | "goals";
const SECTIONS: { id: SectionId; title: string; /** For the button on a phone. */ short?: string; empty: string }[] = [
  { id: "pinned", title: "Pinned", empty: "Pin a playlist and it moves here." },
  { id: "mine", title: "Self-created", empty: "Make a playlist of your own, then add videos to it." },
  { id: "imported", title: "Imported", empty: "Paste the link of a public or unlisted YouTube playlist to add it." },
  { id: "goals", title: "Systematic and Organized Learning (Goal Based)", short: "Goal Based", empty: "Nothing here yet." },
];
const SECTION_KEY = "playlists.section";
const sectionOf = (c: PlaylistCard): SectionId => (c.pinnedAt !== null ? "pinned" : c.kind === "mine" ? "mine" : "imported");

function RowFace({ card }: { card: PlaylistCard }) {
  const about = [
    card.pinnedAt !== null && (card.kind === "mine" ? "Self-created" : "Imported"),
    card.kind === "youtube" && card.channel,
    videoCount(card.videoCount),
    card.videoCount > 0 && totalLength(card.totalSeconds),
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

// A playlist while you pick the ones to merge: a click picks it, and shows its place in the order.
function PickRow({ card, place, onPick }: { card: PlaylistCard; place: number; onPick: () => void }) {
  return (
    <li className={pl.row}>
      <button type="button" className={pl.rowMain} aria-pressed={place > 0} onClick={onPick}>
        <RowFace card={card} />
      </button>
      {place > 0 && (
        <span className={pl.place} aria-hidden="true">
          {place}
        </span>
      )}
    </li>
  );
}

function Row({ card, onPin, pinning }: { card: PlaylistCard; onPin: () => void; pinning: boolean }) {
  const pinned = card.pinnedAt !== null;
  return (
    <li className={pl.row}>
      <Link href={`/playlists/${encodeURIComponent(card.id)}`} className={pl.rowMain}>
        <RowFace card={card} />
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

// Every playlist, in four sections side by side: Pinned, Self-created, Imported and goal-based learning (on a phone, four buttons switch between them).
// Click one to open its videos. Add video asks Gemini and ChatGPT which playlist a new video belongs in. Add a YouTube playlist by link,
// or make your own. Merge moves the videos
// of several playlists into one of your own; Sort asks a model to group videos by topic; History lists all of that, and can undo it.
export function PlaylistsPage() {
  const { cards, loading, error, reload, added, changed } = usePlaylists();
  const [addingVideo, setAddingVideo] = useState(false);
  const [adding, setAdding] = useState(false);
  const [making, setMaking] = useState(false);
  const [pinning, setPinning] = useState<string | null>(null); // the playlist whose pin is being saved
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const [picked, setPicked] = useState<string[] | null>(null); // the playlists to merge, in the order you picked them; null when you aren't merging
  const [merging, setMerging] = useState(false);
  const [chosen, setChosen] = useState<SectionId | null>(null); // the section open on a phone; null until you pick one

  useEffect(() => {
    const saved = readRemembered<SectionId>(SECTION_KEY);
    if (SECTIONS.some((s) => s.id === saved)) setChosen(saved);
  }, []);

  const inSection = (id: SectionId) => (cards ?? []).filter((c) => sectionOf(c) === id);
  const open: SectionId = chosen ?? (inSection("pinned").length > 0 ? "pinned" : "mine");

  async function togglePin(card: PlaylistCard) {
    setPinning(card.id);
    setNote(null);
    try {
      changed(await pinPlaylist(card.id, card.pinnedAt === null));
    } catch (e) {
      setNote({ text: errorText(e, "Couldn't save the pin. Try again."), failed: true });
    } finally {
      setPinning(null);
    }
  }

  const actions = picked ? (
    <div className={pl.actions}>
      <span className={pl.note} role="status">
        {picked.length === 0 ? "Click the playlists to merge, in the order you want" : `${picked.length} picked`}
      </span>
      <Button variant="primary" onClick={() => setMerging(true)} disabled={picked.length === 0}>
        Merge into…
      </Button>
      <Button variant="quiet" onClick={() => setPicked(null)}>
        Cancel
      </Button>
    </div>
  ) : (
    <div className={pl.actions}>
      {note && (
        <span className={pl.note} data-failed={note.failed || undefined} role={note.failed ? "alert" : "status"}>
          {note.text}
        </span>
      )}
      {cards && (
        <Button variant="primary" onClick={() => setAddingVideo(true)}>
          Add video
        </Button>
      )}
      {cards && cards.length > 0 && (
        <Button
          onClick={() => {
            setNote(null);
            setPicked([]);
          }}
        >
          Merge
        </Button>
      )}
      {cards && cards.length > 0 && <ButtonLink href="/playlists/sort">Sort with AI</ButtonLink>}
      <ButtonLink href="/playlists/history">History</ButtonLink>
    </div>
  );

  const ADD: Record<SectionId, ReactNode> = {
    pinned: null,
    mine: <Button onClick={() => setMaking(true)}>New playlist</Button>,
    imported: <Button onClick={() => setAdding(true)}>Add playlist</Button>,
    goals: null,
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
                  {s.short ?? s.title} <span>{inSection(s.id).length}</span>
                </button>
              ))}
            </div>
            <div className={pl.panels}>
              {SECTIONS.map((s) => (
                <section key={s.id} className={pl.panel} data-open={open === s.id || undefined} aria-label={s.title}>
                  <div className={pl.panelHead}>
                    <h2>
                      {s.title} <span>{inSection(s.id).length}</span>
                    </h2>
                    {!picked && ADD[s.id]}
                  </div>
                  {inSection(s.id).length === 0 ? (
                    <p className={pl.panelEmpty}>{s.empty}</p>
                  ) : (
                    <ul className={pl.rows}>
                      {inSection(s.id).map((c) =>
                        picked ? (
                          <PickRow
                            key={c.id}
                            card={c}
                            place={picked.indexOf(c.id) + 1}
                            onPick={() => setPicked(picked.includes(c.id) ? picked.filter((id) => id !== c.id) : [...picked, c.id])}
                          />
                        ) : (
                          <Row key={c.id} card={c} onPin={() => void togglePin(c)} pinning={pinning === c.id} />
                        ),
                      )}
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
      <DestinationDialog
        open={merging}
        onClose={() => setMerging(false)}
        title={`Merge ${picked?.length ?? 0} ${picked?.length === 1 ? "playlist" : "playlists"}`}
        hint="Every video moves there; one that is in several playlists appears once. The emptied playlists stay until you remove them. History can put everything back."
        except={picked?.length === 1 ? picked[0] : undefined}
        submit="Merge"
        busyText="Merging…"
        onSubmit={async (to) => {
          const r = await mergePlaylists(picked ?? [], to);
          setPicked(null);
          setNote({ text: `${videoCount(r.action.videos)} moved to “${r.action.to[0]}”`, failed: false });
          await reload();
        }}
      />
    </div>
  );
}
