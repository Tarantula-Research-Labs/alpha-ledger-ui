"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { Button, inputClass } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { Composer } from "@/features/chats/Composer";
import { Messages } from "@/features/chats/Messages";
import { askVideo, asText, createTranscript, errorText, getVideo, linkTimes, newVideoChat, pasteTranscript, timeOf, type PlayerControl, type Transcript, type TranscriptState, type VideoMessage, type VideoRef } from "./videos";
import { useModelPick } from "./useModelPick";
import v from "./videos.module.css";

export type VideoTab = "ask" | "transcript";

interface Props {
  video: VideoRef;
  tab: VideoTab;
  /** The player beside it, to jump to a time and to tell the model where the video is. */
  player: RefObject<PlayerControl | null>;
}

// Beside the player: questions about the open video, or its transcript. Both start with making the transcript, which is done once per video.
// A time, in an answer or in the transcript, moves the player there. Give it the video's id as `key`, so another video starts clean.
export function VideoPanel({ video, tab, player }: Props) {
  const id = video.videoId;
  const [state, setState] = useState<TranscriptState | null>(null); // null = loading
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [messages, setMessages] = useState<VideoMessage[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [waiting, setWaiting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null); // about the transcript
  const [askError, setAskError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const pick = useModelPick("videos.model");
  const gone = useRef(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const r = await getVideo(id);
      if (gone.current) return;
      setTranscript(r.transcript);
      setMessages(r.messages);
      setState(r.state);
    } catch (e) {
      if (!gone.current) setLoadError(errorText(e, "This couldn't be loaded."));
    }
  }, [id]);

  useEffect(() => {
    gone.current = false;
    void load();
    return () => {
      gone.current = true;
    };
  }, [load]);

  async function make(call: () => ReturnType<typeof createTranscript>, failed: string) {
    setMaking(true);
    setError(null);
    try {
      const r = await call();
      setTranscript(r.transcript);
      setState(r.state);
      if (r.state === "ready") {
        setPasting(false);
        setPasted("");
      }
    } catch (e) {
      setError(errorText(e, failed));
    } finally {
      setMaking(false);
    }
  }

  async function ask(question: string): Promise<boolean> {
    setWaiting(question);
    setAskError(null);
    try {
      setMessages(await askVideo(id, question, pick.model, player.current?.now() ?? null));
      return true;
    } catch (e) {
      setAskError(errorText(e, "The question couldn't be sent."));
      return false;
    } finally {
      setWaiting(null);
    }
  }

  async function startOver() {
    setAskError(null);
    try {
      await newVideoChat(id);
      setMessages([]);
    } catch (e) {
      setAskError(errorText(e, "A new chat couldn't be started."));
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(asText(video, transcript!));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("The browser didn't allow copying.");
    }
  }

  // A time in an answer is a link to that place on YouTube: move the player here instead, if there is one.
  function jump(e: MouseEvent) {
    const link = (e.target as HTMLElement).closest("a");
    const at = link?.href.match(/[?&]t=(\d+)s$/);
    if (!link || !at || !link.href.includes(`v=${id}`) || !player.current) return;
    e.preventDefault();
    player.current.seek(Number(at[1]));
  }

  const alert = error && (
    <p className={v.hint} data-failed role="alert">
      {error}
    </p>
  );

  if (loadError) {
    return (
      <div className={v.start}>
        <p>{loadError}</p>
        <Button onClick={() => void load()}>Try again</Button>
      </div>
    );
  }
  if (state === null) return <div className={v.start}><GearSpinner label="Loading…" /></div>;

  if (pasting || !transcript) {
    return (
      <div className={v.start}>
        {making && !pasting ? (
          <GearSpinner label="Creating the transcript… a long video can take a minute or two." />
        ) : pasting ? (
          <form
            className={v.paste}
            onSubmit={(e) => {
              e.preventDefault();
              void make(() => pasteTranscript(video, pasted), "The transcript couldn't be saved.");
            }}
          >
            <label>
              Paste the transcript
              <textarea className={inputClass} rows={10} value={pasted} onChange={(e) => setPasted(e.target.value)} disabled={making} placeholder={"0:00\nWelcome to…"} />
            </label>
            <p className={v.hint}>On YouTube: open the video&apos;s description, click Show transcript, and copy all of it. The times are kept.</p>
            <div className={v.row}>
              <Button variant="quiet" onClick={() => setPasting(false)} disabled={making}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={making || !pasted.trim()}>
                {making ? "Saving…" : "Save transcript"}
              </Button>
            </div>
          </form>
        ) : (
          <>
            <p>
              {state === "unavailable"
                ? "This video has no captions, so its transcript can't be created. If you have one, paste it."
                : state === "working"
                  ? "The transcript is still being prepared. Go on in a moment; it isn't charged twice."
                  : "To ask about this video, create its transcript first. It is made from the video's captions, once, and then kept."}
            </p>
            <div className={v.row}>
              {state !== "unavailable" && (
                <Button variant="primary" onClick={() => void make(() => createTranscript(video), "The transcript couldn't be created.")}>
                  {state === "working" ? "Go on" : "Create transcript"}
                </Button>
              )}
              <Button onClick={() => setPasting(true)}>Paste it instead</Button>
            </div>
          </>
        )}
        {alert}
      </div>
    );
  }

  if (tab === "transcript") {
    return (
      <div className={v.panel}>
        <div className={v.bar}>
          <span className={v.hint}>{transcript.source === "pasted" ? "Pasted by you" : "From the video's captions"}</span>
          <Button onClick={() => setPasting(true)}>Replace</Button>
          <Button onClick={() => void copy()}>{copied ? "Copied" : "Copy transcript"}</Button>
        </div>
        {alert}
        <ol className={v.lines}>
          {transcript.lines.map((x, i) => (
            <li key={i}>
              {x.at !== null &&
                (
                  <a className={v.time} href={`https://www.youtube.com/watch?v=${id}&t=${x.at}s`} target="_blank" rel="noreferrer" onClick={jump}>
                    {timeOf(x.at)}
                  </a>
                )}
              <span>{x.text}</span>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  return (
    <div className={v.panel} onClick={jump}>
      {messages.length > 0 && waiting === null && (
        <div className={v.bar}>
          <span className={v.hint}>Click a time to jump there.</span>
          <Button onClick={() => void startOver()}>New chat</Button>
        </div>
      )}
      <Messages
        lines={[...messages.map((m) => (m.role === "model" ? { ...m, text: linkTimes(id, m.text) } : m)), ...(waiting ? [{ role: "user" as const, text: waiting }] : [])]}
        empty={
          <div className={v.empty}>
            <p>Ask anything about this video.</p>
            <p className={v.hint}>“Summarize it in 5 points” · “Explain what he just said” · “Is his backtest honest?” · “Give me 5 questions to test myself”</p>
          </div>
        }
      >
        {waiting !== null && <GearSpinner label="Reading the transcript… this can take up to a minute." />}
      </Messages>
      <Composer {...pick} draftKey={`video.ask|${id}`} placeholder="Ask about this video…" onAsk={ask} waiting={waiting !== null} error={askError} note="It reads the whole transcript, not the pictures. OpenAI models cost a little per question." />
    </div>
  );
}
