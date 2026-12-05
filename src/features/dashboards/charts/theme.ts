"use client";

// Chart colours. Every app theme (navy, graphite, black) has a dark surface, so charts use the dark steps of a
// categorical palette validated on all three surfaces (lightness band, chroma, colour-blind separation, 3:1 contrast).
// Text, grid and surface come from the theme tokens of the element the chart sits in.
import { useEffect, useState, type RefObject } from "react";
import { useTheme } from "@/core/theme";

/** Fixed order, never cycled: a 9th series gets the muted grey instead of a made-up hue. */
export const PALETTE = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
/** Sequential (one hue, dark near the surface → light) and diverging (red ↔ grey ↔ blue). */
export const SEQUENTIAL: [number, string][] = [
  [0, "#0e3d7e"],
  [0.25, "#1b64be"],
  [0.5, "#338ced"],
  [0.75, "#84b9f3"],
  [1, "#cce3fd"],
];
export const DIVERGING: [number, string][] = [
  [0, "#eb6263"],
  [0.5, "#383838"],
  [1, "#338ced"],
];

export interface ChartTheme {
  text: string;
  muted: string;
  grid: string;
  surface: string;
  font: string;
}

export const FALLBACK_THEME: ChartTheme = {
  text: "#e8edf7",
  muted: "#8a95ab",
  grid: "rgba(255,255,255,0.12)",
  surface: "#0a1120",
  font: "Inter, system-ui, sans-serif",
};

function read(el: Element): ChartTheme {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    text: v("--text", FALLBACK_THEME.text),
    muted: v("--muted", FALLBACK_THEME.muted),
    grid: v("--line", FALLBACK_THEME.grid),
    surface: v("--panel", FALLBACK_THEME.surface),
    font: v("--font-sans", FALLBACK_THEME.font),
  };
}

/** The theme tokens where the chart is drawn, read again when the app theme switches. */
export function useChartTheme(ref: RefObject<HTMLElement | null>): ChartTheme {
  const { theme } = useTheme();
  const [t, setT] = useState<ChartTheme>(FALLBACK_THEME);
  useEffect(() => {
    if (!ref.current) return;
    // The theme attribute changes on a parent; read after the browser applies it.
    const id = requestAnimationFrame(() => ref.current && setT(read(ref.current)));
    return () => cancelAnimationFrame(id);
  }, [ref, theme]);
  return t;
}
