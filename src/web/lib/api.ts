import type { MonitorEvent } from '../../shared/events';

export interface RunFile {
  file: string;
  size: number;
  modified: number;
}

export async function listRuns(): Promise<RunFile[]> {
  const res = await fetch('/api/runs');
  if (!res.ok) throw new Error(`GET /api/runs: ${res.status}`);
  return ((await res.json()) as { runs: RunFile[] }).runs;
}

export async function fetchEvents(file: string): Promise<MonitorEvent[]> {
  const res = await fetch(`/api/runs/${encodeURIComponent(file)}/events`);
  if (!res.ok) throw new Error(`events of ${file}: ${res.status}`);
  const text = await res.text();
  const events: MonitorEvent[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as MonitorEvent);
    } catch {
      // A half-written last line of a run still in progress; skip it.
    }
  }
  return events;
}

export function artifactUrl(file: string, path: string): string {
  return `/api/artifact?run=${encodeURIComponent(file)}&path=${encodeURIComponent(path)}`;
}
