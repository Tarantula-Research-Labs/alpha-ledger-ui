"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, ButtonLink, EmptyState, PageHeader } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { PinIcon, PlaylistsIcon } from "@/core/ui/icons";
import { ServerGate } from "@/features/experiments/ServerGate";
import { DestinationDialog, TextDialog } from "./PlaylistDialogs";
import { createPlaylist, errorText, importPlaylist, mergePlaylists, pinPlaylist, totalLength, usePlaylists, videoCount, type PlaylistCard } from "./playlists";
import pl from "./playlists.module.css";

function CardFace({ card }: { card: PlaylistCard }) {
  return (
    <>
      <span className={pl.thumb}>
        {card.thumbnail ? (
          <img src={card.thumbnail} alt="" loading="lazy" />
        ) : (
          <span className={pl.thumbEmpty}>
            <PlaylistsIcon />
          </span>
        )}
        {card.kind === "mine" && <span className={pl.tag}>Mine</span>}
      </span>
      <span className={pl.cardBody}>
        <strong className={pl.cardTitle}>{card.title}</strong>
        <span className={pl.cardMeta}>{card.kind === "youtube" ? card.channel : "Your playlist"}</span>
        <span className={pl.cardMeta}>
          {videoCount(card.videoCount)}
          {card.videoCount > 0 && ` · ${totalLength(card.totalSeconds)}`}
        </span>
      </span>
    </>
  );
}

// A card while you pick playlists to merge: a click picks it, and shows its place in the order.
function PickCard({ card, place, onPick }: { card: PlaylistCard; place: number; onPick: () => void }) {
  return (
    <div className={pl.cardWrap}>
      <button type="button" className={pl.card} aria-pressed={place > 0} onClick={onPick}>
        <CardFace card={card} />
      </button>
      {place > 0 && (
        <span className={pl.place} aria-hidden="true">
          {place}
        </span>
      )}
    </div>
  );
}

function Card({ card, onPin, pinning }: { card: PlaylistCard; onPin: () => void; pinning: boolean }) {
  const pinned = card.pinnedAt !== null;
  return (
    <div className={pl.cardWrap}>
      <Link href={`/playlists/${encodeURIComponent(card.id)}`} className={pl.card}>
        <CardFace card={card} />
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
    </div>
  );
}

// Every playlist as a card; click one to open its videos. Add a YouTube playlist by link, or make your own. Merge moves the videos
// of several playlists into one of your own; Sort asks a model to group videos by topic; History lists all of that, and can undo it.
export function PlaylistsPage() {
  const { cards, loading, error, reload, added, changed } = usePlaylists();
  const [adding, setAdding] = useState(false);
  const [making, setMaking] = useState(false);
  const [pinning, setPinning] = useState<string | null>(null); // the playlist whose pin is being saved
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const [picked, setPicked] = useState<string[] | null>(null); // the playlists to merge, in the order you picked them; null when you aren't merging
  const [merging, setMerging] = useState(false);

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
      <Button variant="primary" onClick={() => setAdding(true)}>
        Add playlist
      </Button>
      <Button onClick={() => setMaking(true)}>New playlist</Button>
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
        ) : cards && cards.length === 0 ? (
          <EmptyState
            title="No playlists yet"
            action={
              <div className={pl.actions}>
                <Button variant="primary" onClick={() => setAdding(true)}>
                  Add a playlist
                </Button>
                <Button onClick={() => setMaking(true)}>New playlist</Button>
              </div>
            }
          >
            <p>Paste the link of a public or unlisted YouTube playlist and it appears here with its name and videos. Or make a playlist of your own and add single videos to it.</p>
          </EmptyState>
        ) : (
          <ul className={pl.grid}>
            {(cards ?? []).map((c) => (
              <li key={c.id}>
                {picked ? (
                  <PickCard card={c} place={picked.indexOf(c.id) + 1} onPick={() => setPicked(picked.includes(c.id) ? picked.filter((id) => id !== c.id) : [...picked, c.id])} />
                ) : (
                  <Card card={c} onPin={() => void togglePin(c)} pinning={pinning === c.id} />
                )}
              </li>
            ))}
          </ul>
        )}
      </ServerGate>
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
