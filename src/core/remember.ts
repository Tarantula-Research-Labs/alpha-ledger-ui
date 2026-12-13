import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";

/*
 * Small things the app remembers in this browser (localStorage), so that leaving a page and coming back, or a refresh,
 * finds them as they were: the open file, a draft question, a panel's choices. A browser that blocks storage simply forgets.
 */

/** A saved value, or null when nothing is saved (or it can't be read). */
export function readRemembered<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

/** Saves a value; null (or an empty text) removes it. */
export function writeRemembered(key: string, value: unknown): void {
  try {
    if (value === null || value === undefined || value === "") localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // not saved; it still works until the page is closed
  }
}

/**
 * A value kept in this browser. It starts as `initial` and takes the saved value right after the first render
 * (the same way on the server and in the browser). `valid` rejects a saved value of the wrong shape.
 * Returns the value, a setter that also saves (for the user's own choices), and a setter that only changes what is shown (for a value
 * the page picks by itself, such as a default, which should not become a saved choice).
 */
export function useRemembered<T>(key: string, initial: T, valid?: (v: unknown) => boolean): [T, (next: T | ((prev: T) => T)) => void, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(initial);
  const current = useRef(value);
  current.current = value;
  useEffect(() => {
    const saved = readRemembered<unknown>(key);
    setValue(saved !== null && (!valid || valid(saved)) ? (saved as T) : initial);
    // `initial` and `valid` are fixed values written in the code; the saved choice is read again only when the key changes.
  }, [key]);
  const adjust = useCallback((next: T | ((prev: T) => T)) => {
    const v = typeof next === "function" ? (next as (prev: T) => T)(current.current) : next;
    current.current = v;
    setValue(v);
    return v;
  }, []);
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      writeRemembered(key, adjust(next));
    },
    [key, adjust],
  );
  return [value, set, (next) => void adjust(next)];
}

/**
 * The text of a question box that has not been sent yet, kept per `storageKey` (a file, a chat). A different key shows that key's own draft;
 * a null key keeps the text in memory only. Use it like useState.
 */
export function useDraft(storageKey: string | null): [string, (next: SetStateAction<string>) => void] {
  const [state, setState] = useState(() => ({ key: storageKey, text: storageKey ? (readRemembered<string>(storageKey) ?? "") : "" }));
  let now = state;
  if (state.key !== storageKey) {
    // Another key: show that key's draft (React allows setting state while rendering for this).
    now = { key: storageKey, text: storageKey ? (readRemembered<string>(storageKey) ?? "") : "" };
    setState(now);
  }
  const set = useCallback((next: SetStateAction<string>) => {
    setState((prev) => ({ key: prev.key, text: typeof next === "function" ? next(prev.text) : next }));
  }, []);
  useEffect(() => {
    if (now.key) writeRemembered(now.key, now.text);
  }, [now.key, now.text]);
  return [now.text, set];
}

/** Forgets the draft kept under a key (the question was sent). */
export function clearDraft(storageKey: string | null): void {
  if (storageKey) writeRemembered(storageKey, null);
}
