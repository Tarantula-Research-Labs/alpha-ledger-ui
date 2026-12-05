// Server calls for custom dashboards. Everything goes through the web app's /api route, except results.json,
// which moves straight between the browser and S3 with a 15-minute link (it can be up to 20 MB, more than /api carries).
import { ApiError, apiRequest } from "@/core/api";
import type {
  DashboardDoc,
  DashboardInfo,
  MlflowExperimentInfo,
  MlflowRunInfo,
  ResultsFile,
  SourceRef,
  StoredDoc,
  VersionInfo,
  ZipInfo,
} from "./types";

const enc = encodeURIComponent;
const sectionPath = (experiment: string, section: string) => `/experiments/${enc(experiment)}/sections/${enc(section)}`;
const zipPath = (experiment: string, s: Pick<SourceRef, "section" | "zip" | "version">) =>
  `${sectionPath(experiment, s.section)}/mlflow/${enc(s.zip)}/${s.version}`;

/* ---------- data sources ---------- */

export const listZips = (experiment: string) => apiRequest<ZipInfo[]>(`/experiments/${enc(experiment)}/mlflow-zips`);

export const listMlflowExperiments = (experiment: string, s: Pick<SourceRef, "section" | "zip" | "version">) =>
  apiRequest<MlflowExperimentInfo[]>(`${zipPath(experiment, s)}/experiments`);

export const listRuns = (experiment: string, s: SourceRef) =>
  apiRequest<MlflowRunInfo[]>(`${zipPath(experiment, s)}/experiments/${enc(s.mlflow_experiment)}/runs`);

export const getArtifact = (experiment: string, s: SourceRef, runId: string, path: string) =>
  apiRequest<unknown>(`${zipPath(experiment, s)}/runs/${enc(runId)}/artifacts/${path.split("/").map(enc).join("/")}`);

export const getMetricHistory = (experiment: string, s: SourceRef, runId: string, metric: string) =>
  apiRequest<{ step: number; timestamp: number; value: number | null }[]>(
    `${zipPath(experiment, s)}/runs/${enc(runId)}/metric-history/${metric.split("/").map(enc).join("/")}`,
  );

/* ---------- dashboards ---------- */

export interface SaveReply {
  dashboard: DashboardInfo;
  version: VersionInfo;
}

export interface VersionReply extends VersionInfo {
  doc: StoredDoc;
  results_url: string | null;
}

export const listDashboards = (experiment: string, section: string) =>
  apiRequest<DashboardInfo[]>(`${sectionPath(experiment, section)}/dashboards`);

export const createDashboard = (experiment: string, section: string, title: string, doc: DashboardDoc) =>
  apiRequest<SaveReply>(`${sectionPath(experiment, section)}/dashboards`, { method: "POST", body: JSON.stringify({ title, doc }) });

export const saveVersion = (experiment: string, section: string, id: string, title: string, doc: DashboardDoc) =>
  apiRequest<SaveReply>(`${sectionPath(experiment, section)}/dashboards/${enc(id)}/versions`, {
    method: "POST",
    body: JSON.stringify({ title, doc }),
  });

export const getDashboard = (experiment: string, section: string, id: string) =>
  apiRequest<{ dashboard: DashboardInfo; versions: VersionInfo[] }>(`${sectionPath(experiment, section)}/dashboards/${enc(id)}`);

export const getVersion = (experiment: string, section: string, id: string, version: number | "latest") =>
  apiRequest<VersionReply>(`${sectionPath(experiment, section)}/dashboards/${enc(id)}/versions/${version}`);

/** Moves the dashboard's saved versions to the trash and revokes its share links. */
export const deleteDashboard = (experiment: string, section: string, id: string) =>
  apiRequest<{ deleted: boolean; files: number; links_revoked: number }>(`${sectionPath(experiment, section)}/dashboards/${enc(id)}`, {
    method: "DELETE",
  });

export const MAX_RESULTS = 20_000_000;

/** Upload a version's results.json straight to S3, then confirm it. Throws ApiError(413) when it's too big. */
export async function uploadResults(experiment: string, section: string, id: string, version: number, results: ResultsFile) {
  const body = new Blob([JSON.stringify(results)], { type: "application/json" });
  if (body.size > MAX_RESULTS) throw new ApiError(413, "The prepared data is larger than 20 MB, so it isn't cached. Charts are computed when the dashboard opens.");
  const base = `${sectionPath(experiment, section)}/dashboards/${enc(id)}/versions/${version}/results`;
  const start = await apiRequest<{ upload_url: string; upload_headers: Record<string, string> }>(base, {
    method: "POST",
    body: JSON.stringify({ size_bytes: body.size }),
  });
  let put: Response;
  try {
    put = await fetch(start.upload_url, { method: "PUT", headers: start.upload_headers, body });
  } catch {
    throw new ApiError(0, "The prepared data couldn't be uploaded.");
  }
  if (!put.ok) throw new ApiError(put.status, "The prepared data couldn't be uploaded.");
  return apiRequest<VersionInfo>(`${base}/complete`, { method: "POST" });
}

/** Read a results.json from its S3 link (a saved version's, or a share link's). */
export async function fetchResults(url: string): Promise<ResultsFile> {
  let r: Response;
  try {
    r = await fetch(url, { cache: "force-cache" });
  } catch {
    throw new ApiError(0, "The saved data couldn't be read.");
  }
  if (!r.ok) throw new ApiError(r.status, "The saved data couldn't be read.");
  return (await r.json()) as ResultsFile;
}
