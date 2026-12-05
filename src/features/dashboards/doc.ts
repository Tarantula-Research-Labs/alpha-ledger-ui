// Making, reading and changing dashboard documents.
import { defaultSpec } from "./charts/figure";
import { starterCode } from "./python/helpers";
import { newId } from "./table";
import type { ChartTile, DashboardDoc, Datasets, Page, SourceRef, StoredDoc, TextTile, Tile, ZipInfo } from "./types";

export function newDoc(section: string, zips: ZipInfo[]): DashboardDoc {
  const z = zips.find((x) => x.section === section) ?? zips[0];
  const sources: SourceRef[] = z
    ? [{ name: "baselines", section: z.section, zip: z.file, version: z.latest, mlflow_experiment: "" }]
    : [];
  return { schema: 1, sources, prep_code: starterCode(sources[0]?.name ?? "baselines"), pages: [{ id: newId("p"), title: "Page 1", tiles: [] }] };
}

/** A stored version as an editable doc: server fields dropped, older tiles filled with today's defaults. */
export function toDoc(stored: StoredDoc | DashboardDoc): DashboardDoc {
  const pages: Page[] = (stored.pages ?? []).map((p) => ({
    id: p.id,
    title: p.title,
    tiles: (p.tiles ?? []).map((t): Tile => (t.kind === "chart" ? { ...t, spec: { ...defaultSpec(t.spec?.dataset ?? ""), ...t.spec } } : t)),
  }));
  return {
    schema: 1,
    sources: stored.sources ?? [],
    prep_code: stored.prep_code ?? "",
    pages: pages.length ? pages : [{ id: newId("p"), title: "Page 1", tiles: [] }],
  };
}

/** What "unsaved changes" compares. */
export const snapshot = (title: string, doc: DashboardDoc) => JSON.stringify([title.trim(), doc]);

const bottom = (tiles: Tile[]) => tiles.reduce((m, t) => Math.max(m, t.layout.y + t.layout.h), 0);

export function newChartTile(page: Page, datasets: Datasets | null): ChartTile {
  const name = Object.keys(datasets ?? {})[0] ?? "";
  return { id: newId("c"), kind: "chart", spec: defaultSpec(name, datasets?.[name]), layout: { x: 0, y: bottom(page.tiles), w: 6, h: 6 } };
}

export function newTextTile(page: Page): TextTile {
  return { id: newId("t"), kind: "text", markdown: "## Notes\n\nWrite findings here (Markdown).", layout: { x: 0, y: bottom(page.tiles), w: 6, h: 3 } };
}

export function copyTile(t: Tile, page: Page): Tile {
  return { ...structuredClone(t), id: newId(t.kind === "chart" ? "c" : "t"), layout: { ...t.layout, x: 0, y: bottom(page.tiles) } };
}
