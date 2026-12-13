"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Button, inputClass } from "@/core/ui";
import { clearDraft, useDraft } from "@/core/remember";
import { modelLabel, type ModelStatus } from "@/features/study/study";
import { useDictation } from "@/features/study/useDictation";
import a from "@/features/study/ask.module.css";

export interface ModelPick {
  models: ModelStatus[] | null;
  checking: boolean;
  checkFailed: boolean;
  model: string;
  onModel: (name: string) => void;
  onRecheck: () => void;
}

const modelOption = (m: ModelStatus) => (
  <option key={m.name} value={m.name} disabled={!m.ok}>
    {modelLabel(m.name)}
    {m.ok ? (m.ms !== null ? ` · ${(m.ms / 1000).toFixed(1)}s` : "") : ` – ${m.reason ?? "not answering"}`}
  </option>
);

interface Props extends ModelPick {
  /** Where an unsent question is kept in this browser (one per chat); null keeps it in memory only. */
  draftKey: string | null;
  placeholder: string;
  /** Sends the question; true when it was answered (the box is then emptied), false when it failed (the question stays in the box). */
  onAsk: (question: string) => Promise<boolean>;
  /** A question is on its way. */
  waiting: boolean;
  error: string | null;
  /** A line about how the answer will be made, shown under the model list. */
  note?: ReactNode;
}

// The question box of the Chat page: the text, the mic, the model to ask and the Ask button. Used by free chats and by book chats.
export function Composer({ draftKey, placeholder, onAsk, waiting, error, note, models, checking, checkFailed, model, onModel, onRecheck }: Props) {
  const [draft, setDraft] = useDraft(draftKey);
  const sendRef = useRef<(spoken?: string) => Promise<void>>(async () => {});
  const dictation = useDictation({
    lang: "en-IN",
    onText: setDraft,
    onSend: (text) => {
      setDraft(text);
      void sendRef.current(text);
    },
  });
  const stopDictation = dictation.stop;
  useEffect(() => stopDictation, [stopDictation]);

  async function send(spoken?: string) {
    stopDictation();
    const question = (spoken ?? draft).trim();
    if (!question || waiting || !model) return;
    if (await onAsk(question)) {
      clearDraft(draftKey); // the key the question was written under (a new chat gets its own key once it is made)
      setDraft("");
    }
  }
  sendRef.current = send;

  const pickable = models?.some((m) => m.ok) ?? false;
  return (
    <div className={a.compose}>
      {error && (
        <p className={a.error} role="alert">
          {error}
        </p>
      )}
      <textarea
        className={`${inputClass} ${a.box}`}
        rows={3}
        value={draft}
        placeholder={dictation.listening ? "Listening…" : placeholder}
        aria-label="Your question"
        maxLength={4000}
        readOnly={dictation.listening || waiting}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // Enter sends; Shift+Enter starts a new line. (Not while an input method is still composing a word.)
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <div className={a.modelRow}>
        <label className={a.modelLabel}>
          <span>Model</span>
          <select className={`${inputClass} ${a.select}`} value={model} onChange={(e) => onModel(e.target.value)} disabled={waiting} aria-label="Model">
            {model === "" && <option value="">No model is answering</option>}
            <optgroup label="Gemini">{models?.filter((m) => m.provider !== "openai").map(modelOption)}</optgroup>
            <optgroup label="OpenAI">{models?.filter((m) => m.provider === "openai").map(modelOption)}</optgroup>
          </select>
        </label>
        <button type="button" className={a.link} onClick={onRecheck} disabled={checking}>
          {checking ? "Checking…" : "Recheck"}
        </button>
      </div>
      <p className={a.hint}>
        {checking && models === null
          ? "Checking which models answer…"
          : checkFailed && models === null
            ? "Couldn't check the models. Try Recheck."
            : models && !pickable
              ? "No model is answering right now. Try Recheck in a moment."
              : (note ?? "You pick the model for each chat; there is no Auto here.")}
      </p>
      {dictation.error && (
        <p className={a.error} role="alert">
          {dictation.error}
        </p>
      )}
      <div className={a.sendRow}>
        <span className={a.hint} role={dictation.listening ? "status" : undefined}>
          {dictation.listening ? "Listening… say “send it” to ask, or tap the mic to stop." : "Enter sends · Shift+Enter for a new line"}
        </span>
        <div className={a.sendButtons}>
          <button
            type="button"
            className={a.mic}
            aria-pressed={dictation.listening}
            aria-label={dictation.listening ? "Stop dictating" : "Dictate your question"}
            title={dictation.supported ? (dictation.listening ? "Stop dictating" : "Dictate your question: your browser turns speech into text") : "This browser can't do voice input. Chrome, Edge or Safari can."}
            onClick={() => (dictation.listening ? dictation.stop() : dictation.start(draft))}
            disabled={!dictation.supported || waiting}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          </button>
          <Button variant="primary" onClick={() => void send()} disabled={waiting || !draft.trim() || !model}>
            {waiting ? "Asking…" : "Ask"}
          </Button>
        </div>
      </div>
    </div>
  );
}
