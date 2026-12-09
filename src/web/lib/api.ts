import type {
  Discovery,
  EnvironmentInfo,
  FolderListing,
  OpenProjectRequest,
  RecentProject,
  RunListItem,
  RunMeta,
  RunRequest,
  ServerStatus,
} from '../../shared/api';
import type { MonitorEvent } from '../../shared/events';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function json<T>(res: Response): Promise<T> {
  if (res.ok) return (await res.json()) as T;
  let message = `${res.status} ${res.statusText}`;
  try {
    message = ((await res.json()) as { error?: string }).error ?? message;
  } catch {
    // not JSON
  }
  throw new ApiError(message, res.status);
}

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

/** Stored runs of the current project, and which project that is. */
export async function listRuns(): Promise<{ project: string; runs: RunListItem[] }> {
  return json<{ project: string; runs: RunListItem[] }>(await fetch('/api/runs'));
}

export async function getRun(runId: string): Promise<RunMeta> {
  return json<RunMeta>(await fetch(`/api/runs/${encodeURIComponent(runId)}`));
}

export async function fetchEvents(runId: string): Promise<MonitorEvent[]> {
  const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/events`);
  if (!res.ok) throw new ApiError(`events of ${runId}: ${res.status}`, res.status);
  const events: MonitorEvent[] = [];
  for (const line of (await res.text()).split('\n')) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as MonitorEvent);
    } catch {
      // half-written last line
    }
  }
  return events;
}

export async function fetchLog(runId: string): Promise<string> {
  const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/log`);
  return res.ok ? res.text() : '';
}

export async function getDiscovery(): Promise<Discovery> {
  return json<Discovery>(await fetch('/api/discovery'));
}

export async function refreshDiscovery(): Promise<Discovery> {
  return json<Discovery>(await post('/api/discovery/refresh', {}));
}

export async function startRun(request: RunRequest): Promise<RunMeta> {
  return json<RunMeta>(await post('/api/runs', request));
}

export async function stopRun(graceSeconds: number): Promise<RunMeta> {
  return json<RunMeta>(await post('/api/runs/current/stop', { graceSeconds }));
}

export function artifactUrl(runId: string, path: string): string {
  return `/api/artifact?run=${encodeURIComponent(runId)}&path=${encodeURIComponent(path)}`;
}

export function reportUrl(runId: string): string {
  return `/api/runs/${encodeURIComponent(runId)}/report/index.html`;
}

export async function getEnvironment(): Promise<EnvironmentInfo> {
  return json<EnvironmentInfo>(await fetch('/api/environment'));
}

export async function getRecentProjects(): Promise<RecentProject[]> {
  return (await json<{ projects: RecentProject[] }>(await fetch('/api/projects/recent'))).projects;
}

export async function listFolder(path?: string): Promise<FolderListing> {
  return json<FolderListing>(await fetch(`/api/folders${path ? `?path=${encodeURIComponent(path)}` : ''}`));
}

export async function openProject(request: OpenProjectRequest): Promise<ServerStatus> {
  return json<ServerStatus>(await post('/api/project', request));
}
