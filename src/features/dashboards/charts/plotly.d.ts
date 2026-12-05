// The parts of plotly.js-dist-min the dashboards use (the package ships no types).
declare module "plotly.js-dist-min" {
  type Data = Record<string, unknown>[];
  type Layout = Record<string, unknown>;
  type Config = Record<string, unknown>;
  const Plotly: {
    react(el: HTMLElement, data: Data, layout: Layout, config?: Config): Promise<unknown>;
    purge(el: HTMLElement): void;
    toImage(figure: { data: Data; layout: Layout }, opts: { format: "png" | "svg"; width: number; height: number; scale?: number }): Promise<string>;
    Plots: { resize(el: HTMLElement): void };
  };
  export default Plotly;
}
