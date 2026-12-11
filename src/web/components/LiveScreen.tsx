import { Eye } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getLiveViewToken } from '../lib/api';

/**
 * The page one worker's browser shows, streamed while the test runs (Live view).
 * Watch-only: clicks and keys are not sent to the browser.
 */
export function LiveScreen({ runId, worker }: { runId: string; worker: number }) {
  const [frame, setFrame] = useState<{ data: string; width?: number; height?: number }>();
  const [status, setStatus] = useState('Connecting…');
  const [url, setUrl] = useState('');

  useEffect(() => {
    let ws: WebSocket | undefined;
    let closed = false;
    void (async () => {
      const token = await getLiveViewToken();
      if (closed) return;
      const q = new URLSearchParams({ runId, worker: String(worker), token });
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live-view/ws?${q}`);
      ws.onmessage = (e) => {
        const m = JSON.parse(String(e.data)) as { type: string; data?: string; width?: number; height?: number; text?: string; url?: string };
        if (m.type === 'frame' && m.data) {
          setFrame({ data: m.data, width: m.width, height: m.height });
          setStatus('');
        } else if (m.type === 'status') {
          setStatus(m.text ?? '');
          setFrame(undefined);
        } else if (m.type === 'url') setUrl(m.url ?? '');
      };
      ws.onclose = () => !closed && setStatus('Live view closed. Close and open it again to retry.');
    })().catch((e: unknown) => setStatus(e instanceof Error ? e.message : String(e)));
    return () => {
      closed = true;
      ws?.close();
    };
  }, [runId, worker]);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-xs text-ink-2">
        <Eye size={13} className="shrink-0" style={{ color: 'var(--st-running)' }} />
        <span className="font-medium text-ink">Live view</span>
        <span>· worker {worker} · watch-only</span>
        {url && (
          <span className="min-w-0 truncate font-mono" title={url}>
            · {url}
          </span>
        )}
        {frame?.width && frame.height && <span className="ml-auto shrink-0 tabular">{`${Math.round(frame.width)}×${Math.round(frame.height)}`}</span>}
      </div>
      <div className="flex min-h-40 items-center justify-center overflow-hidden rounded-md border border-line bg-surface-2">
        {frame ? (
          <img
            src={`data:image/jpeg;base64,${frame.data}`}
            alt="The page the running test drives"
            className="block max-h-[60vh] w-auto object-contain"
            style={{ maxWidth: frame.width ? `min(100%, ${Math.round(frame.width)}px)` : '100%' }}
          />
        ) : (
          <p className="max-w-lg px-4 py-8 text-center text-sm text-ink-2">{status}</p>
        )}
      </div>
    </div>
  );
}
