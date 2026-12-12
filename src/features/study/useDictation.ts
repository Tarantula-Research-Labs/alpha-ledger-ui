"use client";

// Dictation: the browser's own speech recognition turns what you say into text (Chrome, Edge and Safari have it; Firefox doesn't).
// The browser does the listening and sends this app only the words. Nothing here records or stores audio.
import { useCallback, useEffect, useRef, useState } from "react";

// The parts of the browser's SpeechRecognition that are used (the DOM types don't include it everywhere).
interface Result {
  isFinal: boolean;
  [alternative: number]: { transcript: string };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<Result> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ERRORS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it for this site in the browser's settings, then tap the mic again.",
  "service-not-allowed": "The browser won't do speech recognition here. Check the browser's microphone and speech settings.",
  "audio-capture": "No microphone was found.",
  network: "Speech recognition needs an internet connection.",
  "language-not-supported": "The browser can't recognise this language.",
};

const join = (...parts: string[]) => parts.map((p) => p.trim()).filter(Boolean).join(" ");

/** "… send it" at the end of what was said is a command, not part of the question. Returns the question without it, or null. */
export function withoutSendCommand(text: string): string | null {
  const m = text.match(/^(.*?)[\s,.!?]*\bsend it[\s.!?]*$/i);
  return m ? m[1].trim() : null;
}

/**
 * A mic for a text box. start(text) begins listening and calls onText with `text` plus what is being said, again and again as the
 * browser refines its guess; stop() ends it. Saying "send it" ends it too and calls onSend with the finished text. Some browsers
 * stop listening after a pause (Chrome on Android does); the mic then starts again by itself until you stop it or stay silent.
 */
export function useDictation({ lang, onText, onSend }: { lang: string; onText: (text: string) => void; onSend: (text: string) => void }) {
  const [supported, setSupported] = useState(false); // known only in the browser, so false until the page has loaded
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const run = useRef({ base: "", done: "", wanted: false, idle: 0, sent: false });
  const callbacks = useRef({ lang, onText, onSend });
  callbacks.current = { lang, onText, onSend };

  useEffect(() => setSupported(recognitionClass() !== null), []);

  const finish = useCallback(() => {
    run.current.wanted = false;
    rec.current = null;
    setListening(false);
  }, []);

  const begin = useCallback(() => {
    const Rec = recognitionClass();
    if (!Rec) return;
    const r = new Rec();
    r.lang = callbacks.current.lang;
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    let final = ""; // what this round has finished hearing
    let heard = false;
    r.onresult = (e) => {
      if (rec.current !== r) return;
      let interim = "";
      final = "";
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += t;
        else interim += t;
      }
      heard = true;
      const { base, done } = run.current;
      const command = interim.trim() === "" ? withoutSendCommand(join(done, final)) : null;
      if (command !== null && !run.current.sent) {
        run.current.sent = true;
        run.current.wanted = false;
        r.stop();
        callbacks.current.onSend(join(base, command));
        return;
      }
      callbacks.current.onText(join(base, done, final, interim));
    };
    r.onerror = (e) => {
      if (rec.current !== r || e.error === "aborted") return;
      run.current.wanted = false;
      setError(e.error === "no-speech" ? "Didn't hear anything. Tap the mic and try again." : (ERRORS[e.error] ?? `Voice input stopped (${e.error}).`));
    };
    r.onend = () => {
      if (rec.current !== r) return;
      run.current.done = join(run.current.done, final);
      run.current.idle = heard ? 0 : run.current.idle + 1;
      if (run.current.wanted && run.current.idle < 2) {
        try {
          begin(); // the browser stopped by itself after a pause: listen again
          return;
        } catch {
          setError("Voice input stopped.");
        }
      } else if (run.current.wanted) {
        setError("Didn't hear anything. Tap the mic and try again.");
      }
      finish();
    };
    rec.current = r;
    r.start();
  }, [finish]);

  const start = useCallback(
    (base: string) => {
      if (rec.current) return;
      setError(null);
      run.current = { base, done: "", wanted: true, idle: 0, sent: false };
      setListening(true);
      try {
        begin();
      } catch {
        setError("Voice input couldn't start.");
        finish();
      }
    },
    [begin, finish],
  );

  const stop = useCallback(() => {
    run.current.wanted = false;
    rec.current?.stop();
  }, []);

  // Leaving the page (or the panel) switches the mic off.
  useEffect(
    () => () => {
      run.current.wanted = false;
      const r = rec.current;
      rec.current = null;
      if (r) {
        r.onresult = r.onerror = r.onend = null;
        r.abort();
      }
    },
    [],
  );

  return { supported, listening, error, start, stop };
}
