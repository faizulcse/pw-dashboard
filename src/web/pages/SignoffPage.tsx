import { FileCheck2, FileDown, LoaderCircle, Printer, Settings2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { RunListItem } from '../../shared/api';
import { DECISION_LABEL, type SignoffSummary } from '../../shared/signoff';
import { DECISION_COLOR, DECISION_ICON, SignoffDialog, SignoffSettings } from '../components/Signoff';
import { Button, Card, CardHeader, Th } from '../components/ui';
import { downloadSignoffPdf, listSignoffs, printUrl } from '../lib/api';
import { cn, formatDateTime } from '../lib/format';

const SHOWN = 30;

const OUTCOME: Record<string, { label: string; color: string }> = {
  passed: { label: 'passed', color: 'var(--st-passed)' },
  failed: { label: 'failed', color: 'var(--st-failed)' },
  timedout: { label: 'timed out', color: 'var(--st-failed)' },
  crashed: { label: 'crashed', color: 'var(--st-failed)' },
  error: { label: 'error', color: 'var(--st-failed)' },
  interrupted: { label: 'interrupted', color: 'var(--st-interrupted)' },
  stopped: { label: 'stopped', color: 'var(--st-interrupted)' },
  killed: { label: 'killed', color: 'var(--st-interrupted)' },
  running: { label: 'running', color: 'var(--st-running)' },
};

function Pill({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold"
      style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}
    >
      {children}
    </span>
  );
}

/** Sign-off report: every recorded run with its go / no-go sign-off, and the project's defaults. */
export function SignoffPage({ runs, runningId, onOpenRun }: { runs: RunListItem[]; runningId?: string; onOpenRun: (runId: string) => void }) {
  const [signoffs, setSignoffs] = useState<Record<string, SignoffSummary>>({});
  const [error, setError] = useState<string>();
  const [dialogRun, setDialogRun] = useState<string>();
  const [pdfBusy, setPdfBusy] = useState<string>();
  const [showAll, setShowAll] = useState(false);
  const [tab, setTab] = useState<'runs' | 'settings'>('runs');

  const load = useCallback(() => {
    listSignoffs()
      .then((list) => {
        setSignoffs(Object.fromEntries(list.map((s) => [s.runId, s])));
        setError(undefined);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load, runs.length]);

  const signedCount = runs.filter((r) => signoffs[r.runId]).length;
  const shown = showAll ? runs : runs.slice(0, SHOWN);

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex gap-1 border-b border-line" role="tablist" aria-label="Sign-off">
        {(
          [
            ['runs', 'Sign off a run', FileCheck2],
            ['settings', 'Sign-off settings', Settings2],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              '-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm',
              tab === id ? 'border-[color:var(--accent)] font-medium text-ink' : 'border-transparent text-ink-2 hover:text-ink',
            )}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      <div hidden={tab !== 'runs'}>
        <Card>
          <CardHeader
            title="Sign off a run"
            subtitle={`Go / no-go report (PDF or print) for a finished run, judged on the go-live criteria of the Sign-off settings tab. ${signedCount} of ${runs.length} run${runs.length === 1 ? '' : 's'} signed off.`}
          />
          <div className="px-4 pb-4">
            {error && (
              <p role="alert" className="mb-3 flex items-center gap-2 text-sm" style={{ color: 'var(--st-failed)' }}>
                Cannot read the sign-offs: {error}
                <Button size="sm" onClick={load}>
                  Retry
                </Button>
              </p>
            )}
            {runs.length === 0 ? (
              <p className="py-8 text-center text-sm text-ink-2">No recorded runs yet. Run your tests, then sign off the run here.</p>
            ) : (
              <div className="overflow-x-auto rounded-md border border-line">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line bg-surface-2 text-left">
                      <Th>Run</Th>
                      <Th>Result</Th>
                      <Th>Sign-off</Th>
                      <Th className="text-right">Actions</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => {
                      const s = signoffs[r.runId];
                      const o = OUTCOME[r.outcome] ?? { label: r.outcome, color: 'var(--st-skipped)' };
                      const running = r.runId === runningId || r.outcome === 'running';
                      const Icon = s ? DECISION_ICON[s.decision] : null;
                      return (
                        <tr key={r.runId} className="border-b border-line/60 last:border-0">
                          <td className="px-3 py-2">
                            <button className="text-left hover:underline" onClick={() => onOpenRun(r.runId)} title="Open this run">
                              <div className="font-medium">{formatDateTime(r.startedAt)}</div>
                              <div className="font-mono text-[11px] text-ink-2">{r.runId.replace(/^run-/, '')}</div>
                            </button>
                          </td>
                          <td className="px-3 py-2">
                            <Pill color={o.color}>
                              <span className="size-1.5 rounded-full" style={{ background: o.color }} />
                              {o.label}
                            </Pill>
                          </td>
                          <td className="px-3 py-2">
                            {s && Icon ? (
                              <div>
                                <Pill color={DECISION_COLOR[s.decision]}>
                                  <Icon size={12} /> {DECISION_LABEL[s.decision]}
                                </Pill>
                                <div className="mt-0.5 text-[11px] text-ink-2">
                                  {s.tester ? `${s.tester} · ` : ''}
                                  {formatDateTime(s.signedAt)}
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-ink-2">Not signed off</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant={s ? 'ghost' : 'default'}
                                disabled={running}
                                title={running ? 'Available when the run has finished' : undefined}
                                onClick={() => setDialogRun(r.runId)}
                                aria-label={`${s ? 'Update the sign-off of' : 'Sign off'} the run of ${formatDateTime(r.startedAt)}`}
                              >
                                <FileCheck2 size={13} /> {s ? 'Update…' : 'Sign off…'}
                              </Button>
                              {s && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={pdfBusy === r.runId}
                                    aria-label={`Download the sign-off PDF of the run of ${formatDateTime(r.startedAt)}`}
                                    onClick={async () => {
                                      setPdfBusy(r.runId);
                                      try {
                                        await downloadSignoffPdf(r.runId);
                                      } catch (e) {
                                        setError((e as Error).message);
                                      }
                                      setPdfBusy(undefined);
                                    }}
                                  >
                                    {pdfBusy === r.runId ? <LoaderCircle size={13} className="animate-spin" /> : <FileDown size={13} />} PDF
                                  </Button>
                                  <a
                                    href={printUrl(r.runId, true)}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label={`Print the sign-off of the run of ${formatDateTime(r.startedAt)}`}
                                    className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-ink hover:bg-surface-2"
                                  >
                                    <Printer size={13} /> Print
                                  </a>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {runs.length > SHOWN && (
                  <div className="border-t border-line px-3 py-2 text-center">
                    <button className="text-xs font-medium text-accent-ink hover:underline" onClick={() => setShowAll((v) => !v)}>
                      {showAll ? `Show the latest ${SHOWN}` : `Show all ${runs.length} runs`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Kept mounted while hidden, so unsaved edits survive a switch of tab. */}
      <div hidden={tab !== 'settings'}>
        <SignoffSettings />
      </div>

      {dialogRun && (
        <SignoffDialog
          open
          runId={dialogRun}
          onClose={() => {
            setDialogRun(undefined);
            load();
          }}
        />
      )}
    </div>
  );
}
