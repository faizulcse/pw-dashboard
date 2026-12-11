import type { ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { environmentOf } from '../../shared/run-state';
import { Badge, Card, CardHeader, KeyValues } from '../components/ui';
import { formatDuration } from '../lib/format';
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
export function Config({ state, runPicker }: PageProps & { runPicker?: ReactNode }) {
  const cfg = state.config;
  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <CardHeader
          title="Projects"
          subtitle={
            <span className="inline-flex flex-wrap items-center gap-1.5">
              {cfg.projects.length} project{cfg.projects.length === 1 ? '' : 's'} in {cfg.configFile ? cfg.configFile.split('/').pop() : 'the config'}, as used by run{' '}
              {runPicker ?? <code className="font-mono">{state.runId.replace(/^run-/, '')}</code>}
            </span>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-y border-line bg-surface-2/60 text-left text-[11px] tracking-wide text-ink-2 uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">Setting</th>
                {cfg.projects.map((p) => (
                  <th key={p.name} className="px-3 py-2 font-medium normal-case">
                    {p.name || '(default)'}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(
                [
                  ['Browser', (p) => p.use.browserName ?? 'chromium'],
                  ['Channel', (p) => p.use.channel ?? '–'],
                  ['Device', (p) => (p.use.isMobile ? `mobile${p.use.hasTouch ? ', touch' : ''}` : 'desktop')],
                  ['Viewport', (p) => (p.use.viewport ? `${p.use.viewport.width}×${p.use.viewport.height} @${p.use.deviceScaleFactor ?? 1}x` : '–')],
                  ['Headless', (p) => yesNo(p.use.headless ?? true)],
                  ['Base URL', (p) => p.use.baseURL ?? '–'],
                  ['Test dir', (p) => p.testDir || '.'],
                  ['Retries', (p) => p.retries],
                  ['Test timeout', (p) => ms(p.timeout)],
                  ['Action timeout', (p) => ms(p.use.actionTimeout)],
                  ['Navigation timeout', (p) => ms(p.use.navigationTimeout)],
                  ['Screenshot', (p) => p.use.screenshot ?? 'off'],
                  ['Video', (p) => p.use.video ?? 'off'],
                  ['Trace', (p) => p.use.trace ?? 'off'],
                  ['Test id attribute', (p) => p.use.testIdAttribute ?? 'data-testid'],
                  ['Dependencies', (p) => p.dependencies.join(', ') || '–'],
                  ['Grep', (p) => [...p.grep, ...p.grepInvert.map((g) => `not ${g}`)].join(', ') || '–'],
                  ['Storage state', (p) => (p.use.hasStorageState ? <Badge>set (hidden)</Badge> : 'none')],
                  ['HTTP credentials', (p) => (p.use.hasHttpCredentials ? <Badge>set (hidden)</Badge> : 'none')],
                ] as [string, (p: (typeof cfg.projects)[number]) => React.ReactNode][]
              ).map(([label, get]) => (
                <tr key={label}>
                  <td className="px-3 py-1.5 text-ink-2">{label}</td>
                  {cfg.projects.map((p) => (
                    <td key={p.name} className="px-3 py-1.5 text-ink tabular">
                      {get(p)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
