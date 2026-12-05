"use client";

// One page of a dashboard: chart and text tiles in a 12-column grid. In Edit mode tiles are dragged by their
// top bar and resized from the corner; in View mode the grid is fixed. Narrow screens get the tiles stacked.
import "react-grid-layout/css/styles.css";
import ReactMarkdown from "react-markdown";
import { GridLayout, useContainerWidth, type Layout } from "react-grid-layout";
import remarkGfm from "remark-gfm";
import { EmptyState } from "@/core/ui";
import { ChartView } from "./charts/ChartView";
import type { Datasets, Page, Tile, TileLayout } from "./types";
import s from "./dashboards.module.css";

export const ROW_HEIGHT = 56;
const GRID = { cols: 12, rowHeight: ROW_HEIGHT, margin: [12, 12] as const, containerPadding: [0, 0] as const };

function TileBody({ tile, datasets }: { tile: Tile; datasets: Datasets | null }) {
  if (tile.kind === "text") {
    return (
      <div className={s.markdown}>
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{tile.markdown}</ReactMarkdown>
      </div>
    );
  }
  return <ChartView spec={tile.spec} datasets={datasets} />;
}

const tileLabel = (t: Tile) => (t.kind === "text" ? "Text" : t.spec.title || `${t.spec.type} · ${t.spec.dataset || "no dataset"}`);

export function PageGrid({
  page,
  datasets,
  editing,
  narrow,
  selected,
  onSelect,
  onLayout,
  onDuplicate,
  onRemove,
  emptyAction,
}: {
  page: Page;
  datasets: Datasets | null;
  editing: boolean;
  narrow: boolean;
  selected: string | null;
  onSelect: (id: string) => void;
  onLayout: (layouts: Record<string, TileLayout>) => void;
  onDuplicate: (id: string) => void;
  onRemove: (id: string) => void;
  emptyAction?: React.ReactNode;
}) {
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });

  // The measured box stays the same element whatever is drawn inside it.
  const frame = (inner: React.ReactNode, className?: string) => (
    <div ref={containerRef} className={className}>
      {inner}
    </div>
  );

  if (!page.tiles.length) {
    return frame(
      <EmptyState title="Nothing on this page yet" action={emptyAction}>
        {editing ? <p>Add a chart or a text tile.</p> : <p>Switch to Edit to add charts.</p>}
      </EmptyState>,
    );
  }

  const tile = (t: Tile) => (
    <div
      key={t.id}
      className={[s.tile, editing && selected === t.id ? s.tileSelected : ""].join(" ")}
      onMouseDown={() => editing && onSelect(t.id)}
      data-tile={t.id}
    >
      {editing && (
        <div className={s.tileHandle} title="Drag to move">
          <span className={s.tileLabel}>{tileLabel(t)}</span>
          <button type="button" className={s.toolButton} onClick={() => onSelect(t.id)}>
            Settings
          </button>
          <button type="button" className={s.toolButton} onClick={() => onDuplicate(t.id)}>
            Duplicate
          </button>
          <button type="button" className={s.toolButton} onClick={() => onRemove(t.id)} aria-label="Delete tile">
            Delete
          </button>
        </div>
      )}
      <div className={s.tileBody}>
        <TileBody tile={t} datasets={datasets} />
      </div>
    </div>
  );

  if (narrow) {
    const ordered = [...page.tiles].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);
    return frame(
      ordered.map((t) => (
        <div key={t.id} style={{ height: Math.max(t.layout.h, 4) * ROW_HEIGHT }}>
          {tile(t)}
        </div>
      )),
      s.stackedTiles,
    );
  }

  const layout: Layout = page.tiles.map((t) => ({ i: t.id, ...t.layout, minW: 2, minH: 2 }));
  return frame(
    <>
      {mounted && (
        <GridLayout
          width={width}
          layout={layout}
          gridConfig={GRID}
          dragConfig={{ enabled: editing, handle: `.${s.tileHandle}`, cancel: "button" }}
          resizeConfig={{ enabled: editing }}
          onLayoutChange={(next) => {
            if (!editing) return;
            const changed = next.filter((l) => {
              const t = page.tiles.find((x) => x.id === l.i);
              return t && (t.layout.x !== l.x || t.layout.y !== l.y || t.layout.w !== l.w || t.layout.h !== l.h);
            });
            if (changed.length) onLayout(Object.fromEntries(next.map((l) => [l.i, { x: l.x, y: l.y, w: l.w, h: l.h }])));
          }}
        >
          {page.tiles.map(tile)}
        </GridLayout>
      )}
    </>,
    s.grid,
  );
}
