import { CircleAlert, CircleCheck, CircleX, Printer, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { failingTests, failureGroups, resultsByProject } from '../../shared/analytics';
import type { RunMeta, ServerStatus } from '../../shared/api';
import { environmentOf, markIncomplete, passRate, reduceEvents, type RunState } from '../../shared/run-state';
import { DECISION_LABEL, evaluate, type Decision, type SignoffProfile, type SignoffRecord } from '../../shared/signoff';
import { StatusStackBar } from '../components/charts';
import { fetchEvents, getRun, getSignoff, getSignoffProfile, getStatus } from '../lib/api';
import { formatDuration, formatPercent } from '../lib/format';
import { STATUS } from '../lib/status';

const MAX_LISTED = 100;

/** A sign-off is a record: dates carry the year. */
const formatDateTime = (t?: number) =>
  t === undefined ? '–' : new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const DECISION_STYLE: Record<Decision | 'draft', { color: string; icon: typeof CircleCheck }> = {
  go: { color: 'var(--st-passed)', icon: CircleCheck },
  'go-with-conditions': { color: 'var(--st-flaky)', icon: CircleAlert },
  'no-go': { color: 'var(--st-failed)', icon: CircleX },
  draft: { color: 'var(--st-skipped)', icon: TriangleAlert },
};

interface Loaded {
  state: RunState;
  record: SignoffRecord | null;
  profile: SignoffProfile;
  status: ServerStatus;
  meta: RunMeta | null;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="keep-with-next mb-2 border-b border-line pb-1 text-sm font-semibold tracking-wide text-ink uppercase">{title}</h2>
      {children}
    </section>
  );
}

function Fields({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[9.5rem_1fr_9.5rem_1fr] gap-x-3 gap-y-1 text-[12.5px]">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-2">{k}</dt>
          <dd className="break-words text-ink">{v || '–'}</dd>
        </div>
      ))}
    </dl>
  );
}

const th = 'border-b border-line px-2 py-1 text-left text-[11px] font-semibold tracking-wide text-ink-2 uppercase';
const td = 'border-b border-line px-2 py-1 align-top';

/**
 * The go-live sign-off report of one run, laid out for A4. Opened as
 * #/print/<run id>; the server renders the same page to PDF.
 */
export function PrintReport({ runId }: { runId: string }) {
  const [data, setData] = useState<Loaded>();
  const [error, setError] = useState<string>();
  const autoPrint = new URLSearchParams(window.location.search).has('print');

  useEffect(() => {
    document.documentElement.dataset.theme = 'light';
    document.title = `Sign-off · ${runId}`;
    Promise.all([fetchEvents(runId), getSignoff(runId), getSignoffProfile(), getStatus(), getRun(runId).catch(() => null)])
      .then(([events, record, profile, status, meta]) => {
        const reduced = reduceEvents(events);
        if (!reduced) throw new Error('this run has no results');
        setData({ state: markIncomplete(reduced), record, profile, status, meta });
      })
      .catch((e: Error) => setError(e.message));
  }, [runId]);

  useEffect(() => {
    if (!data) return;
    document.body.dataset.reportReady = '1';
    if (autoPrint) setTimeout(() => window.print(), 300);
  }, [data, autoPrint]);

  if (error) return <p className="p-8 text-sm">Cannot build the report: {error}</p>;
  if (!data) return <p className="p-8 text-sm text-ink-2">Preparing the report…</p>;
  return <Report {...data} />;
}

function Report({ state, record, profile: defaults, status, meta }: Loaded) {
  const profile = record?.profile ?? defaults;
  const { recommendation, results } = useMemo(() => evaluate(state, profile.criteria), [state, profile.criteria]);
  const decision: Decision | 'draft' = record?.decision ?? 'draft';
  const style = DECISION_STYLE[decision];
  const c = state.counts;
  const failed = useMemo(() => failingTests(state), [state]);
  const flaky = state.order.map((id) => state.tests[id]).filter((t) => t.status === 'flaky');
  const groups = useMemo(() => failureGroups(state, 10), [state]);
  // Only projects that ran in this execution.
  const byProject = useMemo(() => resultsByProject(state).filter((p) => p.counts.total > 0), [state]);
  const ranProjects = byProject.map((p) => (
    <span key={p.project} className="whitespace-nowrap">
      {p.project} ({p.browser}){p !== byProject.at(-1) && ', '}
    </span>
  ));
  const configName = state.config.configFile?.split('/').pop();

  return (
    <div className="min-h-full bg-surface-2 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-1 text-sm text-ink-2">
        <span>Print preview. Choose "Save as PDF" in the print dialog to keep a file.</span>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-sm font-medium text-surface"
        >
          <Printer size={14} /> Print
        </button>
      </div>

      <article className="mx-auto max-w-[210mm] bg-surface px-[12mm] py-[12mm] text-ink shadow-sm print:max-w-none print:p-0 print:shadow-none">
        {/* Title */}
        <header className="flex items-start justify-between gap-6 border-b-2 border-ink pb-3">
          <div>
            {profile.organization && <div className="text-xs font-semibold tracking-widest text-ink-2 uppercase">{profile.organization}</div>}
            <h1 className="mt-0.5 text-2xl font-semibold">Test Execution Sign-off</h1>
            <div className="mt-0.5 text-sm text-ink-2">
              {[profile.product || status.project.name, profile.release && `Release ${profile.release}`, profile.build && `Build ${profile.build}`]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>
          <div className="text-right text-xs text-ink-2">
            <div>Report date</div>
            <div className="font-medium text-ink">{formatDateTime(record?.signedAt ?? Date.now())}</div>
            {profile.reference && (
              <>
                <div className="mt-1">Reference</div>
                <div className="font-medium text-ink">{profile.reference}</div>
              </>
            )}
          </div>
        </header>

        {/* Decision */}
        <div
          className="print-exact avoid-break mt-5 flex items-center gap-4 rounded-lg border-2 px-5 py-4"
          style={{ borderColor: style.color, background: `color-mix(in srgb, ${style.color} 9%, white)` }}
        >
          <style.icon size={40} style={{ color: style.color }} aria-hidden />
          <div className="flex-1">
            <div className="text-xs font-semibold tracking-widest text-ink-2 uppercase">Go-live decision</div>
            <div className="text-2xl font-bold" style={{ color: decision === 'draft' ? undefined : style.color }}>
              {decision === 'draft' ? 'DRAFT: NOT SIGNED OFF' : DECISION_LABEL[decision]}
            </div>
            <div className="mt-0.5 text-[12.5px] text-ink-2">
              The go-live criteria recommend <strong className="text-ink">{recommendation === 'go' ? 'GO' : 'NO-GO'}</strong>
              {record && record.decision !== 'no-go' && recommendation === 'no-go' && ': the decision overrides it (see notes).'}
              {record && record.decision === 'no-go' && recommendation === 'go' && ': the tester decided NO-GO (see notes).'}
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-ink-2">Pass rate</div>
            <div className="text-2xl font-semibold tabular">{formatPercent(passRate(c))}</div>
          </div>
        </div>

        <Section title="Details">
          <Fields
            items={[
              ['Product', profile.product || status.project.name],
              ['Release', profile.release],
              ['Build', profile.build],
              ['Reference', profile.reference],
              ['Environment', environmentOf(state.config) ?? 'not set'],
              ['Execution ID', <span className="font-mono text-[11.5px]">{state.runId}</span>],
              ['Projects', ranProjects],
              ['Config', configName],
              ['Started', formatDateTime(state.startTime)],
              ['Duration', formatDuration(state.duration)],
              ['Playwright', state.playwrightVersion],
              ['Workers', state.config.workers],
              ...(meta?.request.grep || meta?.request.tags?.length
                ? ([['Filter', [meta.request.tags?.join(' '), meta.request.grep].filter(Boolean).join(' · ')]] as [string, ReactNode][])
                : []),
              ...profile.custom.map((f) => [f.label, f.value] as [string, ReactNode]),
            ]}
          />
        </Section>

        <Section title="Results">
          <div className="avoid-break grid grid-cols-7 gap-2 text-center">
            {(
              [
                ['Total', c.total],
                ['Passed', c.passed],
                ['Failed', c.failed + c.timedOut],
                ['Flaky', c.flaky],
                ['Skipped', c.skipped],
                ['Not run', c.notRun + c.interrupted],
                ['Pass rate', formatPercent(passRate(c))],
              ] as [string, ReactNode][]
            ).map(([k, v]) => (
              <div key={k} className="rounded-md border border-line px-1 py-2">
                <div className="text-[11px] text-ink-2">{k}</div>
                <div className="text-lg font-semibold tabular">{v}</div>
              </div>
            ))}
          </div>
          <div className="print-exact mt-3">
            <StatusStackBar counts={c} height={10} />
          </div>
        </Section>

        <Section title="Go-live criteria">
          <table className="avoid-break w-full text-[12.5px]">
            <thead>
              <tr>
                <th className={th}>Criterion</th>
                <th className={th}>Required</th>
                <th className={th}>Actual</th>
                <th className={th}>Result</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.label}>
                  <td className={td}>{r.label}</td>
                  <td className={td}>{r.expected}</td>
                  <td className={`${td} tabular`}>{r.actual}</td>
                  <td className={td}>
                    <span className="inline-flex items-center gap-1 font-medium" style={{ color: r.met ? 'var(--st-passed)' : 'var(--st-failed)' }}>
                      {r.met ? <CircleCheck size={13} /> : <CircleX size={13} />}
                      {r.met ? 'Met' : 'Not met'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>

        {record?.conditions && (
          <Section title="Conditions for go-live">
            <p className="text-[12.5px] whitespace-pre-wrap">{record.conditions}</p>
          </Section>
        )}
        {record?.notes && (
          <Section title="Notes">
            <p className="text-[12.5px] whitespace-pre-wrap">{record.notes}</p>
          </Section>
        )}

        {profile.sections.resultsByProject && byProject.length > 0 && (
          <Section title="Results by project">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr>
                  {['Project', 'Browser', 'Tests', 'Passed', 'Failed', 'Flaky', 'Skipped', 'Pass rate'].map((h) => (
                    <th key={h} className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {byProject.map((p) => (
                  <tr key={p.project}>
                    <td className={`${td} whitespace-nowrap`}>{p.project}</td>
                    <td className={td}>{p.browser}</td>
                    <td className={`${td} tabular`}>{p.counts.total}</td>
                    <td className={`${td} tabular`}>{p.counts.passed}</td>
                    <td className={`${td} tabular`}>{p.counts.failed + p.counts.timedOut}</td>
                    <td className={`${td} tabular`}>{p.counts.flaky}</td>
                    <td className={`${td} tabular`}>{p.counts.skipped}</td>
                    <td className={`${td} tabular`}>{formatPercent(p.passRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {profile.sections.failureReasons && groups.length > 0 && (
          <Section title="Top failure reasons">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr>
                  <th className={th}>Reason</th>
                  <th className={th}>Tests</th>
                  <th className={th}>Example</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={g.category} className="avoid-break">
                    <td className={`${td} whitespace-nowrap`}>{g.category}</td>
                    <td className={`${td} tabular`}>{g.count}</td>
                    <td className={`${td} font-mono text-[11px] break-all text-ink-2`}>{g.sample}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {profile.sections.failedTests && failed.length > 0 && (
          <Section title={`Failed tests (${failed.length})`}>
            <TestTable tests={failed.slice(0, MAX_LISTED)} />
            {failed.length > MAX_LISTED && <p className="mt-1 text-xs text-ink-2">and {failed.length - MAX_LISTED} more</p>}
          </Section>
        )}

        {profile.sections.flakyTests && flaky.length > 0 && (
          <Section title={`Flaky tests (${flaky.length}): passed on retry`}>
            <TestTable tests={flaky.slice(0, MAX_LISTED)} />
          </Section>
        )}

        {/* Signatures */}
        <section className="avoid-break mt-8">
          <h2 className="mb-3 border-b border-line pb-1 text-sm font-semibold tracking-wide text-ink uppercase">Sign-off</h2>
          <div className="grid grid-cols-2 gap-8 text-[12.5px]">
            {(
              [
                ['QA tester', profile.tester, profile.testerRole, record ? formatDateTime(record.signedAt) : ''],
                ['Approver', profile.approver, profile.approverRole, ''],
              ] as const
            ).map(([role, name, title, date]) => (
              <div key={role}>
                <div className="text-xs font-semibold tracking-wide text-ink-2 uppercase">{role}</div>
                <div className="mt-1 text-sm font-medium">{name || ' '}</div>
                <div className="text-ink-2">{title || ' '}</div>
                <div className="mt-8 grid grid-cols-[1fr_8rem] gap-4">
                  <div className="border-t border-ink pt-1 text-[11px] text-ink-2">Signature</div>
                  <div className="border-t border-ink pt-1 text-[11px] text-ink-2">Date {date && <span className="text-ink">{date}</span>}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <footer className="mt-8 border-t border-line pt-2 text-[10.5px] text-ink-2">
          Generated by pw-dashboard from execution {state.runId} of {status.project.name}. Results are as reported by Playwright{' '}
          {state.playwrightVersion}; the criteria are those configured for this project.
        </footer>
      </article>
    </div>
  );
}

function TestTable({ tests }: { tests: RunState['tests'][string][] }) {
  return (
    <table className="w-full table-fixed text-[12px]">
      <colgroup>
        <col className="w-[38%]" />
        <col className="w-[14%]" />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th className={th}>Test</th>
          <th className={th}>Project</th>
          <th className={th}>Error</th>
        </tr>
      </thead>
      <tbody>
        {tests.map((t) => (
          <tr key={t.testId} className="avoid-break">
            <td className={td}>
              <div className="font-medium">{t.title}</div>
              <div className="font-mono text-[10.5px] text-ink-2">
                {t.file}:{t.line}
              </div>
            </td>
            <td className={`${td} whitespace-nowrap`}>
              {t.project}
              <div className="print-exact flex items-center gap-1 text-[10.5px] text-ink-2">
                <span className="inline-block size-2 rounded-full" style={{ background: STATUS[t.status].color }} />
                {STATUS[t.status].label}
              </div>
            </td>
            <td className={`${td} font-mono text-[10.5px] break-words text-ink-2`}>{t.errorSummary ?? '–'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
