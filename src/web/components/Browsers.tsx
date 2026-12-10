import { CircleX, MonitorX, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BrowserKind, BrowserSession } from '../../shared/api';
import { useControl } from '../lib/control';
import { formatDateTime } from '../lib/format';
import { Button, Card, CardHeader, Th } from './ui';

/** Small marks in each browser's colours (not the vendors' logos). */
export function BrowserIcon({ kind, size = 18 }: { kind: BrowserKind; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true } as const;
  if (kind === 'chrome' || kind === 'chromium') {
    const [a, b, c, mid] = kind === 'chrome' ? ['#DB4437', '#F4B400', '#0F9D58', '#4285F4'] : ['#1A73E8', '#8AB4F8', '#5E97F6', '#1A73E8'];
    return (
      <svg {...common}>
        <path d="M12 12 L12 2 A10 10 0 0 1 20.66 17 Z" fill={a} />
        <path d="M12 12 L20.66 17 A10 10 0 0 1 3.34 17 Z" fill={b} />
        <path d="M12 12 L3.34 17 A10 10 0 0 1 12 2 Z" fill={c} />
        <circle cx="12" cy="12" r="4.8" fill="#fff" />
        <circle cx="12" cy="12" r="3.7" fill={mid} />
      </svg>
    );
  }
  if (kind === 'msedge') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="10" fill="#0C59A4" />
        <path d="M2.6 15.5 A10 10 0 0 0 21.5 15 C19 18 13 19 10.5 15.5 C9 13.2 11 10 14.5 10.5 C12 7 5 8 2.6 15.5 Z" fill="#2EBD70" />
      </svg>
    );
  }
  if (kind === 'firefox') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="10" fill="#FF7139" />
        <circle cx="13" cy="11" r="5.5" fill="#9059FF" />
        <path d="M4 9 C6 4 11 3 14 4 C10 5 8 9 9.5 13 C11 17 17 17 19 13 C19 18 14 21 10 20 C6 19 3 14 4 9 Z" fill="#FFBD4F" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="10" fill="#1D9BF0" />
      <circle cx="12" cy="12" r="8" fill="#E8F4FD" />
      <path d="M12 5 L14 12 L12 19 L10 12 Z" fill="#fff" stroke="#9AA5B1" strokeWidth="0.6" />
      <path d="M12 5 L14 12 L10 12 Z" fill="#E5484D" />
    </svg>
  );
}

const STATUS_LABEL: Record<BrowserSession['status'], string> = {
  'in-run': 'In use by the run',
  'left-over': 'Left over after the run',
  other: 'Not started by this dashboard',
};

function StatusChip({ s }: { s: BrowserSession }) {
  const color = s.status === 'left-over' ? 'var(--st-flaky)' : s.status === 'in-run' ? 'var(--st-running)' : 'var(--st-skipped)';
  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap">
      <span className={s.status === 'in-run' ? 'pulse size-2 rounded-full' : 'size-2 rounded-full'} style={{ background: color }} />
      {STATUS_LABEL[s.status]}
    </span>
  );
}

function ago(t?: number): string {
  if (!t) return '';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 360) / 10} h ago`;
}

/** A close button that asks once more before it acts. */
function CloseButton({ label, onClose, disabled }: { label: string; onClose: () => Promise<void>; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <Button
      variant={armed ? 'danger' : 'outline'}
      disabled={disabled || busy}
      onClick={async () => {
        if (!armed) {
          setArmed(true);
          timer.current = setTimeout(() => setArmed(false), 4000);
          return;
        }
        clearTimeout(timer.current);
        setBusy(true);
        await onClose();
        setBusy(false);
        setArmed(false);
      }}
    >
      <CircleX size={14} /> {armed ? 'Click again to close' : label}
    </Button>
  );
}

/** Playwright browsers on this computer; left-over ones can be closed. */
export function BrowserSessions() {
  const c = useControl();
  const list = c.browsers;
  const leftOver = list?.filter((b) => b.status === 'left-over') ?? [];
  const close = (bs: BrowserSession[]) => c.closeBrowsers(bs.map((b) => ({ pid: b.pid, started: b.started })));

  return (
    <Card>
      <div id="pwm-browsers" className="scroll-mt-4" />
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            Browser sessions
            {leftOver.length > 0 && (
              <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white" style={{ background: 'var(--st-flaky)' }}>
                {leftOver.length} left over
              </span>
            )}
          </span>
        }
        subtitle="Playwright browsers running on this computer. A browser a run left open after it ended can be closed here; the others are only shown."
        action={
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => void c.refreshBrowsers()} aria-label="Refresh the browser list">
              <RefreshCw size={14} />
            </Button>
            {leftOver.length > 1 && <CloseButton label={`Close all left over (${leftOver.length})`} onClose={() => close(leftOver)} />}
          </div>
        }
      />
      <div className="overflow-x-auto px-4 pb-4">
        {list === null ? (
          <p className="py-3 text-sm text-ink-2">Looking for browsers…</p>
        ) : list.length === 0 ? (
          <p className="flex items-center gap-2 py-3 text-sm text-ink-2">
            <MonitorX size={16} /> No Playwright browsers are running.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left">
                <Th>Browser</Th>
                <Th>PID</Th>
                <Th>Started</Th>
                <Th>Status</Th>
                <Th>Run</Th>
                <Th className="text-right">Action</Th>
              </tr>
            </thead>
            <tbody>
              {list.map((b) => (
                <tr key={`${b.pid}-${b.started}`} className="border-b border-line/60 last:border-0">
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-2 whitespace-nowrap">
                      <BrowserIcon kind={b.kind} />
                      <span className="font-medium">{b.name}</span>
                      <span className="rounded border border-line px-1.5 text-[11px] text-ink-2">{b.headless ? 'headless' : 'headed'}</span>
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-ink-2 tabular">{b.pid}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-ink-2" title={b.started}>
                    {b.startedAt ? `${formatDateTime(b.startedAt)} · ${ago(b.startedAt)}` : b.started}
                  </td>
                  <td className="px-3 py-2">
                    <StatusChip s={b} />
                  </td>
                  <td className="px-3 py-2 font-mono text-xs whitespace-nowrap text-ink-2">{b.runId?.replace(/^run-/, '') ?? '–'}</td>
                  <td className="px-3 py-2 text-right">
                    {b.status === 'left-over' ? (
                      <CloseButton label="Close" onClose={() => close([b])} />
                    ) : (
                      <span className="text-xs text-ink-2" title={b.status === 'in-run' ? 'Stop the run to close it' : 'Not opened by a run of this dashboard'}>
                        –
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}
