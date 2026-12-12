import { Fragment, type ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { environmentOf } from '../../shared/run-state';
import { BrowserIcon, DeviceIcon } from '../components/BrowserIcon';
import { Badge, Card, CardHeader, KeyValues } from '../components/ui';
import { cn, formatDuration } from '../lib/format';
import { browserDevice } from './Live';
import type { PageProps } from './types';

const yesNo = (v: boolean | undefined) => (v === undefined ? '–' : v ? 'Yes' : 'No');
const ms = (v: number | undefined) => (v === undefined ? '–' : v === 0 ? 'none' : formatDuration(v));

/** Explorer Project → Run details: what one run used (versions, workers, reporters, …) and the config's metadata. */
export function RunDetails({ state, runPicker }: PageProps & { runPicker?: ReactNode }) {
  const cfg = state.config;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Run configuration" subtitle={
              <span className="inline-flex flex-wrap items-center gap-1.5">
                {cfg.configFile ? cfg.configFile.split('/').pop() : 'The config'} as used by run {runPicker ?? <code className="font-mono">{state.runId.replace(/^run-/, '')}</code>}
              </span>
            } />
          <div className="px-4 pb-4">
            <KeyValues
              items={[
                ['Environment', environmentOf(cfg) ?? 'not set'],
                ['Playwright', state.playwrightVersion],
                ['Node.js', state.nodeVersion],
                ['Platform', state.platform],
                ['Workers', cfg.workers],
                ['Fully parallel', yesNo(cfg.fullyParallel)],
                ['Forbid only', yesNo(cfg.forbidOnly)],
                ['Max failures', cfg.maxFailures || 'no limit'],
                ['Global timeout', ms(cfg.globalTimeout)],
                ['Shard', cfg.shard ? `${cfg.shard.current} of ${cfg.shard.total}` : 'none'],
                ['Reporters', cfg.reporters.join(', ')],
                ['Global setup', cfg.globalSetup.join(', ') || 'none'],
                ['Web server', yesNo(cfg.hasWebServer)],
              ]}
            />
          </div>
        </Card>
        <Card>
          <CardHeader title="Metadata" subtitle="Values that look like secrets are never shown" />
          <div className="px-4 pb-4">
            {Object.keys(cfg.metadata).length ? (
              <KeyValues items={Object.entries(cfg.metadata).map(([k, v]) => [k, String(v)])} />
            ) : (
              <p className="text-sm text-ink-2">No metadata.</p>
            )}
            <p className="mt-4 flex items-start gap-2 rounded-lg bg-surface-2 p-3 text-xs text-ink-2">
              <ShieldCheck size={16} className="shrink-0 text-good-ink" />
              Configuration passes through an allowlist. Base URLs lose user names, passwords and query strings; storage state and
              HTTP credentials only show whether they are set.
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}

/** Explorer Project → Playwright config: the config's projects, side by side. runPicker: a run dropdown in place of the run's id. */
type Project = PageProps['state']['config']['projects'][number];

/** One setting of a project: its value as text (to compare projects), and how it shows. */
interface Row {
  label: string;
  value: (p: Project) => string;
  show?: (v: string) => ReactNode;
}

const hidden = (v: string) => (v === 'set' ? <Badge>set (hidden)</Badge> : 'none');

const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: 'Browser & device',
    rows: [
      { label: 'Browser', value: (p) => browserDevice(p).browser },
      { label: 'Channel', value: (p) => p.use.channel ?? '–' },
      { label: 'Device preset', value: (p) => p.use.deviceName ?? '–' },
      { label: 'Device', value: (p) => (p.use.isMobile ? `mobile${p.use.hasTouch ? ', touch' : ''}` : 'desktop') },
      { label: 'Viewport', value: (p) => (p.use.viewport ? `${p.use.viewport.width}×${p.use.viewport.height} @${p.use.deviceScaleFactor ?? 1}x` : '–') },
      { label: 'Headless', value: (p) => yesNo(p.use.headless ?? true) },
      { label: 'Locale', value: (p) => p.use.locale ?? '–' },
      { label: 'Time zone', value: (p) => p.use.timezoneId ?? '–' },
      { label: 'Color scheme', value: (p) => p.use.colorScheme ?? '–' },
    ],
  },
  {
    title: 'Run',
    rows: [
      { label: 'Test dir', value: (p) => p.testDir || '.' },
      { label: 'Dependencies', value: (p) => p.dependencies.join(', ') || '–' },
      { label: 'Teardown', value: (p) => p.teardown ?? '–' },
      { label: 'Grep', value: (p) => [...p.grep, ...p.grepInvert.map((g) => `not ${g}`)].join(', ') || '–' },
      { label: 'Retries', value: (p) => String(p.retries) },
      { label: 'Repeat each', value: (p) => String(p.repeatEach) },
      { label: 'Test timeout', value: (p) => ms(p.timeout) },
      { label: 'Action timeout', value: (p) => ms(p.use.actionTimeout) },
      { label: 'Navigation timeout', value: (p) => ms(p.use.navigationTimeout) },
    ],
  },
  {
    title: 'Artifacts',
    rows: [
      { label: 'Screenshot', value: (p) => p.use.screenshot ?? 'off' },
      { label: 'Video', value: (p) => p.use.video ?? 'off' },
      { label: 'Trace', value: (p) => p.use.trace ?? 'off' },
    ],
  },
  {
    title: 'App & auth',
    rows: [
      { label: 'Base URL', value: (p) => p.use.baseURL ?? '–' },
      { label: 'Test id attribute', value: (p) => p.use.testIdAttribute ?? 'data-testid' },
      { label: 'Storage state', value: (p) => (p.use.hasStorageState ? 'set' : 'none'), show: hidden },
      { label: 'HTTP credentials', value: (p) => (p.use.hasHttpCredentials ? 'set' : 'none'), show: hidden },
    ],
  },
];

/**
 * The value most projects have, greyed so the others stand out: only when more projects share it than
 * any other value (with 1 against 1, neither is the usual one).
 */
function common(values: string[]): string | undefined {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  const [top, next] = [...n.values()].sort((a, b) => b - a);
  if (top < 2 || top === next) return undefined;
  return [...n].find(([, c]) => c === top)![0];
}

export function Config({ state, runPicker }: PageProps & { runPicker?: ReactNode }) {
  const cfg = state.config;
  const projects = cfg.projects;
  const many = projects.length > 1;
  // Each setting, split into the ones every project shares and the ones that differ.
  const groups = GROUPS.map((g) => ({
    title: g.title,
    rows: g.rows.map((r) => {
      const values = projects.map(r.value);
      return { ...r, values, same: new Set(values).size <= 1, usual: common(values) };
    }),
  }));
  const shared = groups.map((g) => ({ title: g.title, rows: g.rows.filter((r) => r.same) })).filter((g) => g.rows.length);
  const differing = groups.map((g) => ({ title: g.title, rows: g.rows.filter((r) => !r.same) })).filter((g) => g.rows.length);
  const show = (r: Row, v: string) => (r.show ? r.show(v) : v);

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <CardHeader
          title="Projects"
          subtitle={
            <span className="inline-flex flex-wrap items-center gap-1.5">
              {projects.length} project{projects.length === 1 ? '' : 's'} in {cfg.configFile ? cfg.configFile.split('/').pop() : 'the config'}, as used by run{' '}
              {runPicker ?? <code className="font-mono">{state.runId.replace(/^run-/, '')}</code>}
            </span>
          }
        />
        {projects.length === 0 ? (
          <p className="border-t border-line px-4 py-6 text-center text-sm text-ink-2">This run has no projects.</p>
        ) : (
          <>
            {/* One row per project, one column per setting that differs (few, even with many projects). */}
            {many && (
              <section className="border-t border-line">
                <h3 className="px-4 pt-3 pb-2 text-xs font-semibold text-ink">
                  {differing.length ? 'Differs between projects' : 'No setting differs between projects'}
                  {differing.some((g) => g.rows.some((x) => x.usual !== undefined)) && (
                    <span className="font-normal text-ink-2"> · the most common value is greyed, so the others stand out</span>
                  )}
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-y border-line bg-surface-2/60 text-left text-[11px] text-ink-2">
                      {differing.length > 1 && (
                        <tr className="border-b border-line/60">
                          <th className="sticky left-0 z-10 bg-surface-2" />
                          {differing.map((g) => (
                            <th key={g.title} colSpan={g.rows.length} className="border-l border-line/60 px-3 pt-1.5 pb-0.5 font-semibold tracking-wide text-ink-3 uppercase">
                              {g.title}
                            </th>
                          ))}
                        </tr>
                      )}
                      <tr>
                        <th className="sticky left-0 z-10 bg-surface-2 px-4 py-2 font-medium tracking-wide uppercase">Project</th>
                        {differing.flatMap((g) =>
                          g.rows.map((r, i) => (
                            <th key={r.label} className={cn('px-3 py-2 font-medium whitespace-nowrap', i === 0 && differing.length > 1 && 'border-l border-line/60')}>
                              {r.label}
                            </th>
                          )),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {projects.map((p, pi) => {
                        const d = browserDevice(p);
                        return (
                          <tr key={p.name} className="border-b border-line/60 last:border-0">
                            <td className="sticky left-0 z-10 bg-surface px-4 py-1.5 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                                {d.browserKind && <BrowserIcon kind={d.browserKind} size={14} />}
                                {d.deviceKind && <DeviceIcon kind={d.deviceKind} size={12} className="text-ink-3" />}
                                {p.name || '(default)'}
                              </span>
                            </td>
                            {differing.flatMap((g) =>
                              g.rows.map((r, i) => {
                                const v = r.values[pi];
                                return (
                                  <td
                                    key={r.label}
                                    className={cn(
                                      'max-w-60 truncate px-3 py-1.5 whitespace-nowrap tabular',
                                      v === r.usual ? 'text-ink-3' : 'font-medium text-ink',
                                      i === 0 && differing.length > 1 && 'border-l border-line/60',
                                    )}
                                    title={v}
                                  >
                                    {show(r, v)}
                                  </td>
                                );
                              }),
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {shared.length > 0 && (
              <section className="border-t border-line px-4 py-3">
                <h3 className="mb-2 text-xs font-semibold text-ink">
                  {many ? `Same in all ${projects.length} projects` : `Settings of ${projects[0].name || 'the project'}`}
                </h3>
                <div className="grid gap-x-8 gap-y-3 md:grid-cols-2">
                  {shared.map((g) => (
                    <div key={g.title}>
                      <div className="mb-1 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{g.title}</div>
                      <dl className="grid grid-cols-[minmax(130px,auto)_1fr] gap-x-4 gap-y-1 text-sm">
                        {g.rows.map((r) => (
                          <Fragment key={r.label}>
                            <dt className="text-ink-2">{r.label}</dt>
                            <dd className="min-w-0 truncate text-ink tabular" title={r.values[0]}>
                              {show(r, r.values[0])}
                            </dd>
                          </Fragment>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
