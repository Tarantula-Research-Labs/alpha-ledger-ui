"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/core/ui";
import { GearSpinner } from "@/core/ui/GearSpinner";
import { Composer, type ModelPick } from "@/features/chats/Composer";
import { Messages } from "@/features/chats/Messages";
import { errorText, sayToPath, undoChange, type PathLine, type StudyPath } from "./goals";
import g from "./goals.module.css";

// Titles come from YouTube: their signs must not turn into Markdown or maths.
const plain = (text: string) => text.replace(/[\\`*_$<>[\]#|~]/g, "\\$&");
const withChanges = (m: PathLine) => (m.what?.length ? { ...m, text: `${m.text}\n\n**Changed:**\n${m.what.map((x) => `- ${plain(x)}`).join("\n")}` } : m);

interface Props extends ModelPick {
  goalId: string;
  path: StudyPath;
  /** On a narrow screen: the chat is the view shown. */
  talking: boolean;
  onPath: (p: StudyPath) => void;
}

// The conversation beside the path: ask about it, or say what to remove, add, move or group differently. The path changes at once;
// what really changed is listed under the answer, and the last change can be taken back.
export function PathChat({ goalId, path, talking, onPath, ...pick }: Props) {
  const side = useRef<HTMLElement>(null);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const building = path.state === "building";

  // Opened as a view on a narrow screen: start at the newest message (it couldn't scroll there while it was hidden).
  useEffect(() => {
    const log = side.current?.querySelector('[role="log"]');
    if (talking && log) log.scrollTop = log.scrollHeight;
  }, [talking]);

  async function send(text: string): Promise<boolean> {
    if (building) {
      setError("Wait until the new videos are in, then send it.");
      return false;
    }
    setWaiting(text);
    setError(null);
    try {
      const next = await sayToPath(goalId, text, pick.model);
      if (next) onPath(next);
      return true;
    } catch (e) {
      setError(errorText(e, "The message couldn't be sent."));
      return false;
    } finally {
      setWaiting(null);
    }
  }

  async function undo() {
    setUndoing(true);
    setError(null);
    try {
      const next = await undoChange(goalId);
      if (next) onPath(next);
    } catch (e) {
      setError(errorText(e, "The undo failed."));
    } finally {
      setUndoing(false);
    }
  }

  return (
    <aside ref={side} className={g.side} aria-label="Change this path by chatting">
      <h2>Change this path by chatting</h2>
      <Messages
        lines={[...path.chat.map(withChanges), ...(waiting ? [{ role: "user" as const, text: waiting }] : [])]}
        empty={
          <div className={g.empty}>
            <p>Say what to remove, add, move or group differently. The path changes at once, and you can take a change back.</p>
            <p className={g.hint}>“Remove the videos under 5 minutes” · “Add a topic on the Diebold-Mariano test” · “Find a Python video for bootstrap” · “Split month 1 into theory and coding” · or paste a YouTube link and say where it goes.</p>
          </div>
        }
      >
        {waiting !== null ? (
          <GearSpinner label="Thinking… this can take up to a minute." />
        ) : building && path.topics.length > 0 ? (
          <GearSpinner label={`${path.step ?? "Working"}…`} />
        ) : (
          path.canUndo && (
            <div>
              <Button onClick={() => void undo()} disabled={undoing}>
                {undoing ? "Undoing…" : "Undo last change"}
              </Button>
            </div>
          )
        )}
      </Messages>
      <Composer
        {...pick}
        draftKey={`goal.change|${goalId}`}
        placeholder="Remove, add, move, regroup, or ask…"
        onAsk={send}
        waiting={waiting !== null || undoing}
        error={error}
        note="Checkpoints use this model too."
      />
    </aside>
  );
}
