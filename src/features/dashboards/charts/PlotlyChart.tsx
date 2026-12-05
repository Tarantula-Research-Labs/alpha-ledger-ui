"use client";

// A Plotly figure in a box that fills its parent and redraws when the box changes size.
// plotly.js (pinned plotly.js-dist-min) is loaded only when the first chart is shown.
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { Figure } from "./figure";

type PlotlyModule = (typeof import("plotly.js-dist-min"))["default"];
let plotly: Promise<PlotlyModule> | null = null;
const loadPlotly = () => (plotly ??= import("plotly.js-dist-min").then((m) => m.default));

export interface PlotlyHandle {
  /** A PNG of the chart on a solid background (data URL), with the title drawn in when given. */
  toPng: (background: string, title?: Record<string, unknown>) => Promise<string | null>;
}

const CONFIG = {
  displaylogo: false,
  responsive: false, // resized by the ResizeObserver below
  displayModeBar: "hover",
  modeBarButtonsToRemove: ["select2d", "lasso2d", "toImage", "sendDataToCloud"],
};

export const PlotlyChart = forwardRef<PlotlyHandle, { figure: Figure }>(function PlotlyChart({ figure }, ref) {
  const el = useRef<HTMLDivElement>(null);
  const shown = useRef<Figure | null>(null);

  useImperativeHandle(ref, () => ({
    async toPng(background: string, title?: Record<string, unknown>) {
      const node = el.current;
      const fig = shown.current;
      if (!node || !fig) return null;
      const P = await loadPlotly();
      const margin = (fig.layout.margin ?? {}) as { t?: number };
      const extra = title ? 40 : 0;
      return P.toImage(
        {
          data: fig.data,
          layout: { ...fig.layout, title, margin: { ...margin, t: (margin.t ?? 8) + extra }, paper_bgcolor: background, plot_bgcolor: background },
        },
        { format: "png", width: Math.max(node.clientWidth, 300), height: Math.max(node.clientHeight + extra, 200), scale: 2 },
      );
    },
  }));

  useEffect(() => {
    let live = true;
    void loadPlotly().then((P) => {
      if (!live || !el.current) return;
      shown.current = figure;
      void P.react(el.current, figure.data, { ...figure.layout, autosize: true }, CONFIG);
    });
    return () => {
      live = false;
    };
  }, [figure]);

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (shown.current) void loadPlotly().then((P) => node.isConnected && P.Plots.resize(node));
      });
    });
    ro.observe(node);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
      void loadPlotly().then((P) => P.purge(node));
    };
  }, []);

  return <div ref={el} style={{ width: "100%", height: "100%", minHeight: 0 }} />;
});
